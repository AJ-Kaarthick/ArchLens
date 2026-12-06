import type {
  ArchitectureOverview,
  LandmarkInfo,
  ReadingGuidanceItem,
  ReadingGuidanceRole,
  ReadingGuidanceEvidenceSource,
} from '@archlens/shared';
import type { RawGitTreeItem } from '../github.service.js';
import { detectLandmark } from './categorizer.js';

const PACKAGE_MANIFEST_NAMES = new Set([
  'package.json',
  'Cargo.toml',
  'go.mod',
  'pyproject.toml',
  'setup.py',
  'requirements.txt',
]);

const HARD_EXCLUDED_DIR_REGEX =
  /(^|\/)(node_modules|test|tests|__tests__|fixture|fixtures|__fixtures__|__mocks__|mocks|dist|build|\.next|\.turbo|vendor|target|__pycache__|\.venv|venv|benchmarks?)(\/|$)/i;

const TEST_FILE_SUFFIX_REGEX =
  /\.(test|spec)\.[a-zA-Z0-9]+$|_test\.go$|_test\.py$|(^|\/)test_[^/]+\.py$/i;

const HEURISTIC_EXCLUDED_DIR_REGEX = /(^|\/)(examples?|samples?|scripts?)(\/|$)/i;

const CONFIG_ONLY_PACKAGE_REGEX =
  /(^|\/|-)(eslint-config|tsconfig|prettier-config|stylelint-config)$/i;

function isHardExcluded(filePath: string): boolean {
  return HARD_EXCLUDED_DIR_REGEX.test(filePath) || TEST_FILE_SUFFIX_REGEX.test(filePath);
}

function isHeuristicallyExcluded(filePath: string): boolean {
  return isHardExcluded(filePath) || HEURISTIC_EXCLUDED_DIR_REGEX.test(filePath);
}

function isConfigOnlyPackage(pkgDirOrName: string): boolean {
  const withoutScope = pkgDirOrName.replace(/^@[^/]+\//, '');
  const dirBase = pkgDirOrName.includes('/') ? pkgDirOrName.split('/').pop() || '' : pkgDirOrName;
  return CONFIG_ONLY_PACKAGE_REGEX.test(withoutScope) || CONFIG_ONLY_PACKAGE_REGEX.test(dirBase);
}

function globToRegex(glob: string): RegExp {
  const clean = glob.replace(/^\.\//, '').replace(/\/+$/, '');
  const tokenized = clean
    .replace(/\*\*/g, '__GLOBSTAR__')
    .replace(/\*/g, '__STAR__')
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/__GLOBSTAR__/g, '.*')
    .replace(/__STAR__/g, '[^/]+');
  return new RegExp(`^${tokenized}$`);
}

function deduplicateWorkspaces(declaredGlobs: string[], resolvedDirs: string[]): string[] {
  const finalSet = new Set<string>();
  for (const dir of resolvedDirs) {
    finalSet.add(dir);
  }

  for (const rawGlob of declaredGlobs) {
    const clean = rawGlob.trim().replace(/^\.\//, '').replace(/\/+$/, '');
    if (!clean || clean.startsWith('!')) continue;
    if (clean.includes('*')) {
      const regex = globToRegex(clean);
      const hasResolvedMatch = resolvedDirs.some((dir) => regex.test(dir));
      if (!hasResolvedMatch) {
        finalSet.add(clean);
      }
    } else {
      finalSet.add(clean);
    }
  }

  return Array.from(finalSet).sort();
}

export function detectArchitecture(
  tree: RawGitTreeItem[],
  manifestContents: Record<string, string> = {}
): ArchitectureOverview {
  const paths = tree.map((t) => t.path);
  const patterns: string[] = [];
  const declaredWorkspacesSet = new Set<string>();
  let isMonorepo = false;
  let monorepoTool: string | null = null;

  // 1. Monorepo & Workspace Manifest Detection
  if (paths.some((p) => p === 'pnpm-workspace.yaml')) {
    isMonorepo = true;
    monorepoTool = 'pnpm workspaces';
    const content = manifestContents['pnpm-workspace.yaml'] || '';
    const lines = content.split('\n');
    let inPackages = false;
    for (const line of lines) {
      if (line.trim().startsWith('packages:')) {
        inPackages = true;
        continue;
      }
      if (inPackages) {
        if (line.trim().startsWith('-')) {
          const match = line.match(/-\s*["']?([^"'\s#]+)["']?/);
          if (match && !match[1].startsWith('!')) {
            declaredWorkspacesSet.add(match[1].trim());
          }
        } else if (line.trim().length > 0 && !line.startsWith(' ') && !line.startsWith('\t')) {
          break;
        }
      }
    }
  } else if (paths.some((p) => p === 'turbo.json')) {
    isMonorepo = true;
    monorepoTool = 'Turborepo';
  } else if (paths.some((p) => p === 'nx.json')) {
    isMonorepo = true;
    monorepoTool = 'Nx';
  } else if (paths.some((p) => p === 'lerna.json')) {
    isMonorepo = true;
    monorepoTool = 'Lerna';
  } else if (paths.some((p) => p === 'rush.json')) {
    isMonorepo = true;
    monorepoTool = 'Rush';
  } else if (manifestContents['package.json']) {
    try {
      const pkg = JSON.parse(manifestContents['package.json']);
      if (pkg.workspaces) {
        isMonorepo = true;
        monorepoTool = 'npm/yarn workspaces';
        if (Array.isArray(pkg.workspaces)) {
          pkg.workspaces.forEach((w: string) => {
            if (typeof w === 'string' && !w.startsWith('!')) declaredWorkspacesSet.add(w);
          });
        } else if (Array.isArray(pkg.workspaces.packages)) {
          pkg.workspaces.packages.forEach((w: string) => {
            if (typeof w === 'string' && !w.startsWith('!')) declaredWorkspacesSet.add(w);
          });
        }
      }
    } catch {
      // ignore JSON parse error
    }
  }

  // Check for Cargo workspace
  if (manifestContents['Cargo.toml'] && manifestContents['Cargo.toml'].includes('[workspace]')) {
    isMonorepo = true;
    if (!monorepoTool) monorepoTool = 'Cargo workspace';
    const cargoLines = manifestContents['Cargo.toml'].split('\n');
    let inMembers = false;
    for (const line of cargoLines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('members') && trimmed.includes('=')) {
        inMembers = true;
      }
      if (inMembers) {
        const matches = trimmed.matchAll(/["']([^"']+)["']/g);
        for (const match of matches) {
          declaredWorkspacesSet.add(match[1]);
        }
        if (trimmed.includes(']')) {
          inMembers = false;
        }
      }
    }
  }

  // Check for Go workspaces (go.work): supports both `use ( ... )` blocks and single-line `use ./svc`
  if (paths.some((p) => p === 'go.work')) {
    isMonorepo = true;
    if (!monorepoTool) monorepoTool = 'Go workspaces';
    const workContent = manifestContents['go.work'] || '';
    const workLines = workContent.split('\n');
    let inUse = false;
    for (const line of workLines) {
      const noComment = line.replace(/\/\/.*$/, '').trim();
      if (!noComment) continue;
      if (/^use\s*\($/.test(noComment)) {
        inUse = true;
        continue;
      }
      if (inUse) {
        if (noComment.startsWith(')')) {
          inUse = false;
          continue;
        }
        const cleaned = noComment.replace(/^["']|["']$/g, '').replace(/^\.\//, '').replace(/\/+$/, '');
        if (cleaned) declaredWorkspacesSet.add(cleaned);
        continue;
      }
      const singleUseMatch = noComment.match(/^use\s+["']?([^"'\s]+)["']?$/);
      if (singleUseMatch) {
        const cleaned = singleUseMatch[1].replace(/^\.\//, '').replace(/\/+$/, '');
        if (cleaned) declaredWorkspacesSet.add(cleaned);
      }
    }
  }

  // Workspace package discovery from nested package manifests only (exclude Dockerfile-only & build/vendor dirs)
  const nestedManifestDirs = new Set<string>();
  for (const filePath of Object.keys(manifestContents)) {
    if (!filePath.includes('/')) continue;
    if (isHardExcluded(filePath)) continue;
    const lastSlash = filePath.lastIndexOf('/');
    const baseName = filePath.substring(lastSlash + 1);
    if (!PACKAGE_MANIFEST_NAMES.has(baseName)) continue;
    const dir = filePath.substring(0, lastSlash);
    if (dir) {
      nestedManifestDirs.add(dir);
    }
  }

  // If >= 2 distinct subdirectories contain package manifests, it is a monorepo
  if (nestedManifestDirs.size >= 2) {
    isMonorepo = true;
    if (!monorepoTool) {
      monorepoTool = 'Multi-package repository';
    }
  }

  // Deduplicate declared wildcard globs against concrete discovered package directories
  let workspaces: string[] = [];
  if (isMonorepo) {
    const resolvedList = Array.from(nestedManifestDirs);
    const declaredList = Array.from(declaredWorkspacesSet);
    workspaces = deduplicateWorkspaces(declaredList, resolvedList);
    if (workspaces.length === 0) {
      if (paths.some((p) => p.startsWith('apps/'))) workspaces.push('apps/*');
      if (paths.some((p) => p.startsWith('packages/'))) workspaces.push('packages/*');
      if (paths.some((p) => p.startsWith('crates/'))) workspaces.push('crates/*');
      if (paths.some((p) => p.startsWith('services/'))) workspaces.push('services/*');
      workspaces.sort();
    }
  }

  // 2. Pattern Detections
  if (isMonorepo) {
    patterns.push('Monorepo Architecture');
  }

  const hasFrontend = paths.some(
    (p) =>
      p.startsWith('apps/web') ||
      p.startsWith('apps/client') ||
      p.startsWith('client/') ||
      p.startsWith('frontend/') ||
      p.includes('src/App.') ||
      p.includes('index.html')
  );

  const hasBackend = paths.some(
    (p) =>
      p.startsWith('apps/api') ||
      p.startsWith('apps/server') ||
      p.startsWith('server/') ||
      p.startsWith('backend/') ||
      p.includes('server.ts') ||
      p.includes('app.py') ||
      p.includes('main.py') ||
      p.includes('manage.py') ||
      p.includes('main.go')
  );

  if (hasFrontend && hasBackend) {
    patterns.push('Client-Server Separation');
  }

  if (
    paths.some((p) => /(^|\/)services\//i.test(p)) &&
    (paths.some((p) => /(^|\/)routes\//i.test(p)) ||
      paths.some((p) => /(^|\/)controllers\//i.test(p)))
  ) {
    patterns.push('Layered / Service Architecture');
  }

  if (paths.some((p) => /(^|\/)components\//i.test(p))) {
    patterns.push('Component-Driven UI');
  }

  if (
    paths.some((p) => /(^|\/)db\//i.test(p)) ||
    paths.some((p) => /(^|\/)migrations\//i.test(p)) ||
    paths.some((p) => /(^|\/)schema\.[a-zA-Z0-9]+$/i.test(p))
  ) {
    patterns.push('Database Persistence Layer');
  }

  if (
    paths.some(
      (p) =>
        /(^|\/)Dockerfile$/i.test(p) || /(^|\/)docker-compose(\.[a-zA-Z0-9]+)?\.ya?ml$/i.test(p)
    )
  ) {
    patterns.push('Containerized');
  }

  if (paths.some((p) => p.startsWith('.github/workflows/'))) {
    patterns.push('Automated CI/CD');
  }

  // 3. Primary Entrypoints Discovery
  const primaryEntrypoints: string[] = [];
  const pathsSet = new Set(paths);
  const explicitDeclaredTargets = new Map<string, string>(); // path -> evidence source description

  const addEntrypoint = (candidate: string, allowHeuristicDirs = false) => {
    if (!pathsSet.has(candidate) || primaryEntrypoints.includes(candidate)) {
      return;
    }
    if (allowHeuristicDirs ? isHardExcluded(candidate) : isHeuristicallyExcluded(candidate)) {
      return;
    }
    if (candidate.endsWith('App.tsx') && !isSupportedAppTsx(candidate, pathsSet, manifestContents)) {
      return;
    }
    primaryEntrypoints.push(candidate);
  };

  // 3a. Author-declared entrypoints (package.json, pyproject.toml, Cargo.toml)
  for (const [manifestPath, content] of Object.entries(manifestContents)) {
    if (isHardExcluded(manifestPath)) continue;

    if (manifestPath.endsWith('package.json')) {
      const meta = parsePackageJsonMetadata(content, manifestPath, pathsSet);
      if (!meta) continue;
      const manifestDir = manifestPath.includes('/')
        ? manifestPath.substring(0, manifestPath.lastIndexOf('/'))
        : '';
      const configPkg = isConfigOnlyPackage(meta.name || manifestDir);

      if (meta.declaredEntrypoints) {
        for (const ep of meta.declaredEntrypoints) {
          if (ep.source === 'bin') {
            explicitDeclaredTargets.set(ep.path, `Declared as package bin in ${manifestPath}`);
            addEntrypoint(ep.path, true);
          } else if (!configPkg) {
            explicitDeclaredTargets.set(
              ep.path,
              `Declared as package ${ep.source} in ${manifestPath}`
            );
            addEntrypoint(ep.path, false);
          }
        }
      }
    } else if (manifestPath.endsWith('pyproject.toml')) {
      const pyScripts = parsePyprojectScripts(content, manifestPath, pathsSet);
      for (const script of pyScripts) {
        explicitDeclaredTargets.set(
          script.path,
          `Declared in ${manifestPath} [project.scripts] (${script.command})`
        );
        addEntrypoint(script.path, true);
      }
    } else if (manifestPath.endsWith('Cargo.toml')) {
      const cargoMeta = parseCargoTomlMetadata(content, manifestPath, pathsSet);
      for (const target of cargoMeta.declaredTargets) {
        explicitDeclaredTargets.set(
          target.path,
          `Declared in ${manifestPath} ${target.section}`
        );
        addEntrypoint(target.path, false);
      }
    }
  }

  // 3b. Workspace application entrypoints across discovered concrete workspaces
  const allWorkspaces = Array.from(new Set([...workspaces, ...nestedManifestDirs]));
  for (const ws of allWorkspaces) {
    if (ws.includes('*') || isConfigOnlyPackage(ws)) continue;
    const wsPrefix = ws.endsWith('/') ? ws : `${ws}/`;
    const wsCandidates = [
      `${wsPrefix}src/server.ts`,
      `${wsPrefix}src/main.ts`,
      `${wsPrefix}src/main.tsx`,
      `${wsPrefix}src/App.tsx`,
      `${wsPrefix}src/index.ts`,
      `${wsPrefix}src/index.tsx`,
      `${wsPrefix}index.ts`,
      `${wsPrefix}index.js`,
      `${wsPrefix}src/app.ts`,
      `${wsPrefix}server.ts`,
      `${wsPrefix}main.go`,
      `${wsPrefix}main.py`,
      `${wsPrefix}app.py`,
      `${wsPrefix}app/main.py`,
      `${wsPrefix}src/main.py`,
      `${wsPrefix}manage.py`,
      `${wsPrefix}wsgi.py`,
      `${wsPrefix}asgi.py`,
      `${wsPrefix}src/main.rs`,
      `${wsPrefix}src/lib.rs`,
      `${wsPrefix}index.html`,
    ];
    for (const cand of wsCandidates) {
      addEntrypoint(cand);
    }
  }

  // 3c. Idiomatic language & framework conventions across repository
  const idiomaticCandidates = [
    'src/index.ts',
    'src/main.ts',
    'src/index.js',
    'src/main.tsx',
    'src/App.tsx',
    'src/server.ts',
    'apps/api/src/server.ts',
    'apps/web/src/main.tsx',
    'apps/web/src/App.tsx',
    'lib/index.js',
    'index.js',
    'main.go',
    'cmd/main.go',
    'main.py',
    'app.py',
    'app/main.py',
    'src/main.py',
    'src/app.py',
    'manage.py',
    'wsgi.py',
    'asgi.py',
    'index.html',
    'src/main.rs',
    'src/lib.rs',
  ];

  for (const cand of idiomaticCandidates) {
    addEntrypoint(cand);
  }

  // Dynamic search for Go cmd/<service>/main.go, Python src/<pkg>/main.py, Rust src/bin/*.rs,
  // and package-root / src-root workspace entrypoints (explicitly excluding internal barrels & config packages)
  for (const p of paths) {
    if (isHeuristicallyExcluded(p)) continue;

    if (
      /(^|\/)cmd\/[^/]+\/main\.go$/.test(p) ||
      /^src\/[^/]+\/main\.py$/.test(p) ||
      /(^|\/)src\/bin\/[^/]+\.rs$/.test(p)
    ) {
      addEntrypoint(p);
      continue;
    }

    const wsRootMatch = p.match(
      /^(?:apps|packages|crates|services)\/([^/]+)\/(?:src\/)?(index\.(?:ts|tsx|js)|main\.go|main\.rs|lib\.rs|app\.py|main\.py)$/
    );
    if (wsRootMatch && !isConfigOnlyPackage(wsRootMatch[1])) {
      addEntrypoint(p);
    }
  }

  // 4. Key Landmarks Discovery
  const keyLandmarks: LandmarkInfo[] = [];
  for (const p of paths) {
    const landmark = detectLandmark(p);
    if (landmark) {
      keyLandmarks.push(landmark);
    }
  }

  // 5. Deterministic "Start Here" Reading Guidance
  const readingGuidance = generateReadingGuidance(
    paths,
    primaryEntrypoints,
    keyLandmarks,
    isMonorepo,
    workspaces,
    manifestContents,
    explicitDeclaredTargets
  );

  return {
    isMonorepo,
    monorepoTool,
    workspaces,
    detectedPatterns: patterns,
    primaryEntrypoints,
    keyLandmarks,
    readingGuidance,
  };
}

interface ManifestMetadata {
  name?: string;
  version?: string;
  isPrivate?: boolean;
  scripts?: string[];
  dependenciesCount?: number;
  allDependencyNames: Set<string>;
  declaredEntrypoints?: Array<{ path: string; source: 'main' | 'module' | 'bin' | 'exports' }>;
  workspaces?: string[];
  raw?: Record<string, unknown>;
}

function parsePackageJsonMetadata(
  content: string,
  manifestPath: string,
  pathsSet: Set<string>
): ManifestMetadata | null {
  try {
    const pkg = JSON.parse(content);
    if (typeof pkg !== 'object' || pkg === null) return null;

    const name = typeof pkg.name === 'string' ? pkg.name : undefined;
    const version = typeof pkg.version === 'string' ? pkg.version : undefined;
    const isPrivate = Boolean(pkg.private);
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? Object.keys(pkg.scripts) : [];
    const dependenciesCount =
      pkg.dependencies && typeof pkg.dependencies === 'object'
        ? Object.keys(pkg.dependencies).length
        : 0;

    const allDependencyNames = new Set<string>();
    for (const depMap of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
      if (depMap && typeof depMap === 'object') {
        for (const depName of Object.keys(depMap)) {
          allDependencyNames.add(depName);
        }
      }
    }

    let workspaces: string[] | undefined;
    if (Array.isArray(pkg.workspaces)) {
      workspaces = pkg.workspaces.filter((w: unknown): w is string => typeof w === 'string');
    } else if (
      pkg.workspaces &&
      typeof pkg.workspaces === 'object' &&
      Array.isArray(pkg.workspaces.packages)
    ) {
      workspaces = pkg.workspaces.packages.filter((w: unknown): w is string => typeof w === 'string');
    }

    const manifestDir = manifestPath.includes('/')
      ? manifestPath.substring(0, manifestPath.lastIndexOf('/'))
      : '';

    const declaredEntrypoints: Array<{ path: string; source: 'main' | 'module' | 'bin' | 'exports' }> = [];

    const resolveCandidate = (cand: unknown, source: 'main' | 'module' | 'bin' | 'exports') => {
      if (typeof cand !== 'string') return;
      const clean = cand.trim().replace(/^\.\//, '');
      if (!clean || clean.includes('*')) return;

      const candidatePath = manifestDir ? `${manifestDir}/${clean}` : clean;
      if (pathsSet.has(candidatePath)) {
        declaredEntrypoints.push({ path: candidatePath, source });
        return;
      }

      // If declared path is in dist/ or build/ and not present in git tree, try source equivalents
      if (clean.startsWith('dist/') || clean.startsWith('build/')) {
        const withoutPrefix = clean.replace(/^(dist|build)\//, '');
        const baseNameWithoutExt = withoutPrefix.replace(/\.[a-zA-Z0-9]+$/, '');
        const sourceCandidates = [
          `src/${withoutPrefix}`,
          `src/${baseNameWithoutExt}.ts`,
          `src/${baseNameWithoutExt}.tsx`,
          `src/${baseNameWithoutExt}.js`,
          `lib/${withoutPrefix}`,
          `lib/${baseNameWithoutExt}.js`,
          `${baseNameWithoutExt}.ts`,
          `${baseNameWithoutExt}.js`,
        ];
        for (const sc of sourceCandidates) {
          const resolvedSrc = manifestDir ? `${manifestDir}/${sc}` : sc;
          if (pathsSet.has(resolvedSrc)) {
            declaredEntrypoints.push({ path: resolvedSrc, source });
            return;
          }
        }
      }
    };

    if (pkg.main) resolveCandidate(pkg.main, 'main');
    if (pkg.module) resolveCandidate(pkg.module, 'module');
    if (typeof pkg.bin === 'string') {
      resolveCandidate(pkg.bin, 'bin');
    } else if (pkg.bin && typeof pkg.bin === 'object') {
      for (const val of Object.values(pkg.bin)) {
        resolveCandidate(val, 'bin');
      }
    }

    if (pkg.exports) {
      const extractExports = (obj: unknown) => {
        if (typeof obj === 'string') {
          resolveCandidate(obj, 'exports');
        } else if (obj && typeof obj === 'object') {
          for (const val of Object.values(obj)) {
            extractExports(val);
          }
        }
      };
      extractExports(pkg.exports);
    }

    return {
      name,
      version,
      isPrivate,
      scripts,
      dependenciesCount,
      allDependencyNames,
      declaredEntrypoints,
      workspaces,
      raw: pkg,
    };
  } catch {
    return null;
  }
}

function parsePyprojectScripts(
  content: string,
  manifestPath: string,
  pathsSet: Set<string>
): Array<{ command: string; path: string }> {
  const results: Array<{ command: string; path: string }> = [];
  const manifestDir = manifestPath.includes('/')
    ? `${manifestPath.substring(0, manifestPath.lastIndexOf('/'))}/`
    : '';
  const lines = content.split('\n');
  let inScripts = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('[')) {
      inScripts = trimmed === '[project.scripts]' || trimmed === '[tool.poetry.scripts]';
      continue;
    }
    if (!inScripts) continue;

    const match = trimmed.match(/^([a-zA-Z0-9._-]+)\s*=\s*["']([^"']+)["']/);
    if (!match) continue;
    const command = match[1];
    const targetExpr = match[2].split(':')[0].trim();
    if (!targetExpr) continue;
    const modPath = targetExpr.replace(/\./g, '/');

    const candidates = [
      `${manifestDir}${modPath}.py`,
      `${manifestDir}src/${modPath}.py`,
      `${manifestDir}${modPath}/__init__.py`,
      `${manifestDir}src/${modPath}/__init__.py`,
    ];
    for (const cand of candidates) {
      if (pathsSet.has(cand)) {
        results.push({ command, path: cand });
        break;
      }
    }
  }

  return results;
}

function parseGoModMetadata(content: string): { module?: string; goVersion?: string } {
  const lines = content.split('\n');
  let module: string | undefined;
  let goVersion: string | undefined;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('module ')) {
      module = trimmed.substring(7).trim();
    } else if (trimmed.startsWith('go ')) {
      goVersion = trimmed.substring(3).trim();
    }
  }
  return { module, goVersion };
}

function parseCargoTomlMetadata(
  content: string,
  manifestPath = 'Cargo.toml',
  pathsSet?: Set<string>
): {
  name?: string;
  isWorkspace?: boolean;
  declaredTargets: Array<{ path: string; section: '[[bin]]' | '[lib]' }>;
} {
  const lines = content.split('\n');
  const manifestDir = manifestPath.includes('/')
    ? `${manifestPath.substring(0, manifestPath.lastIndexOf('/'))}/`
    : '';

  let packageName: string | undefined;
  let workspacePackageName: string | undefined;
  const isWorkspace = /^\[workspace\]/m.test(content);
  const declaredTargets: Array<{ path: string; section: '[[bin]]' | '[lib]' }> = [];

  let currentSection = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('[')) {
      currentSection = trimmed;
      continue;
    }

    if (currentSection === '[package]') {
      const match = trimmed.match(/^name\s*=\s*["']([^"']+)["']/);
      if (match && !packageName) {
        packageName = match[1];
      }
    } else if (currentSection === '[workspace.package]') {
      const match = trimmed.match(/^name\s*=\s*["']([^"']+)["']/);
      if (match && !workspacePackageName) {
        workspacePackageName = match[1];
      }
    } else if ((currentSection === '[[bin]]' || currentSection === '[lib]') && pathsSet) {
      const pathMatch = trimmed.match(/^path\s*=\s*["']([^"']+)["']/);
      if (pathMatch) {
        const clean = pathMatch[1].replace(/^\.\//, '');
        const resolved = `${manifestDir}${clean}`;
        if (pathsSet.has(resolved)) {
          declaredTargets.push({
            path: resolved,
            section: currentSection as '[[bin]]' | '[lib]',
          });
        }
      }
    }
  }

  return {
    name: packageName ?? workspacePackageName,
    isWorkspace,
    declaredTargets,
  };
}

function isSupportedAppTsx(
  filePath: string,
  pathsSet: Set<string>,
  manifestContents: Record<string, string>
): boolean {
  if (!filePath.endsWith('App.tsx')) return false;

  // 1. Located in recognized frontend/client directory structure
  if (
    filePath.startsWith('apps/web/') ||
    filePath.startsWith('apps/client/') ||
    filePath.startsWith('client/') ||
    filePath.startsWith('frontend/')
  ) {
    return true;
  }

  // 2. In root src/App.tsx - verify frontend structure or manifest configuration
  if (filePath === 'src/App.tsx') {
    if (
      pathsSet.has('index.html') ||
      pathsSet.has('src/index.html') ||
      pathsSet.has('public/index.html') ||
      pathsSet.has('src/main.tsx') ||
      pathsSet.has('src/index.tsx')
    ) {
      return true;
    }

    for (const content of Object.values(manifestContents)) {
      if (
        content.includes('"react"') ||
        content.includes('"vue"') ||
        content.includes('"svelte"') ||
        content.includes('"vite"') ||
        content.includes('"next"')
      ) {
        return true;
      }
    }
  }

  return false;
}

function getEntrypointPriorityTier(entryPath: string): number {
  // Tier 0: Backend server / Python app / Go cmd/main / Rust binary main
  if (
    /(^|\/)(server|app)\.(ts|js)$|(^|\/)cmd\/[^/]+\/main\.go$|(^|\/)main\.go$|(^|\/)(app\/main|src\/main|src\/[^/]+\/main|main|app|manage|wsgi|asgi)\.py$|(^|\/)src\/main\.rs$|(^|\/)main\.rs$/i.test(
      entryPath
    )
  ) {
    return 0;
  }
  // Tier 1: Frontend JS/TS bootstrapper (strictly ahead of App.tsx and index.html)
  if (/(^|\/)(main|index)\.(tsx|jsx)$|(^|\/)(apps\/(web|client)|client|frontend)\/src\/main\.(ts|tsx|js|jsx)$/i.test(entryPath)) {
    return 1;
  }
  // Tier 2: Root App component
  if (/(^|\/)App\.(tsx|jsx)$/i.test(entryPath)) {
    return 2;
  }
  // Tier 4: Static HTML shell fallback
  if (/(^|\/)index\.html$/i.test(entryPath)) {
    return 4;
  }
  // Tier 3: Libraries, CLIs, Rust lib.rs / src/bin/*.rs, declared scripts
  return 3;
}

/**
 * Deterministically constructs a recommended "Start Here" reading sequence for onboarding into a repository.
 * Operates purely on structural landmarks (README, primary entrypoints, root manifests, configuration, shared packages).
 */
export function generateReadingGuidance(
  paths: string[],
  primaryEntrypoints: string[],
  keyLandmarks: LandmarkInfo[],
  isMonorepo: boolean,
  workspaces: string[],
  manifestContents: Record<string, string> = {},
  explicitDeclaredTargets: Map<string, string> = new Map()
): ReadingGuidanceItem[] {
  const guidance: ReadingGuidanceItem[] = [];
  const seenPaths = new Set<string>();
  const pathsSet = new Set(paths);

  const addStep = (
    filePath: string,
    role: ReadingGuidanceRole,
    rationale: string,
    evidence?: string,
    evidenceSource?: ReadingGuidanceEvidenceSource
  ) => {
    if (seenPaths.has(filePath) || !pathsSet.has(filePath)) return;
    seenPaths.add(filePath);
    const lastSlash = filePath.lastIndexOf('/');
    const name = lastSlash >= 0 ? filePath.substring(lastSlash + 1) : filePath;
    guidance.push({
      step: guidance.length + 1,
      path: filePath,
      name,
      role,
      rationale,
      ...(evidence ? { evidence } : {}),
      ...(evidenceSource ? { evidenceSource } : {}),
    });
  };

  // Step 1: High-Level Overview Landmark (README)
  const readmeCandidate = paths.find((p) =>
    /^(readme(\.(md|markdown|rst|txt))?)$/i.test(p)
  );
  if (readmeCandidate) {
    addStep(
      readmeCandidate,
      'overview',
      'Start here for repository intent, high-level features, and architectural context.',
      'Root documentation file providing repository overview and architectural context.',
      'structure'
    );
  }

  // Step 2: Root Manifest / Project & Workspace Layout
  const rootManifestCandidates = [
    'pnpm-workspace.yaml',
    'package.json',
    'Cargo.toml',
    'go.mod',
    'pyproject.toml',
    'setup.py',
    'requirements.txt',
    'pom.xml',
    'build.gradle',
  ];
  for (const candidate of rootManifestCandidates) {
    if (pathsSet.has(candidate)) {
      if (candidate === 'pnpm-workspace.yaml') {
        const declared = workspaces.length > 0 ? workspaces.join(', ') : 'declared packages';
        addStep(
          candidate,
          'root-manifest',
          'Defines repository workspace topology, dependency boundaries, and package links.',
          `pnpm-workspace.yaml declares workspaces: ${declared}`,
          'manifest'
        );
      } else if (candidate === 'package.json') {
        const meta = parsePackageJsonMetadata(manifestContents['package.json'] || '', candidate, pathsSet);
        if (meta?.workspaces && meta.workspaces.length > 0) {
          addStep(
            candidate,
            'root-manifest',
            'Defines repository workspace topology, dependency boundaries, and package links.',
            `package.json declares workspaces: ${meta.workspaces.join(', ')} (${meta.name || 'root'})`,
            'manifest'
          );
        } else {
          const scriptsStr =
            meta?.scripts && meta.scripts.length > 0
              ? ` and scripts: ${meta.scripts.slice(0, 4).join(', ')}`
              : '';
          const depsStr =
            meta?.dependenciesCount !== undefined
              ? ` declares ${meta.dependenciesCount} dependencies`
              : '';
          const nameStr = meta?.name ? ` (${meta.name})` : '';
          addStep(
            candidate,
            'root-manifest',
            'Root package manifest declaring dependencies, build scripts, and engine constraints.',
            `package.json${nameStr}${depsStr}${scriptsStr}`,
            'manifest'
          );
        }
      } else if (candidate === 'go.mod') {
        const meta = parseGoModMetadata(manifestContents['go.mod'] || '');
        const modStr = meta.module ? `module ${meta.module}` : 'Go module';
        const verStr = meta.goVersion ? ` (go ${meta.goVersion})` : '';
        addStep(
          candidate,
          'root-manifest',
          'Root Go module definition declaring module path, Go toolchain version, and dependencies.',
          `go.mod declares ${modStr}${verStr}`,
          'manifest'
        );
      } else if (candidate === 'Cargo.toml') {
        const meta = parseCargoTomlMetadata(manifestContents['Cargo.toml'] || '', candidate, pathsSet);
        const nameStr = meta.name ? `package ${meta.name}` : 'Rust crate';
        const wsStr = meta.isWorkspace ? ' with workspace members' : '';
        addStep(
          candidate,
          'root-manifest',
          isMonorepo
            ? 'Defines repository workspace topology, dependency boundaries, and package links.'
            : 'Root Cargo manifest declaring package metadata, language edition, and crate dependencies.',
          `Cargo.toml declares ${nameStr}${wsStr}`,
          'manifest'
        );
      } else {
        addStep(
          candidate,
          'root-manifest',
          'Project build manifest declaring dependencies and build configuration.',
          `${candidate} defines project dependencies and build targets.`,
          'manifest'
        );
      }
      break;
    }
  }

  // Step 3 & 4: Primary Runtime Entrypoints
  const sortedEntrypoints = [...primaryEntrypoints].sort((a, b) => {
    const tierDiff = getEntrypointPriorityTier(a) - getEntrypointPriorityTier(b);
    if (tierDiff !== 0) return tierDiff;
    return a.localeCompare(b);
  });

  const sharedPackageCandidates = [
    'packages/shared/src/index.ts',
    'packages/shared/package.json',
    'packages/core/src/index.ts',
    'packages/core/package.json',
    'packages/common/src/index.ts',
    'packages/common/package.json',
  ];
  const sharedContractsSet = new Set(isMonorepo ? sharedPackageCandidates : []);

  let entrypointCount = 0;
  for (const entry of sortedEntrypoints) {
    if (entrypointCount >= 2) break;
    if (seenPaths.has(entry) || sharedContractsSet.has(entry)) continue;

    let rationale = 'Execution kickoff point bootstrapping runtime services and routes.';
    let evidence = `Identified runtime entrypoint in repository tree (${entry}).`;
    let evidenceSource: ReadingGuidanceEvidenceSource = 'structure';

    const declaredEv = explicitDeclaredTargets.get(entry);
    if (declaredEv) {
      evidence = declaredEv;
      evidenceSource = 'manifest';
    } else {
      for (const [mPath, content] of Object.entries(manifestContents)) {
        if (mPath.endsWith('package.json')) {
          const meta = parsePackageJsonMetadata(content, mPath, pathsSet);
          const match = meta?.declaredEntrypoints?.find((d) => d.path === entry);
          if (match) {
            evidence = `Declared as package ${match.source} in ${mPath}`;
            evidenceSource = 'manifest';
            break;
          }
        }
      }
    }

    if (/(cmd\/[^/]+\/main\.go|main\.go)$/i.test(entry)) {
      const isCli = /(cli|tool|cmd\/[^/]*cli)/i.test(entry);
      const isServer = /(server|api|daemon|gateway)/i.test(entry);
      rationale = isCli
        ? 'Command-line application entrypoint handling arguments and execution.'
        : isServer
        ? 'Backend service bootstrapper initializing runtime dependencies and service endpoints.'
        : 'Application entrypoint initializing runtime execution and dependencies.';
      if (evidenceSource !== 'manifest') {
        evidence = `Canonical Go application entrypoint convention (${entry})`;
        evidenceSource = 'convention';
      }
    } else if (/(manage|wsgi|asgi)\.py$/i.test(entry)) {
      rationale = 'Python web framework application and server gateway entrypoint.';
      if (evidenceSource !== 'manifest') {
        evidence = `Python application entrypoint (${entry})`;
        evidenceSource = 'convention';
      }
    } else if (/(app\/main|src\/main|src\/[^/]+\/main|main|app)\.py$/i.test(entry)) {
      rationale = 'Python application entrypoint initializing application routes and runtime wiring.';
      if (evidenceSource !== 'manifest') {
        evidence = `Python application entrypoint (${entry})`;
        evidenceSource = 'structure';
      }
    } else if (/(web|client|main\.tsx|app\.tsx|index\.html)/i.test(entry)) {
      rationale = 'Frontend client bootstrapper mounting DOM components and view state.';
      if (evidenceSource !== 'manifest') {
        evidence = `Frontend application entrypoint in ${entry}`;
      }
    } else if (/(server|api)/i.test(entry)) {
      rationale = 'Backend service bootstrapper initializing HTTP routes and dependencies.';
      if (evidenceSource !== 'manifest') {
        evidence = `Backend service bootstrapper in ${entry}`;
      }
    } else if (/(src\/bin\/[^/]+\.rs|main\.rs)$/i.test(entry)) {
      rationale = 'Binary crate entrypoint initializing runtime execution.';
      if (evidenceSource !== 'manifest') {
        evidence = `Rust binary executable root (${entry})`;
        evidenceSource = 'convention';
      }
    } else if (/(lib\.rs)/i.test(entry)) {
      rationale = 'Core module entrypoint exposing public interfaces and exports.';
      if (evidenceSource !== 'manifest') {
        evidence = `Rust crate library root exposing public interfaces (${entry})`;
        evidenceSource = 'convention';
      }
    } else if (/(index\.ts|index\.js)/i.test(entry)) {
      rationale = 'Core module entrypoint exposing public interfaces and exports.';
    }

    addStep(entry, 'entrypoint', rationale, evidence, evidenceSource);
    entrypointCount++;
  }

  // Step 5: Shared Core Contracts or Key Workspace Package (verified via parsed dependencies)
  if (isMonorepo) {
    const parsedManifests = new Map<string, ManifestMetadata>();
    for (const [mPath, content] of Object.entries(manifestContents)) {
      if (mPath.endsWith('package.json')) {
        const meta = parsePackageJsonMetadata(content, mPath, pathsSet);
        if (meta) parsedManifests.set(mPath, meta);
      }
    }

    let addedShared = false;
    for (const sharedCand of sharedPackageCandidates) {
      if (pathsSet.has(sharedCand) && !seenPaths.has(sharedCand)) {
        const pkgDir = sharedCand.startsWith('packages/')
          ? sharedCand.split('/').slice(0, 2).join('/')
          : sharedCand.substring(0, sharedCand.lastIndexOf('/'));
        const sharedPkgJsonPath = `${pkgDir}/package.json`;
        const sharedPkgMeta = parsedManifests.get(sharedPkgJsonPath);
        const sharedPkgName = sharedPkgMeta?.name;

        let referencingApp: string | null = null;
        if (sharedPkgName) {
          for (const [mPath, meta] of parsedManifests.entries()) {
            if (mPath === sharedPkgJsonPath) continue;
            if (meta.allDependencyNames.has(sharedPkgName)) {
              referencingApp = mPath.replace(/\/package\.json$/, '');
              break;
            }
          }
        }

        const evidenceStr =
          referencingApp && sharedPkgName
            ? `Workspace package '${sharedPkgName}' referenced in ${referencingApp}/package.json dependencies`
            : `Discovered workspace library package in ${pkgDir}`;
        const source: ReadingGuidanceEvidenceSource = referencingApp ? 'manifest' : 'structure';

        addStep(
          sharedCand,
          'key-package',
          'Domain contracts and shared models consumed across the monorepo.',
          evidenceStr,
          source
        );
        addedShared = true;
        break;
      }
    }

    if (!addedShared) {
      const keyPkgLandmark = keyLandmarks.find(
        (lm) =>
          !seenPaths.has(lm.path) &&
          (lm.path.startsWith('packages/') ||
            lm.path.startsWith('crates/') ||
            lm.path.startsWith('services/')) &&
          !isConfigOnlyPackage(lm.path.split('/').slice(0, 2).join('/'))
      );
      if (keyPkgLandmark) {
        addStep(
          keyPkgLandmark.path,
          'key-package',
          keyPkgLandmark.description ||
            'Core library package providing foundational domain functionality.',
          `Discovered workspace package landmark at ${keyPkgLandmark.path}`,
          'structure'
        );
      }
    }
  } else {
    const dataLandmark = keyLandmarks.find(
      (lm) =>
        !seenPaths.has(lm.path) &&
        (lm.path.includes('schema') ||
          lm.path.includes('db/') ||
          lm.path.includes('models/'))
    );
    if (dataLandmark) {
      addStep(
        dataLandmark.path,
        'configuration',
        'Persistence schema and database models establishing the domain entity structures.',
        `Database persistence schema defining relational data structures (${dataLandmark.name})`,
        'structure'
      );
    }
  }

  // Step 6: Core Configuration or Infrastructure Definition (Docker / Compose / tsconfig)
  const configCandidates = [
    'docker-compose.yml',
    'docker-compose.yaml',
    'Dockerfile',
    'apps/api/Dockerfile',
    'apps/web/Dockerfile',
    'tsconfig.json',
    'vite.config.ts',
  ];
  for (const config of configCandidates) {
    if (pathsSet.has(config) && !seenPaths.has(config)) {
      const isCompose = config.includes('docker-compose');
      const isDockerfile = config.endsWith('Dockerfile') || config.includes('Dockerfile');
      const isTsConfig = config.includes('tsconfig');
      const isVite = config.includes('vite.config');

      let rationale = 'Central toolchain configuration establishing compiler rules and resolution boundaries.';
      let evidence = `Central compiler and resolution configuration (${config})`;

      if (isCompose) {
        rationale = 'Defines multi-service container orchestration, networking, and runtime dependencies.';
        evidence = `Multi-service container orchestration specification (${config})`;
      } else if (isDockerfile) {
        rationale = 'Container image specification defining build stages, environment setup, and runtime execution.';
        evidence = `Container image build specification (${config})`;
      } else if (isTsConfig) {
        rationale = 'Central toolchain configuration establishing compiler rules and resolution boundaries.';
        evidence = `TypeScript compiler and module resolution configuration (${config})`;
      } else if (isVite) {
        rationale = 'Frontend build and development server configuration.';
        evidence = `Vite bundler and dev server configuration (${config})`;
      }

      addStep(config, 'configuration', rationale, evidence, 'structure');
      break;
    }
  }

  return guidance;
}

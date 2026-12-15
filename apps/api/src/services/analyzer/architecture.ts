import type {
  ArchitectureOverview,
  LandmarkInfo,
  ReadingGuidanceItem,
  ReadingGuidanceRole,
  ReadingGuidanceEvidenceSource,
} from '@archlens/shared';
import type { RawGitTreeItem } from '../github.service.js';
import { detectLandmark } from './categorizer.js';
import {
  ECOSYSTEM_PLUGINS,
  parseCargoTomlMetadata,
  parseGoModMetadata,
  parsePackageJsonMetadata,
  type EcosystemEntrypointContext,
  type PackageJsonMetadata,
} from './ecosystems/index.js';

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

  // 1. Monorepo & Workspace Manifest Detection via registered ecosystem plugins
  for (const plugin of ECOSYSTEM_PLUGINS) {
    const wsDetection = plugin.detectWorkspaces?.(paths, manifestContents);
    if (!wsDetection) continue;
    if (wsDetection.isMonorepo) isMonorepo = true;
    if (!monorepoTool && wsDetection.monorepoTool) {
      monorepoTool = wsDetection.monorepoTool;
    }
    for (const ws of wsDetection.declaredWorkspaces) {
      declaredWorkspacesSet.add(ws);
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

  // 3a. Author-declared entrypoints across registered ecosystem plugins
  const entrypointCtx: EcosystemEntrypointContext = {
    paths,
    pathsSet,
    manifestContents,
    addEntrypoint,
    recordDeclaredTarget: (targetPath, evidence) => {
      explicitDeclaredTargets.set(targetPath, evidence);
    },
    isConfigOnlyPackage,
    isHardExcluded,
  };
  for (const plugin of ECOSYSTEM_PLUGINS) {
    plugin.collectDeclaredEntrypoints?.(entrypointCtx);
  }

  // 3b. Workspace application entrypoints across discovered concrete workspaces
  const allWorkspaces = Array.from(new Set([...workspaces, ...nestedManifestDirs]));
  for (const ws of allWorkspaces) {
    if (ws.includes('*') || isConfigOnlyPackage(ws)) continue;
    const wsPrefix = ws.endsWith('/') ? ws : `${ws}/`;
    const wsCandidates = ECOSYSTEM_PLUGINS.flatMap(
      (plugin) => plugin.getWorkspaceEntrypointCandidates?.(wsPrefix) ?? []
    );
    for (const cand of wsCandidates) {
      addEntrypoint(cand);
    }
  }

  // 3c. Idiomatic language & framework conventions across repository
  const idiomaticCandidates = ECOSYSTEM_PLUGINS.flatMap(
    (plugin) => plugin.getIdiomaticEntrypoints?.() ?? []
  );

  for (const cand of idiomaticCandidates) {
    addEntrypoint(cand);
  }

  // Dynamic search for Go cmd/<service>/main.go, Python src/<pkg>/main.py, Rust src/bin/*.rs,
  // and package-root / src-root workspace entrypoints (explicitly excluding internal barrels & config packages)
  const dynamicPatterns = ECOSYSTEM_PLUGINS.flatMap(
    (plugin) => plugin.getDynamicEntrypointPatterns?.() ?? []
  );
  for (const p of paths) {
    if (isHeuristicallyExcluded(p)) continue;

    if (dynamicPatterns.some((pattern) => pattern.test(p))) {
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
    const parsedManifests = new Map<string, PackageJsonMetadata>();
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

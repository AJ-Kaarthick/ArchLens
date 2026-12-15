import type {
  EcosystemId,
  ImportGraphSummary,
  ModuleHotspot,
  ModuleImportEdge,
} from '@archlens/shared';
import type { RawGitTreeItem } from '../github.service.js';
import { parseGoModMetadata, parsePackageJsonMetadata } from './ecosystems/index.js';

const NODE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const NODE_TRY_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

interface WorkspacePackageTarget {
  name: string;
  dir: string;
  entryPath?: string;
}

interface GoModuleTarget {
  modulePrefix: string;
  dir: string;
}

function getEcosystemForPath(filePath: string): EcosystemId | null {
  const lower = filePath.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx < 0) return null;
  const ext = lower.slice(dotIdx);
  if (NODE_EXTENSIONS.has(ext)) return 'node';
  if (ext === '.py') return 'python';
  if (ext === '.go') return 'go';
  if (ext === '.rs') return 'rust';
  return null;
}

function dirnamePosix(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(0, idx) : '';
}

function joinNormalizedPosix(baseDir: string, relPath: string): string | null {
  const combined = baseDir ? `${baseDir}/${relPath}` : relPath;
  const parts: string[] = [];
  for (const seg of combined.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

function stripCommentsCStyle(content: string): string {
  return content.replace(
    /"(?:\\.|[^"\r\n\\])*"|'(?:\\.|[^'\r\n\\])*'|`(?:\\.|[^`\\])*`|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    (match) => (match.startsWith('//') || match.startsWith('/*') ? ' ' : match)
  );
}

function stripCommentsPython(content: string): string {
  return content.replace(
    /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\r\n\\])*"|'(?:\\.|[^'\r\n\\])*'|#[^\r\n]*/g,
    (match) =>
      match.startsWith('#') || match.startsWith('"""') || match.startsWith("'''") ? ' ' : match
  );
}

function resolveNodeTarget(baseNoSlash: string, blobPathsSet: Set<string>): string | null {
  if (blobPathsSet.has(baseNoSlash)) return baseNoSlash;

  const withoutJsExt = baseNoSlash.replace(/\.(?:js|mjs|cjs|jsx)$/i, '');
  const candidates: string[] = [];
  for (const ext of NODE_TRY_EXTENSIONS) {
    candidates.push(`${withoutJsExt}${ext}`);
  }
  if (withoutJsExt !== baseNoSlash) {
    for (const ext of NODE_TRY_EXTENSIONS) {
      candidates.push(`${baseNoSlash}${ext}`);
    }
  }
  for (const ext of NODE_TRY_EXTENSIONS) {
    candidates.push(`${baseNoSlash}/index${ext}`);
  }

  for (const cand of candidates) {
    if (blobPathsSet.has(cand)) return cand;
  }
  return null;
}

function buildWorkspacePackageMap(
  manifestContents: Record<string, string>,
  blobPathsSet: Set<string>
): Map<string, WorkspacePackageTarget> {
  const map = new Map<string, WorkspacePackageTarget>();

  for (const [manifestPath, content] of Object.entries(manifestContents)) {
    if (!manifestPath.endsWith('package.json')) continue;
    const meta = parsePackageJsonMetadata(content, manifestPath, blobPathsSet);
    if (!meta?.name) continue;

    const dir = dirnamePosix(manifestPath);
    let entryPath = meta.declaredEntrypoints?.[0]?.path;
    if (!entryPath) {
      const fallbacks = [
        'src/index.ts',
        'src/index.tsx',
        'src/index.js',
        'index.ts',
        'index.tsx',
        'index.js',
      ];
      for (const fb of fallbacks) {
        const candidate = dir ? `${dir}/${fb}` : fb;
        if (blobPathsSet.has(candidate)) {
          entryPath = candidate;
          break;
        }
      }
    }

    map.set(meta.name, { name: meta.name, dir, entryPath });
  }

  return map;
}

function extractNodeEdges(
  fromPath: string,
  content: string,
  blobPathsSet: Set<string>,
  workspaceMap: Map<string, WorkspacePackageTarget>
): Array<{ to: string; specifier: string }> {
  const cleaned = stripCommentsCStyle(content);
  const specifiers: string[] = [];

  const importExportRe =
    /(?:^|[;\s}])(?:import|export)\s+(?:type\s+)?(?:[^;'"{}]*?\s+from\s+|\{[^;{}]*\}\s+from\s+|\*\s+as\s+[a-zA-Z0-9_$]+\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const match of cleaned.matchAll(importExportRe)) {
    if (match[1]) specifiers.push(match[1]);
  }

  const requireRe = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of cleaned.matchAll(requireRe)) {
    if (match[1]) specifiers.push(match[1]);
  }

  const dynamicImportRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of cleaned.matchAll(dynamicImportRe)) {
    if (match[1]) specifiers.push(match[1]);
  }

  const fromDir = dirnamePosix(fromPath);
  const resolved: Array<{ to: string; specifier: string }> = [];

  for (const specifier of specifiers) {
    if (specifier.startsWith('.')) {
      const joined = joinNormalizedPosix(fromDir, specifier);
      if (!joined) continue;
      const target = resolveNodeTarget(joined, blobPathsSet);
      if (target) {
        resolved.push({ to: target, specifier });
      }
      continue;
    }

    const directPkg = workspaceMap.get(specifier);
    if (directPkg?.entryPath) {
      resolved.push({ to: directPkg.entryPath, specifier });
      continue;
    }

    for (const [pkgName, info] of workspaceMap.entries()) {
      if (specifier.startsWith(`${pkgName}/`)) {
        const sub = specifier.slice(pkgName.length + 1).replace(/^dist\//, 'src/');
        const subCandidates = [
          info.dir ? `${info.dir}/${sub}` : sub,
          info.dir ? `${info.dir}/src/${sub}` : `src/${sub}`,
        ];
        for (const base of subCandidates) {
          const target = resolveNodeTarget(base, blobPathsSet);
          if (target) {
            resolved.push({ to: target, specifier });
            break;
          }
        }
        break;
      }
    }
  }

  return resolved;
}

function resolvePythonModulePath(modPath: string, blobPathsSet: Set<string>): string | null {
  const clean = modPath.replace(/^\/+|\/+$/g, '');
  if (!clean) return null;
  const candidates = [
    `${clean}.py`,
    `${clean}/__init__.py`,
    `src/${clean}.py`,
    `src/${clean}/__init__.py`,
  ];
  for (const cand of candidates) {
    if (blobPathsSet.has(cand)) return cand;
  }
  return null;
}

function extractPythonEdges(
  fromPath: string,
  content: string,
  blobPathsSet: Set<string>
): Array<{ to: string; specifier: string }> {
  const cleaned = stripCommentsPython(content);
  const fromDir = dirnamePosix(fromPath);
  const resolved: Array<{ to: string; specifier: string }> = [];

  const fromImportRe =
    /^\s*from\s+(\.{1,3}[a-zA-Z0-9_.]*|[a-zA-Z_][a-zA-Z0-9_.]*)\s+import\s+(\([\s\S]*?\)|[^\r\n\\]+)/gm;
  for (const match of cleaned.matchAll(fromImportRe)) {
    const moduleExpr = match[1].trim();
    const importedNames = match[2]
      .replace(/[()]/g, '')
      .split(',')
      .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
      .filter(Boolean);

    if (moduleExpr.startsWith('.')) {
      const dotMatch = moduleExpr.match(/^(\.+)(.*)$/);
      if (!dotMatch) continue;
      const upLevels = dotMatch[1].length - 1;
      const rest = dotMatch[2].replace(/\./g, '/');

      let baseDir = fromDir;
      let valid = true;
      for (let i = 0; i < upLevels; i++) {
        if (!baseDir) {
          valid = false;
          break;
        }
        baseDir = dirnamePosix(baseDir);
      }
      if (!valid) continue;

      let matchedSubmodule = false;
      for (const name of importedNames) {
        if (name === '*') continue;
        const candidatePath = [baseDir, rest, name].filter(Boolean).join('/');
        const found = resolvePythonModulePath(candidatePath, blobPathsSet);
        if (found) {
          const specPrefix = moduleExpr.endsWith('.') ? moduleExpr : `${moduleExpr}.`;
          resolved.push({ to: found, specifier: `${specPrefix}${name}` });
          matchedSubmodule = true;
        }
      }

      if (!matchedSubmodule && rest) {
        const modTarget = baseDir ? `${baseDir}/${rest}` : rest;
        const found = resolvePythonModulePath(modTarget, blobPathsSet);
        if (found) {
          resolved.push({ to: found, specifier: moduleExpr });
        }
      }
      continue;
    }

    const slashMod = moduleExpr.replace(/\./g, '/');
    let matchedSub = false;
    for (const name of importedNames) {
      if (name === '*') continue;
      const foundSub = resolvePythonModulePath(`${slashMod}/${name}`, blobPathsSet);
      if (foundSub) {
        resolved.push({ to: foundSub, specifier: `${moduleExpr}.${name}` });
        matchedSub = true;
      }
    }

    if (!matchedSub) {
      const foundMod = resolvePythonModulePath(slashMod, blobPathsSet);
      if (foundMod) {
        resolved.push({ to: foundMod, specifier: moduleExpr });
      }
    }
  }

  const directImportRe = /^\s*import\s+([a-zA-Z_][a-zA-Z0-9_.,\s]+)$/gm;
  for (const match of cleaned.matchAll(directImportRe)) {
    const items = match[1].split(',');
    for (const item of items) {
      const modName = item.trim().split(/\s+as\s+/)[0]?.trim();
      if (!modName) continue;
      const found = resolvePythonModulePath(modName.replace(/\./g, '/'), blobPathsSet);
      if (found) {
        resolved.push({ to: found, specifier: modName });
      }
    }
  }

  return resolved;
}

function buildGoModuleTargets(manifestContents: Record<string, string>): GoModuleTarget[] {
  const targets: GoModuleTarget[] = [];
  for (const [manifestPath, content] of Object.entries(manifestContents)) {
    if (!manifestPath.endsWith('go.mod')) continue;
    const meta = parseGoModMetadata(content);
    if (meta.module) {
      targets.push({ modulePrefix: meta.module, dir: dirnamePosix(manifestPath) });
    }
  }
  targets.sort((a, b) => b.modulePrefix.length - a.modulePrefix.length);
  return targets;
}

function pickGoPackageFile(pkgDir: string, goFilesByDir: Map<string, string[]>): string | null {
  const files = goFilesByDir.get(pkgDir);
  if (!files || files.length === 0) return null;
  const nonTest = files.filter((f) => !f.endsWith('_test.go'));
  if (nonTest.length === 0) return null;
  const dirBase = pkgDir.split('/').pop() || '';
  const exactMatch = nonTest.find((f) => f.endsWith(`/${dirBase}.go`) || f === `${dirBase}.go`);
  if (exactMatch) return exactMatch;
  const mainFile = nonTest.find((f) => f.endsWith('/main.go') || f === 'main.go');
  return mainFile ?? nonTest[0];
}

function extractGoEdges(
  content: string,
  goModules: GoModuleTarget[],
  goFilesByDir: Map<string, string[]>
): Array<{ to: string; specifier: string }> {
  if (goModules.length === 0) return [];
  const cleaned = stripCommentsCStyle(content);
  const specifiers: string[] = [];

  const blockRe = /\bimport\s*\(([\s\S]*?)\)/g;
  for (const block of cleaned.matchAll(blockRe)) {
    for (const lineMatch of block[1].matchAll(/["']([^"']+)["']/g)) {
      if (lineMatch[1]) specifiers.push(lineMatch[1]);
    }
  }

  const singleRe = /^\s*import\s+(?:[a-zA-Z_][a-zA-Z0-9_.]*\s+)?["']([^"']+)["']/gm;
  for (const single of cleaned.matchAll(singleRe)) {
    if (single[1]) specifiers.push(single[1]);
  }

  const resolved: Array<{ to: string; specifier: string }> = [];
  for (const specifier of specifiers) {
    for (const mod of goModules) {
      if (specifier === mod.modulePrefix || specifier.startsWith(`${mod.modulePrefix}/`)) {
        const relPkg =
          specifier === mod.modulePrefix ? '' : specifier.slice(mod.modulePrefix.length + 1);
        const targetDir = [mod.dir, relPkg].filter(Boolean).join('/');
        const targetFile = pickGoPackageFile(targetDir, goFilesByDir);
        if (targetFile) {
          resolved.push({ to: targetFile, specifier });
        }
        break;
      }
    }
  }

  return resolved;
}

function findRustCrateSrcDir(
  fromPath: string,
  manifestContents: Record<string, string>,
  blobPathsSet: Set<string>
): string {
  let dir: string | null = dirnamePosix(fromPath);
  while (dir !== null) {
    const cargoPath = dir ? `${dir}/Cargo.toml` : 'Cargo.toml';
    if (cargoPath in manifestContents) {
      const candidateSrc = dir ? `${dir}/src` : 'src';
      if (blobPathsSet.has(`${candidateSrc}/lib.rs`) || blobPathsSet.has(`${candidateSrc}/main.rs`)) {
        return candidateSrc;
      }
      return dir ? `${dir}/src` : 'src';
    }
    dir = dir ? dirnamePosix(dir) : null;
  }
  return fromPath.startsWith('src/') ? 'src' : dirnamePosix(fromPath);
}

function resolveRustModuleFile(basePath: string, blobPathsSet: Set<string>): string | null {
  const clean = basePath.replace(/^\/+|\/+$/g, '');
  if (!clean) return null;
  for (const cand of [`${clean}.rs`, `${clean}/mod.rs`]) {
    if (blobPathsSet.has(cand)) return cand;
  }
  return null;
}

function extractRustEdges(
  fromPath: string,
  content: string,
  manifestContents: Record<string, string>,
  blobPathsSet: Set<string>
): Array<{ to: string; specifier: string }> {
  const cleaned = stripCommentsCStyle(content);
  const fromDir = dirnamePosix(fromPath);
  const crateSrcDir = findRustCrateSrcDir(fromPath, manifestContents, blobPathsSet);
  const resolved: Array<{ to: string; specifier: string }> = [];

  // mod foo; declarations
  const modRe = /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*;/gm;
  for (const match of cleaned.matchAll(modRe)) {
    const modName = match[1];
    const isRootMod =
      fromPath.endsWith('/lib.rs') ||
      fromPath === 'lib.rs' ||
      fromPath.endsWith('/main.rs') ||
      fromPath === 'main.rs' ||
      fromPath.endsWith('/mod.rs');
    const searchDir = isRootMod ? fromDir : fromPath.replace(/\.rs$/, '');
    const base = searchDir ? `${searchDir}/${modName}` : modName;
    const target = resolveRustModuleFile(base, blobPathsSet);
    if (target) {
      resolved.push({ to: target, specifier: `mod ${modName}` });
    }
  }

  // use crate::... / use self::... / use super::...
  const useRe = /\buse\s+(crate|self|super)::([^;]+);/g;
  for (const match of cleaned.matchAll(useRe)) {
    const rootKind = match[1];
    const body = match[2].trim();

    let anchorDir = crateSrcDir;
    if (rootKind === 'self') anchorDir = fromDir;
    if (rootKind === 'super') anchorDir = dirnamePosix(fromDir);

    const expandBranch = (expr: string): string[] => {
      const braceIdx = expr.indexOf('{');
      if (braceIdx === -1) return [expr.trim()];
      const prefix = expr.slice(0, braceIdx).replace(/::\s*$/, '');
      const closeIdx = expr.lastIndexOf('}');
      if (closeIdx <= braceIdx) return [prefix];
      const inner = expr.slice(braceIdx + 1, closeIdx);
      return inner
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part && part !== 'self' && part !== '*')
        .map((part) => (prefix ? `${prefix}::${part}` : part));
    };

    for (const branch of expandBranch(body)) {
      const segments = branch
        .split('::')
        .map((s) => s.trim())
        .filter(Boolean);
      if (segments.length === 0) continue;

      // Try full prefix down to top module (handles `crate::services::auth::verify_token`)
      for (let len = segments.length; len >= 1; len--) {
        const modSegs = segments.slice(0, len);
        const modPath = [anchorDir, ...modSegs].filter(Boolean).join('/');
        const target = resolveRustModuleFile(modPath, blobPathsSet);
        if (target) {
          resolved.push({ to: target, specifier: `${rootKind}::${branch}` });
          break;
        }
      }
    }
  }

  return resolved;
}

/**
 * Extracts resolved internal static module import edges and hub hotspots
 * cleanly across Node/TS, Python, Go, and Rust source files without cloning.
 */
export function extractImportGraph(
  rawTree: RawGitTreeItem[],
  manifestContents: Record<string, string>,
  sourceContents: Record<string, string>,
  options: { truncated?: boolean } = {}
): ImportGraphSummary | undefined {
  const analyzedPaths = Object.keys(sourceContents);
  if (analyzedPaths.length === 0) {
    return undefined;
  }

  const blobPathsSet = new Set<string>();
  const goFilesByDir = new Map<string, string[]>();

  for (const item of rawTree) {
    if (item.type !== 'blob') continue;
    blobPathsSet.add(item.path);
    if (item.path.endsWith('.go')) {
      const dir = dirnamePosix(item.path);
      const list = goFilesByDir.get(dir) ?? [];
      list.push(item.path);
      goFilesByDir.set(dir, list);
    }
  }
  for (const list of goFilesByDir.values()) {
    list.sort();
  }

  const workspaceMap = buildWorkspacePackageMap(manifestContents, blobPathsSet);
  const goModules = buildGoModuleTargets(manifestContents);

  const edgeMap = new Map<string, ModuleImportEdge>();
  const fileStats = new Map<
    string,
    { inboundCount: number; outboundCount: number; ecosystem: EcosystemId }
  >();

  const ensureStat = (filePath: string, fallbackEco: EcosystemId) => {
    const existing = fileStats.get(filePath);
    if (existing) return existing;
    const eco = getEcosystemForPath(filePath) ?? fallbackEco;
    const created = { inboundCount: 0, outboundCount: 0, ecosystem: eco };
    fileStats.set(filePath, created);
    return created;
  };

  for (const fromPath of analyzedPaths) {
    const content = sourceContents[fromPath];
    const ecosystem = getEcosystemForPath(fromPath);
    if (!content || !ecosystem) continue;

    let candidates: Array<{ to: string; specifier: string }> = [];
    if (ecosystem === 'node') {
      candidates = extractNodeEdges(fromPath, content, blobPathsSet, workspaceMap);
    } else if (ecosystem === 'python') {
      candidates = extractPythonEdges(fromPath, content, blobPathsSet);
    } else if (ecosystem === 'go') {
      candidates = extractGoEdges(content, goModules, goFilesByDir);
    } else if (ecosystem === 'rust') {
      candidates = extractRustEdges(fromPath, content, manifestContents, blobPathsSet);
    }

    for (const cand of candidates) {
      if (!cand.to || cand.to === fromPath) continue;
      const edgeKey = `${fromPath}=>${cand.to}`;
      if (edgeMap.has(edgeKey)) continue;

      edgeMap.set(edgeKey, {
        from: fromPath,
        to: cand.to,
        specifier: cand.specifier,
        ecosystem,
      });

      const fromStat = ensureStat(fromPath, ecosystem);
      fromStat.outboundCount += 1;

      const toStat = ensureStat(cand.to, ecosystem);
      toStat.inboundCount += 1;
    }
  }

  const edges = Array.from(edgeMap.values()).sort((a, b) => {
    const fromCmp = a.from.localeCompare(b.from);
    if (fromCmp !== 0) return fromCmp;
    return a.to.localeCompare(b.to);
  });

  const hotspots: ModuleHotspot[] = Array.from(fileStats.entries())
    .filter(([, stat]) => stat.inboundCount > 0 || stat.outboundCount > 0)
    .map(([filePath, stat]) => ({
      path: filePath,
      inboundCount: stat.inboundCount,
      outboundCount: stat.outboundCount,
      ecosystem: stat.ecosystem,
    }))
    .sort((a, b) => {
      if (b.inboundCount !== a.inboundCount) return b.inboundCount - a.inboundCount;
      if (b.outboundCount !== a.outboundCount) return b.outboundCount - a.outboundCount;
      return a.path.localeCompare(b.path);
    })
    .slice(0, 10);

  return {
    analyzedFiles: analyzedPaths.length,
    totalEdges: edges.length,
    truncated: Boolean(options.truncated),
    edges,
    hotspots,
  };
}

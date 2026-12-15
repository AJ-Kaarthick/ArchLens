import type { LandmarkInfo } from '@archlens/shared';
import type { RawGitTreeItem } from '../github.service.js';

export const MAX_IMPORT_SOURCE_BYTES = 128 * 1024; // 128 KB

const SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.rs',
]);

const EXCLUDED_DIR_PATTERNS = [
  /(?:^|\/)node_modules\//i,
  /(?:^|\/)vendor\//i,
  /(?:^|\/)\.git\//i,
  /(?:^|\/)dist\//i,
  /(?:^|\/)build\//i,
  /(?:^|\/)target\//i,
  /(?:^|\/)\.venv\//i,
  /(?:^|\/)venv\//i,
  /(?:^|\/)__pycache__\//i,
  /(?:^|\/)\.cache\//i,
  /(?:^|\/)\.next\//i,
  /(?:^|\/)\.turbo\//i,
  /(?:^|\/)(test|tests|__tests__|fixture|fixtures|__fixtures__|__mocks__|mocks|benchmarks?)\//i,
];

const TEST_FILE_PATTERN =
  /\.(test|spec)\.[a-zA-Z0-9]+$|_test\.go$|_test\.py$|(^|\/)test_[^/]+\.py$/i;

const PREFERRED_SOURCE_PREFIX = /^(src|apps|packages|cmd|internal|lib)\//i;

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  return dotIdx >= 0 ? base.slice(dotIdx).toLowerCase() : '';
}

function isEligibleSourceBlob(item: RawGitTreeItem): boolean {
  if (item.type !== 'blob') return false;
  if (typeof item.size === 'number' && item.size > MAX_IMPORT_SOURCE_BYTES) return false;
  const ext = getExtension(item.path);
  if (!SOURCE_EXTENSIONS.has(ext)) return false;
  if (EXCLUDED_DIR_PATTERNS.some((pattern) => pattern.test(item.path))) return false;
  if (TEST_FILE_PATTERN.test(item.path)) return false;
  return true;
}

/**
 * Selects up to `maxFiles` non-test, bounded-size source files for static import
 * extraction, prioritizing primary entrypoints and source landmarks first.
 */
export function selectSourcePathsToFetch(
  tree: RawGitTreeItem[],
  context: {
    entrypoints?: string[];
    landmarks?: LandmarkInfo[];
  } = {},
  maxFiles = 20
): { paths: string[]; truncated: boolean } {
  const entrypointOrder = new Map<string, number>();
  (context.entrypoints ?? []).forEach((ep, idx) => {
    if (!entrypointOrder.has(ep)) entrypointOrder.set(ep, idx);
  });

  const landmarkSet = new Set<string>();
  for (const lm of context.landmarks ?? []) {
    landmarkSet.add(lm.path);
  }

  const candidates: Array<{
    path: string;
    tier: number;
    entrypointIndex: number;
    depth: number;
  }> = [];

  for (const item of tree) {
    if (!isEligibleSourceBlob(item)) continue;

    const epIdx = entrypointOrder.get(item.path);
    const isLandmark = landmarkSet.has(item.path);
    const isPreferredDir = PREFERRED_SOURCE_PREFIX.test(item.path);
    const tier = epIdx !== undefined ? 0 : isLandmark ? 1 : isPreferredDir ? 2 : 3;
    const depth = item.path.split('/').length - 1;

    candidates.push({
      path: item.path,
      tier,
      entrypointIndex: epIdx ?? Number.MAX_SAFE_INTEGER,
      depth,
    });
  }

  candidates.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.tier === 0 && a.entrypointIndex !== b.entrypointIndex) {
      return a.entrypointIndex - b.entrypointIndex;
    }
    if (a.depth !== b.depth) return a.depth - b.depth;
    return a.path.localeCompare(b.path);
  });

  const limit = Math.max(0, maxFiles);
  return {
    paths: candidates.slice(0, limit).map((c) => c.path),
    truncated: candidates.length > limit,
  };
}

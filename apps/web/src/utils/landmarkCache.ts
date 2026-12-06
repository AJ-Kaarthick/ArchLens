import type { LandmarkContent, ReadingGuidanceItem } from '@archlens/shared';

export const MAX_LANDMARK_CACHE_ENTRIES = 30;
export const DEFAULT_EXCERPT_LINES = 200;

export class LandmarkSessionCache {
  private readonly maxEntries: number;
  private readonly entries = new Map<string, LandmarkContent>();
  private activeScopeKey: string | null = null;

  constructor(maxEntries = MAX_LANDMARK_CACHE_ENTRIES) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  static buildKey(
    commitSha: string | null | undefined,
    path: string,
    mode: 'excerpt' | 'full',
    startLine: number
  ): string {
    return `${commitSha || 'default'}:${path}:${mode}:${startLine}`;
  }

  /**
   * Synchronizes the cache to the current repository + commit SHA,
   * clearing stale entries automatically whenever the snapshot changes.
   */
  syncScope(repoFullName: string | null | undefined, commitSha: string | null | undefined): void {
    const scopeKey = repoFullName ? `${repoFullName.toLowerCase()}@${commitSha || 'default'}` : null;
    if (this.activeScopeKey !== scopeKey) {
      this.entries.clear();
      this.activeScopeKey = scopeKey;
    }
  }

  get(key: string): LandmarkContent | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    // Refresh recency for bounded LRU eviction
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  set(key: string, value: LandmarkContent): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, value);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

/**
 * Computes a bounded excerpt startLine that surrounds a highlighted line range
 * (e.g. from Semantic Search results) with leading context.
 */
export function computeExcerptStartLine(
  highlightStartLine?: number,
  highlightEndLine?: number,
  windowLines = DEFAULT_EXCERPT_LINES
): number {
  if (!highlightStartLine || highlightStartLine <= 1) {
    return 1;
  }
  const end = highlightEndLine && highlightEndLine >= highlightStartLine
    ? highlightEndLine
    : highlightStartLine;
  const rangeSpan = end - highlightStartLine + 1;
  if (end <= windowLines) {
    return 1;
  }
  const leadingContext = Math.max(10, Math.floor((windowLines - rangeSpan) / 3));
  return Math.max(1, highlightStartLine - leadingContext);
}

export interface ReadingNavigationState {
  currentIndex: number;
  total: number;
  prevItem: ReadingGuidanceItem | null;
  nextItem: ReadingGuidanceItem | null;
}

/**
 * Computes Previous / Next navigation targets across Start Here reading guidance items.
 */
export function getReadingNavigationState(
  guidance: ReadingGuidanceItem[] | undefined,
  currentPath: string | null | undefined,
  currentStep?: number
): ReadingNavigationState | null {
  if (!guidance || guidance.length === 0 || !currentPath) {
    return null;
  }
  const idx = guidance.findIndex((item) =>
    currentStep !== undefined
      ? item.step === currentStep && item.path === currentPath
      : item.path === currentPath
  );
  if (idx === -1) {
    return null;
  }
  return {
    currentIndex: idx,
    total: guidance.length,
    prevItem: idx > 0 ? guidance[idx - 1] : null,
    nextItem: idx + 1 < guidance.length ? guidance[idx + 1] : null,
  };
}

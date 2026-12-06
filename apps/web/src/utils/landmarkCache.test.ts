import { describe, it, expect } from 'vitest';
import type { LandmarkContent, ReadingGuidanceItem } from '@archlens/shared';
import {
  LandmarkSessionCache,
  computeExcerptStartLine,
  getReadingNavigationState,
} from './landmarkCache.js';

function makeContent(path: string, ref = 'sha-1'): LandmarkContent {
  return {
    path,
    name: path.split('/').pop() || path,
    size: 128,
    content: 'line 1\nline 2',
    encoding: 'utf-8',
    isTruncated: false,
    ref,
  };
}

describe('landmarkCache & Code Peek helpers', () => {
  describe('LandmarkSessionCache', () => {
    it('keys entries by commitSha, path, mode, and startLine and enforces bounded LRU eviction', () => {
      const cache = new LandmarkSessionCache(3);

      const k1 = LandmarkSessionCache.buildKey('sha1', 'README.md', 'excerpt', 1);
      const k2 = LandmarkSessionCache.buildKey('sha1', 'package.json', 'excerpt', 1);
      const k3 = LandmarkSessionCache.buildKey('sha1', 'src/index.ts', 'excerpt', 1);
      const k4 = LandmarkSessionCache.buildKey('sha1', 'src/index.ts', 'full', 1);

      cache.set(k1, makeContent('README.md'));
      cache.set(k2, makeContent('package.json'));
      cache.set(k3, makeContent('src/index.ts'));
      expect(cache.size).toBe(3);

      // Access k1 so k2 becomes the least-recently-used entry
      expect(cache.get(k1)?.path).toBe('README.md');

      // Adding k4 should evict k2
      cache.set(k4, makeContent('src/index.ts'));
      expect(cache.size).toBe(3);
      expect(cache.get(k2)).toBeUndefined();
      expect(cache.get(k1)).toBeDefined();
      expect(cache.get(k3)).toBeDefined();
      expect(cache.get(k4)).toBeDefined();
    });

    it('invalidates cached entries automatically when commitSha or repository changes', () => {
      const cache = new LandmarkSessionCache(10);
      cache.syncScope('owner/repo', 'commit-a');

      const key = LandmarkSessionCache.buildKey('commit-a', 'README.md', 'excerpt', 1);
      cache.set(key, makeContent('README.md', 'commit-a'));
      expect(cache.size).toBe(1);

      // Same repo and commit -> retains cache
      cache.syncScope('owner/repo', 'commit-a');
      expect(cache.size).toBe(1);

      // New commit -> clears cache
      cache.syncScope('owner/repo', 'commit-b');
      expect(cache.size).toBe(0);

      // New repo -> clears cache
      cache.set(key, makeContent('README.md', 'commit-b'));
      cache.syncScope('other/repo', 'commit-b');
      expect(cache.size).toBe(0);
    });
  });

  describe('computeExcerptStartLine', () => {
    it('starts at line 1 when target range fits inside initial window and pads earlier lines for deep matches', () => {
      expect(computeExcerptStartLine(undefined, undefined)).toBe(1);
      expect(computeExcerptStartLine(40, 80, 200)).toBe(1);

      const deepStart = computeExcerptStartLine(320, 360, 200);
      expect(deepStart).toBeGreaterThan(1);
      expect(deepStart).toBeLessThan(320);
      expect(deepStart + 200 - 1).toBeGreaterThanOrEqual(360);
    });
  });

  describe('getReadingNavigationState', () => {
    const guidance: ReadingGuidanceItem[] = [
      {
        step: 1,
        path: 'README.md',
        name: 'README.md',
        role: 'overview',
        rationale: 'Overview',
      },
      {
        step: 2,
        path: 'package.json',
        name: 'package.json',
        role: 'root-manifest',
        rationale: 'Manifest',
      },
      {
        step: 3,
        path: 'src/server.ts',
        name: 'server.ts',
        role: 'entrypoint',
        rationale: 'Entry',
      },
    ];

    it('resolves Previous and Next steps accurately across Start Here items', () => {
      const first = getReadingNavigationState(guidance, 'README.md', 1);
      expect(first?.prevItem).toBeNull();
      expect(first?.nextItem?.path).toBe('package.json');

      const middle = getReadingNavigationState(guidance, 'package.json', 2);
      expect(middle?.prevItem?.path).toBe('README.md');
      expect(middle?.nextItem?.path).toBe('src/server.ts');

      const last = getReadingNavigationState(guidance, 'src/server.ts', 3);
      expect(last?.prevItem?.path).toBe('package.json');
      expect(last?.nextItem).toBeNull();
    });
  });
});

import { describe, it, expect, vi } from 'vitest';
import {
  INTRO_SESSION_KEY,
  INTRO_TOTAL_DURATION_MS,
  INTRO_REDUCED_MOTION_DURATION_MS,
  shouldShowIntro,
  markIntroSeen,
  getPrefersReducedMotion,
  getIntroDurationMs,
  getIntroStage,
  type StorageLike,
} from './introState.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

describe('introState utilities', () => {
  describe('sessionStorage gating', () => {
    it('shows intro once per session when key is unset, then suppresses after markIntroSeen', () => {
      const storage = createMemoryStorage();
      expect(shouldShowIntro(storage)).toBe(true);

      markIntroSeen(storage);
      expect(storage.getItem(INTRO_SESSION_KEY)).toBe('1');
      expect(shouldShowIntro(storage)).toBe(false);
    });

    it('returns false cleanly when storage is null or throws in restricted environments', () => {
      expect(shouldShowIntro(null)).toBe(false);

      const brokenStorage: StorageLike = {
        getItem: vi.fn(() => {
          throw new Error('SecurityError: blocked');
        }),
        setItem: vi.fn(() => {
          throw new Error('QuotaExceededError');
        }),
      };

      expect(shouldShowIntro(brokenStorage)).toBe(false);
      expect(() => markIntroSeen(brokenStorage)).not.toThrow();
      expect(() => markIntroSeen(null)).not.toThrow();
    });
  });

  describe('5000ms stage timeline', () => {
    it('progresses through all four blueprint stages across 0..5000ms', () => {
      const stage0 = getIntroStage(0, false);
      expect(stage0.id).toBe('mounting');
      expect(stage0.label).toBe('Mounting deterministic analyzer...');
      expect(stage0.isReady).toBe(false);

      const stage1 = getIntroStage(1600, false);
      expect(stage1.id).toBe('capabilities');
      expect(stage1.label).toBe('Checking API & retrieval capabilities...');
      expect(stage1.isReady).toBe(false);

      const stage2 = getIntroStage(3400, true);
      expect(stage2.id).toBe('calibrating');
      expect(stage2.label).toBe('Calibrating Precision Blueprint workspace...');
      expect(stage2.isReady).toBe(false);

      const stage3 = getIntroStage(4500, true);
      expect(stage3.id).toBe('ready');
      expect(stage3.label).toBe('Ready.');
      expect(stage3.progress).toBe(100);
      expect(stage3.isReady).toBe(true);
      expect(stage3.isComplete).toBe(false);

      const stageDone = getIntroStage(INTRO_TOTAL_DURATION_MS, true);
      expect(stageDone.id).toBe('ready');
      expect(stageDone.isComplete).toBe(true);
    });

    it('holds calibrating at 4500ms if capabilities are still pending, then completes at 5000ms failsafe', () => {
      const pendingAt4600 = getIntroStage(4600, false);
      expect(pendingAt4600.id).toBe('calibrating');
      expect(pendingAt4600.isReady).toBe(false);

      const failsafeAt5000 = getIntroStage(5000, false);
      expect(failsafeAt5000.id).toBe('ready');
      expect(failsafeAt5000.isReady).toBe(true);
      expect(failsafeAt5000.isComplete).toBe(true);
    });
  });

  describe('prefers-reduced-motion support', () => {
    it('detects reduced motion preference safely and shortens duration', () => {
      expect(getPrefersReducedMotion(() => ({ matches: true }))).toBe(true);
      expect(getPrefersReducedMotion(() => ({ matches: false }))).toBe(false);
      expect(
        getPrefersReducedMotion(() => {
          throw new Error('unsupported');
        })
      ).toBe(false);

      expect(getIntroDurationMs(false)).toBe(INTRO_TOTAL_DURATION_MS);
      expect(getIntroDurationMs(true)).toBe(INTRO_REDUCED_MOTION_DURATION_MS);

      const readyReduced = getIntroStage(600, true, true);
      expect(readyReduced.id).toBe('ready');
      expect(readyReduced.isReady).toBe(true);

      const completeReduced = getIntroStage(INTRO_REDUCED_MOTION_DURATION_MS, false, true);
      expect(completeReduced.id).toBe('ready');
      expect(completeReduced.isComplete).toBe(true);
    });
  });
});

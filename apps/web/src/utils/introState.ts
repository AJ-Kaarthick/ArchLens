export const INTRO_SESSION_KEY = 'archlens_intro_seen_v1';
export const INTRO_TOTAL_DURATION_MS = 5000;
export const INTRO_REDUCED_MOTION_DURATION_MS = 900;

export type IntroStageId = 'mounting' | 'capabilities' | 'calibrating' | 'ready';

export interface IntroStage {
  id: IntroStageId;
  label: string;
  progress: number;
  isReady: boolean;
  isComplete: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function getDefaultSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Storage access may throw in sandboxed iframes or strict privacy modes
  }
  return null;
}

export function shouldShowIntro(storage?: StorageLike | null): boolean {
  const target = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!target) {
    return false;
  }

  try {
    return target.getItem(INTRO_SESSION_KEY) !== '1';
  } catch {
    return false;
  }
}

export function markIntroSeen(storage?: StorageLike | null): void {
  const target = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!target) {
    return;
  }

  try {
    target.setItem(INTRO_SESSION_KEY, '1');
  } catch {
    // Ignore restricted storage write failures gracefully
  }
}

export function getPrefersReducedMotion(
  matchMediaFn?: (query: string) => { matches: boolean }
): boolean {
  try {
    if (matchMediaFn) {
      return Boolean(matchMediaFn('(prefers-reduced-motion: reduce)').matches);
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  } catch {
    // Fallback cleanly when matchMedia is unavailable
  }
  return false;
}

export function getIntroDurationMs(reducedMotion = false): number {
  return reducedMotion ? INTRO_REDUCED_MOTION_DURATION_MS : INTRO_TOTAL_DURATION_MS;
}

export function getIntroStage(
  elapsedMs: number,
  capabilitiesReady: boolean,
  reducedMotion = false
): IntroStage {
  const elapsed = Math.max(0, elapsedMs);

  if (reducedMotion) {
    const isDone = elapsed >= INTRO_REDUCED_MOTION_DURATION_MS;
    const isReady = elapsed >= 600 && (capabilitiesReady || isDone);
    if (isReady) {
      return {
        id: 'ready',
        label: 'Ready.',
        progress: 100,
        isReady: true,
        isComplete: isDone,
      };
    }
    return {
      id: capabilitiesReady ? 'calibrating' : 'capabilities',
      label: capabilitiesReady
        ? 'Calibrating Precision Blueprint workspace...'
        : 'Checking API & retrieval capabilities...',
      progress: capabilitiesReady ? 85 : 50,
      isReady: false,
      isComplete: false,
    };
  }

  if (elapsed >= 4500 && (capabilitiesReady || elapsed >= INTRO_TOTAL_DURATION_MS)) {
    return {
      id: 'ready',
      label: 'Ready.',
      progress: 100,
      isReady: true,
      isComplete: elapsed >= INTRO_TOTAL_DURATION_MS,
    };
  }

  if (elapsed >= 3400) {
    const ratio = Math.min(1, (elapsed - 3400) / 1100);
    return {
      id: 'calibrating',
      label: 'Calibrating Precision Blueprint workspace...',
      progress: Math.round(72 + ratio * 23),
      isReady: false,
      isComplete: false,
    };
  }

  if (elapsed >= 1600) {
    const ratio = Math.min(1, (elapsed - 1600) / 1800);
    return {
      id: 'capabilities',
      label: 'Checking API & retrieval capabilities...',
      progress: Math.round(35 + ratio * 37),
      isReady: false,
      isComplete: false,
    };
  }

  const ratio = Math.min(1, elapsed / 1600);
  return {
    id: 'mounting',
    label: 'Mounting deterministic analyzer...',
    progress: Math.round(6 + ratio * 29),
    isReady: false,
    isComplete: false,
  };
}

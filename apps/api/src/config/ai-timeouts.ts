export const AI_TIMEOUT_DEFAULTS = {
  providerTimeoutMs: 20_000,
  providerTimeoutMinMs: 1_000,
  providerTimeoutMaxMs: 120_000,
  jobTimeoutMs: 60_000,
  jobTimeoutMinMs: 5_000,
  jobTimeoutMaxMs: 180_000,
} as const;

export interface AITimeoutConfig {
  providerTimeoutMs: number;
  jobTimeoutMs: number;
}

/**
 * Reads AI provider per-attempt and background job timeout budgets from env
 * with sensible defaults and headroom invariants so fallback attempts are not
 * prematurely aborted by an undersized overall deadline.
 */
export function getAITimeoutConfig(
  env: Record<string, string | undefined> = process.env
): AITimeoutConfig {
  const parseClampedInt = (
    raw: string | undefined,
    fallback: number,
    min: number,
    max: number
  ): number => {
    if (!raw || !raw.trim()) return fallback;
    const parsed = Number.parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
    return Math.min(max, Math.max(min, parsed));
  };

  const providerTimeoutMs = parseClampedInt(
    env.AI_PROVIDER_TIMEOUT_MS,
    AI_TIMEOUT_DEFAULTS.providerTimeoutMs,
    AI_TIMEOUT_DEFAULTS.providerTimeoutMinMs,
    AI_TIMEOUT_DEFAULTS.providerTimeoutMaxMs
  );

  const requestedJobTimeoutMs = parseClampedInt(
    env.AI_JOB_TIMEOUT_MS,
    AI_TIMEOUT_DEFAULTS.jobTimeoutMs,
    AI_TIMEOUT_DEFAULTS.jobTimeoutMinMs,
    AI_TIMEOUT_DEFAULTS.jobTimeoutMaxMs
  );

  const minHeadroomMs = Math.min(
    AI_TIMEOUT_DEFAULTS.jobTimeoutMaxMs,
    providerTimeoutMs * 3
  );

  return {
    providerTimeoutMs,
    jobTimeoutMs: Math.max(requestedJobTimeoutMs, minHeadroomMs),
  };
}

/**
 * Safely extracts and validates a user-supplied per-request GitHub PAT from
 * the `X-GitHub-Token` HTTP header.
 *
 * Security notes:
 * - Never persisted to PostgreSQL, logs, or URL query strings.
 * - Rejects control characters, whitespace, and oversized strings so
 *   malformed headers never reach `fetch` Header validation or GitHub.
 */
export function extractGitHubTokenHeader(
  headers: Record<string, unknown> | undefined
): string | undefined {
  if (!headers) return undefined;
  const raw = headers['x-github-token'];
  if (typeof raw !== 'string') return undefined;

  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) {
    return undefined;
  }

  // Reject control chars or embedded whitespace
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      return undefined;
    }
  }

  return trimmed;
}

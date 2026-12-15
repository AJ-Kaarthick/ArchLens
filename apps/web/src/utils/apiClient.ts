export const SESSION_GITHUB_PAT_KEY = 'archlens_session_github_pat';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Restricted storage environment
  }
  return null;
}

export function getSessionPat(storage: StorageLike | null = getDefaultStorage()): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_GITHUB_PAT_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function setSessionPat(
  token: string,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage) return false;
  const trimmed = token.trim();
  if (!trimmed) {
    clearSessionPat(storage);
    return false;
  }
  try {
    storage.setItem(SESSION_GITHUB_PAT_KEY, trimmed);
    return true;
  } catch {
    return false;
  }
}

export function clearSessionPat(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SESSION_GITHUB_PAT_KEY);
  } catch {
    // Ignore restricted storage failures
  }
}

export function hasSessionPat(storage: StorageLike | null = getDefaultStorage()): boolean {
  return getSessionPat(storage) !== null;
}

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;
type FetchHeaders = FetchInit['headers'];

export interface ApiFetchOptions extends FetchInit {
  storage?: StorageLike | null;
  fetchFn?: typeof fetch;
}

export function buildApiHeaders(
  initHeaders?: FetchHeaders,
  storage: StorageLike | null = getDefaultStorage()
): Headers {
  const headers = new Headers(initHeaders);
  const pat = getSessionPat(storage);
  if (pat && !headers.has('X-GitHub-Token')) {
    headers.set('X-GitHub-Token', pat);
  }
  return headers;
}

export async function apiFetch(
  input: FetchInput,
  options: ApiFetchOptions = {}
): Promise<Response> {
  const { storage, fetchFn, headers: initHeaders, ...rest } = options;
  const headers = buildApiHeaders(initHeaders, storage ?? getDefaultStorage());
  const impl = fetchFn ?? fetch;
  return impl(input, {
    ...rest,
    headers,
  });
}

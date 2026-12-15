import { describe, it, expect, vi } from 'vitest';
import {
  SESSION_GITHUB_PAT_KEY,
  getSessionPat,
  setSessionPat,
  clearSessionPat,
  hasSessionPat,
  apiFetch,
} from './apiClient.js';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

describe('apiClient session PAT management', () => {
  it('stores, reads, checks, and clears session PAT in sessionStorage', () => {
    const storage = createMemoryStorage();
    expect(hasSessionPat(storage)).toBe(false);
    expect(getSessionPat(storage)).toBeNull();

    expect(setSessionPat('  github_pat_abc123  ', storage)).toBe(true);
    expect(hasSessionPat(storage)).toBe(true);
    expect(getSessionPat(storage)).toBe('github_pat_abc123');
    expect(storage.getItem(SESSION_GITHUB_PAT_KEY)).toBe('github_pat_abc123');

    clearSessionPat(storage);
    expect(hasSessionPat(storage)).toBe(false);
    expect(getSessionPat(storage)).toBeNull();
  });

  it('attaches X-GitHub-Token on apiFetch when session PAT is set and omits when cleared', async () => {
    const storage = createMemoryStorage();
    const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 })
    );

    setSessionPat('ghp_sessionTokenExample1234567890123456', storage);
    await apiFetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'acme/private' }),
      storage,
      fetchFn: fetchMock,
    });

    const firstInit = fetchMock.mock.calls[0][1];
    const firstHeaders = new Headers(firstInit?.headers);
    expect(firstHeaders.get('X-GitHub-Token')).toBe('ghp_sessionTokenExample1234567890123456');
    expect(firstHeaders.get('Content-Type')).toBe('application/json');

    clearSessionPat(storage);
    await apiFetch('/api/capabilities', {
      storage,
      fetchFn: fetchMock,
    });

    const secondInit = fetchMock.mock.calls[1][1];
    const secondHeaders = new Headers(secondInit?.headers);
    expect(secondHeaders.has('X-GitHub-Token')).toBe(false);
  });
});

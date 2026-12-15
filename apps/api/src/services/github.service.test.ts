import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  GitHubService,
  GitHubRateLimitError,
  GitHubNotFoundError,
  GitHubTreeTooLargeError,
  GitHubPrivateRepositoryError,
  GitHubTimeoutError,
  GitHubDirectoryError,
  GitHubBinaryFileError,
  MAX_TREE_ITEMS,
  MAX_FILE_SIZE_BYTES,
} from './github.service.js';

describe('GitHubService (Offline / Mocked)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('handles 403 / 429 rate limits and throws GitHubRateLimitError with reset timestamp', async () => {
    const resetTimestamp = Math.floor(Date.now() / 1000) + 3600; // 1 hour in future

    const createMockResponse = () =>
      new Response(
        JSON.stringify({
          message: 'API rate limit exceeded for user. Please check documentation.',
          documentation_url:
            'https://docs.github.com/rest/overview/resources-in-the-rest-api#rate-limiting',
        }),
        {
          status: 403,
          headers: {
            'x-ratelimit-remaining': '0',
            'x-ratelimit-reset': String(resetTimestamp),
            'content-type': 'application/json',
          },
        }
      );

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => createMockResponse());

    const service = new GitHubService({ baseUrl: 'https://api.github.com' });

    await expect(service.getRepositoryMetadata('testowner', 'testrepo')).rejects.toThrow(
      GitHubRateLimitError
    );

    // Verify error properties
    try {
      await service.getRepositoryMetadata('testowner', 'testrepo');
    } catch (err: any) {
      expect(err).toBeInstanceOf(GitHubRateLimitError);
      expect(err.isRateLimit).toBe(true);
      expect(err.message).toContain('API rate limit exceeded');
      expect(err.resetAt).toBeInstanceOf(Date);
      expect(err.suggestedAction.toLowerCase()).toContain('rate limit');
    }
  });

  it('enforces 10,000-item tree bound and throws GitHubTreeTooLargeError', async () => {
    // Generate mock tree of 10,001 items
    const largeTree = Array.from({ length: MAX_TREE_ITEMS + 1 }, (_, i) => ({
      path: `file_${i}.ts`,
      mode: '100644',
      type: 'blob' as const,
      sha: `sha_${i}`,
      size: 100,
    }));

    const mockResponse = new Response(
      JSON.stringify({
        sha: 'root-sha',
        url: 'https://api.github.com/tree',
        tree: largeTree,
        truncated: false,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse);

    const service = new GitHubService();

    await expect(service.getGitTree('owner', 'large-repo', 'main')).rejects.toThrow(
      GitHubTreeTooLargeError
    );
  });

  it('handles truncated: true tree flag as exceeding bound', async () => {
    const mockResponse = new Response(
      JSON.stringify({
        sha: 'root-sha',
        url: 'https://api.github.com/tree',
        tree: [],
        truncated: true,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse);

    const service = new GitHubService();

    await expect(service.getGitTree('owner', 'truncated-repo', 'main')).rejects.toThrow(
      GitHubTreeTooLargeError
    );
  });

  it('enforces landmark content size bound of 256KB and returns truncated flag', async () => {
    const oversizedBytes = 300 * 1024; // 300 KB
    const mockResponse = new Response(
      JSON.stringify({
        name: 'large-file.json',
        path: 'large-file.json',
        size: oversizedBytes,
        encoding: 'base64',
        content: Buffer.from('test').toString('base64'),
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse);

    const service = new GitHubService();
    const result = await service.getFileContent('owner', 'repo', 'large-file.json');

    expect(result.isTruncated).toBe(true);
    expect(result.content).toContain('exceeds display limit');
  });

  it('throws GitHubNotFoundError on 404 response', async () => {
    const mockResponse = new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse);

    const service = new GitHubService();
    await expect(service.getRepositoryMetadata('nonexistent', 'missing')).rejects.toThrow(
      GitHubNotFoundError
    );
  });

  it('configures Authorization header when token is present and omits when absent', () => {
    const serviceWithToken = new GitHubService({ token: 'dummy-test-token' });
    const headersWithToken = (serviceWithToken as any).getHeaders();
    expect(headersWithToken.Authorization).toBe('Bearer dummy-test-token');

    const serviceWithoutToken = new GitHubService({ token: '' });
    const headersWithoutToken = (serviceWithoutToken as any).getHeaders();
    expect(headersWithoutToken.Authorization).toBeUndefined();
  });

  it('rejects private repository with GitHubPrivateRepositoryError', async () => {
    const mockResponse = new Response(
      JSON.stringify({
        id: 12345,
        name: 'secret-repo',
        private: true,
        owner: { login: 'internal-corp' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse);

    const service = new GitHubService();
    await expect(service.getRepositoryMetadata('internal-corp', 'secret-repo')).rejects.toThrow(
      GitHubPrivateRepositoryError
    );
  });

  it('throws GitHubTimeoutError when request times out', async () => {
    // Mock fetch that hangs or takes longer than timeoutMs
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, opts: any) => {
      return new Promise<Response>((_, reject) => {
        if (opts?.signal) {
          opts.signal.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }
      });
    });

    const service = new GitHubService();
    await expect(
      service.getRepositoryMetadata('owner', 'slow-repo', { timeoutMs: 50 })
    ).rejects.toThrow(GitHubTimeoutError);
  });

  describe('getHeadCommit', () => {
    it('returns commitSha and treeSha on successful response', async () => {
      const mockResponse = new Response(
        JSON.stringify({
          sha: 'commit-sha-12345',
          commit: {
            tree: {
              sha: 'tree-sha-67890',
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse);

      const service = new GitHubService();
      const result = await service.getHeadCommit('tiangolo', 'fastapi');

      expect(result.commitSha).toBe('commit-sha-12345');
      expect(result.treeSha).toBe('tree-sha-67890');
    });

    it('throws GitHubNotFoundError on 404', async () => {
      const mockResponse = new Response(JSON.stringify({ message: 'Not Found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse);

      const service = new GitHubService();
      await expect(service.getHeadCommit('invalid', 'repo')).rejects.toThrow(GitHubNotFoundError);
    });
  });

  describe('getFileContent (Code Peek & Guardrails)', () => {
    it('preserves "/" separators while URI-encoding path segments and ref', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            name: 'server.ts',
            path: 'apps/api/src/server.ts',
            type: 'file',
            size: 26,
            encoding: 'base64',
            content: Buffer.from('export const ok = true;\n').toString('base64'),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

      const service = new GitHubService();
      const result = await service.getFileContent(
        'AJ-Kaarthick',
        'ArchLens',
        'apps/api/src/server.ts',
        '237629f'
      );

      expect(result.content).toContain('export const ok = true;');
      const requestedUrl = String(fetchSpy.mock.calls[0][0]);
      expect(requestedUrl).toContain(
        '/repos/AJ-Kaarthick/ArchLens/contents/apps/api/src/server.ts?ref=237629f'
      );
      expect(requestedUrl).not.toContain('apps%2Fapi');
    });

    it('throws GitHubDirectoryError when GitHub returns an array or non-file type', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify([{ name: 'index.ts', type: 'file' }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

      const service = new GitHubService();
      await expect(service.getFileContent('owner', 'repo', 'apps/api/src')).rejects.toThrow(
        GitHubDirectoryError
      );
    });

    it('throws GitHubBinaryFileError on binary base64 payloads containing null bytes', async () => {
      const binaryBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0d, 0x0a]);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            name: 'logo.png',
            path: 'assets/logo.png',
            type: 'file',
            size: binaryBuf.length,
            encoding: 'base64',
            content: binaryBuf.toString('base64'),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

      const service = new GitHubService();
      await expect(service.getFileContent('owner', 'repo', 'assets/logo.png')).rejects.toThrow(
        GitHubBinaryFileError
      );
    });

    it('enforces 256 KB streaming cap on download_url fallback without buffering unbounded payloads', async () => {
      const chunk = Buffer.alloc(100 * 1024, 'a');
      let chunksSent = 0;
      const oversizedStream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (chunksSent < 4) {
            controller.enqueue(new Uint8Array(chunk));
            chunksSent++;
          } else {
            controller.close();
          }
        },
      });

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              name: 'huge.txt',
              path: 'huge.txt',
              type: 'file',
              size: 1000, // Understated metadata size; stream exceeds 256 KB
              download_url: 'https://raw.githubusercontent.com/owner/repo/main/huge.txt',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(new Response(oversizedStream, { status: 200 }));

      const service = new GitHubService();
      const result = await service.getFileContent('owner', 'repo', 'huge.txt');

      expect(result.isTruncated).toBe(true);
      expect(result.size).toBeGreaterThan(MAX_FILE_SIZE_BYTES);
      expect(result.content).toContain('exceeds display limit');
    });

    it('rejects private repositories without a caller token even when server token is configured, and allows with caller token', async () => {
      const privatePayload = {
        id: 777,
        name: 'secret-repo',
        owner: { login: 'acme' },
        html_url: 'https://github.com/acme/secret-repo',
        default_branch: 'main',
        description: 'Private codebase',
        stargazers_count: 1,
        forks_count: 0,
        language: 'TypeScript',
        private: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-02T00:00:00Z',
      };

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify(privatePayload), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(privatePayload), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        );

      // Even with a server-level token, unauthenticated caller access must reject private repos
      const service = new GitHubService({ token: 'server-env-token' });
      await expect(service.getRepositoryMetadata('acme', 'secret-repo')).rejects.toThrow(
        'private'
      );

      // With explicit caller token override, private repo metadata is returned with isPrivate: true
      const meta = await service.getRepositoryMetadata('acme', 'secret-repo', {
        token: 'caller-session-pat',
      });
      expect(meta.isPrivate).toBe(true);
      const secondInit = fetchSpy.mock.calls[1][1];
      expect((secondInit?.headers as Record<string, string>).Authorization).toBe(
        'Bearer caller-session-pat'
      );
    });

    it('attaches caller token on download_url fallback only for allowed GitHub hosts', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              name: 'ok.txt',
              path: 'ok.txt',
              type: 'file',
              size: 10,
              download_url: 'https://raw.githubusercontent.com/acme/repo/main/ok.txt',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(new Response('hello raw', { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              name: 'ext.txt',
              path: 'ext.txt',
              type: 'file',
              size: 10,
              download_url: 'https://evil.example.com/ext.txt',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(new Response('external content', { status: 200 }));

      const service = new GitHubService();
      await service.getFileContent('acme', 'repo', 'ok.txt', 'main', { token: 'pat-123' });
      const rawHeaders = fetchSpy.mock.calls[1][1]?.headers as Record<string, string>;
      expect(rawHeaders.Authorization).toBe('Bearer pat-123');

      await service.getFileContent('acme', 'repo', 'ext.txt', 'main', { token: 'pat-123' });
      const extHeaders = fetchSpy.mock.calls[3][1]?.headers as Record<string, string>;
      expect(extHeaders.Authorization).toBeUndefined();
    });
  });
});

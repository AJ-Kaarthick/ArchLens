import '../config/env.js';
import type { RepositoryMetadata, LandmarkContent } from '@archlens/shared';
import { validateLandmarkPath } from './landmark-content.js';

export class GitHubRateLimitError extends Error {
  readonly isRateLimit = true;
  readonly resetAt: Date | null;
  readonly suggestedAction: string;

  constructor(message: string, resetAt: Date | null = null) {
    super(message);
    this.name = 'GitHubRateLimitError';
    this.resetAt = resetAt;
    const timeStr = resetAt ? ` at ${resetAt.toLocaleTimeString()}` : '';
    this.suggestedAction = process.env.GITHUB_TOKEN
      ? `Rate limit reached. Please retry${timeStr}.`
      : `GitHub API rate limit exceeded for unauthenticated requests. Set the GITHUB_TOKEN environment variable on the server to increase your limit, or retry${timeStr}.`;
  }
}

export class GitHubNotFoundError extends Error {
  readonly notFound = true;
  constructor(owner: string, repo: string) {
    super(`GitHub repository '${owner}/${repo}' was not found or is private.`);
    this.name = 'GitHubNotFoundError';
  }
}

export class GitHubPrivateRepositoryError extends Error {
  readonly isPrivate = true;
  constructor(owner: string, repo: string) {
    super(
      `GitHub repository '${owner}/${repo}' is private. ArchLens currently supports public repositories only.`
    );
    this.name = 'GitHubPrivateRepositoryError';
  }
}

export class GitHubTimeoutError extends Error {
  readonly isTimeout = true;
  constructor(endpoint: string, timeoutMs: number) {
    super(`GitHub request to '${endpoint}' timed out after ${timeoutMs}ms.`);
    this.name = 'GitHubTimeoutError';
  }
}

export class GitHubTreeTooLargeError extends Error {
  readonly tooLarge = true;
  constructor(count: number, max: number) {
    super(
      `Repository tree has ${count} items, exceeding the maximum bounded limit of ${max} items. Full repository cloning is disabled.`
    );
    this.name = 'GitHubTreeTooLargeError';
  }
}

export class GitHubApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

export class GitHubDirectoryError extends Error {
  readonly isDirectory = true;
  constructor(owner: string, repo: string, path: string) {
    super(
      `Path '${path}' in '${owner}/${repo}' is a directory or non-file object and cannot be previewed.`
    );
    this.name = 'GitHubDirectoryError';
  }
}

export class GitHubBinaryFileError extends Error {
  readonly isBinary = true;
  constructor(owner: string, repo: string, path: string) {
    super(`Binary file '${path}' in '${owner}/${repo}' cannot be previewed in text mode.`);
    this.name = 'GitHubBinaryFileError';
  }
}

function isBinaryBuffer(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 8192);
  if (sampleLen === 0) return false;

  let controlCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    const byte = buf[i];
    if (byte === 0x00) {
      return true;
    }
    if (
      (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d && byte !== 0x0c && byte !== 0x08) ||
      byte === 0x7f
    ) {
      controlCount++;
    }
  }

  return controlCount / sampleLen > 0.1;
}

export interface RawGitTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree';
  sha: string;
  size?: number;
  url?: string;
}

export interface RawGitTreeResponse {
  sha: string;
  url: string;
  tree: RawGitTreeItem[];
  truncated: boolean;
}

export interface HeadCommitInfo {
  commitSha: string;
  treeSha?: string;
}

export const MAX_TREE_ITEMS = 10000;
export const MAX_FILE_SIZE_BYTES = 256 * 1024; // 256 KB

export class GitHubService {
  private readonly baseUrl: string;
  private readonly token: string | undefined;

  constructor(options: { baseUrl?: string; token?: string } = {}) {
    this.baseUrl = options.baseUrl || 'https://api.github.com';
    this.token = options.token !== undefined ? options.token : process.env.GITHUB_TOKEN;
  }

  private getHeaders(tokenOverride?: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github.v3+json',
      'User-Agent': 'ArchLens-Engine/1.0',
    };
    const effectiveToken = tokenOverride !== undefined ? tokenOverride : this.token;
    if (effectiveToken && effectiveToken.trim().length > 0) {
      headers.Authorization = `Bearer ${effectiveToken.trim()}`;
    }
    return headers;
  }

  private handleRateLimit(res: Response, bodyText: string): void {
    const resetHeader = res.headers.get('x-ratelimit-reset');
    let resetDate: Date | null = null;
    if (resetHeader) {
      const resetEpoch = parseInt(resetHeader, 10);
      if (!isNaN(resetEpoch)) {
        resetDate = new Date(resetEpoch * 1000);
      }
    }

    let parsedMsg = 'GitHub API rate limit exceeded.';
    try {
      const json = JSON.parse(bodyText);
      if (json.message) {
        parsedMsg = json.message;
      }
    } catch {
      // ignore json parse error
    }

    throw new GitHubRateLimitError(parsedMsg, resetDate);
  }

  private async fetchGitHub(
    endpoint: string,
    options: { timeoutMs?: number; signal?: AbortSignal; token?: string } = {}
  ): Promise<Response> {
    const url = endpoint.startsWith('http') ? endpoint : `${this.baseUrl}${endpoint}`;
    const timeoutMs = options.timeoutMs ?? 10000;
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new GitHubTimeoutError(endpoint, timeoutMs));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    let combinedSignal: AbortSignal;
    if (options.signal) {
      if ('any' in AbortSignal && typeof (AbortSignal as any).any === 'function') {
        combinedSignal = (AbortSignal as any).any([options.signal, timeoutController.signal]);
      } else {
        const callerSignal = options.signal;
        callerSignal.addEventListener(
          'abort',
          () => timeoutController.abort(callerSignal.reason),
          { once: true }
        );
        combinedSignal = timeoutController.signal;
      }
    } else {
      combinedSignal = timeoutController.signal;
    }

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders(options.token),
        signal: combinedSignal,
      });

      if (res.status === 403 || res.status === 429) {
        const remaining = res.headers.get('x-ratelimit-remaining');
        const text = await res.text();
        if (remaining === '0' || text.toLowerCase().includes('rate limit')) {
          this.handleRateLimit(res, text);
        }
        throw new GitHubApiError(`GitHub API error (${res.status}): ${text}`, res.status);
      }

      return res;
    } catch (err: unknown) {
      if (timeoutController.signal.aborted && !options.signal?.aborted) {
        throw new GitHubTimeoutError(endpoint, timeoutMs);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async getRepositoryMetadata(
    owner: string,
    repo: string,
    options?: { timeoutMs?: number; signal?: AbortSignal; token?: string }
  ): Promise<RepositoryMetadata> {
    const res = await this.fetchGitHub(`/repos/${owner}/${repo}`, options);

    if (res.status === 404) {
      throw new GitHubNotFoundError(owner, repo);
    }

    if (!res.ok) {
      const text = await res.text();
      throw new GitHubApiError(
        `Failed to fetch repository metadata (${res.status}): ${text}`,
        res.status
      );
    }

    const data = (await res.json()) as any;
    const isPrivate = Boolean(data.private);
    const hasCallerToken = Boolean(options?.token && options.token.trim().length > 0);
    if (isPrivate && !hasCallerToken) {
      throw new GitHubPrivateRepositoryError(owner, repo);
    }
    return {
      id: String(data.id),
      owner: data.owner?.login || owner,
      name: data.name || repo,
      url: data.html_url || `https://github.com/${owner}/${repo}`,
      defaultBranch: data.default_branch || 'main',
      description: data.description || null,
      stars: data.stargazers_count ?? 0,
      forks: data.forks_count ?? 0,
      primaryLanguage: data.language || null,
      isPrivate,
      createdAt: data.created_at || new Date().toISOString(),
      updatedAt: data.updated_at || new Date().toISOString(),
    };
  }

  async getHeadCommit(
    owner: string,
    repo: string,
    ref = 'HEAD',
    options?: { timeoutMs?: number; signal?: AbortSignal; token?: string }
  ): Promise<HeadCommitInfo> {
    const res = await this.fetchGitHub(`/repos/${owner}/${repo}/commits/${ref}`, options);

    if (res.status === 404) {
      throw new GitHubNotFoundError(owner, repo);
    }

    if (!res.ok) {
      const text = await res.text();
      throw new GitHubApiError(
        `Failed to fetch commit info (${res.status}): ${text}`,
        res.status
      );
    }

    const data = (await res.json()) as any;
    if (!data?.sha) {
      throw new GitHubApiError(`Malformed commit response: missing commit SHA`, res.status);
    }

    return {
      commitSha: data.sha,
      treeSha: data.commit?.tree?.sha || undefined,
    };
  }

  async getGitTree(
    owner: string,
    repo: string,
    branchOrSha: string,
    options?: { timeoutMs?: number; signal?: AbortSignal; token?: string }
  ): Promise<{ sha: string; tree: RawGitTreeItem[]; truncated: boolean }> {
    const res = await this.fetchGitHub(
      `/repos/${owner}/${repo}/git/trees/${branchOrSha}?recursive=1`,
      options
    );

    if (res.status === 404) {
      throw new GitHubNotFoundError(owner, repo);
    }

    if (!res.ok) {
      const text = await res.text();
      throw new GitHubApiError(`Failed to fetch git tree (${res.status}): ${text}`, res.status);
    }

    const data = (await res.json()) as RawGitTreeResponse;

    if (data.truncated || (data.tree && data.tree.length > MAX_TREE_ITEMS)) {
      throw new GitHubTreeTooLargeError(data.tree?.length ?? MAX_TREE_ITEMS + 1, MAX_TREE_ITEMS);
    }

    return {
      sha: data.sha,
      tree: data.tree || [],
      truncated: Boolean(data.truncated),
    };
  }

  async getFileContent(
    owner: string,
    repo: string,
    path: string,
    ref?: string,
    options?: { timeoutMs?: number; signal?: AbortSignal; token?: string }
  ): Promise<LandmarkContent> {
    const normalizedPath = validateLandmarkPath(path);
    const encodedPath = normalizedPath.split('/').map(encodeURIComponent).join('/');
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    const res = await this.fetchGitHub(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}${query}`,
      options
    );

    if (res.status === 404) {
      throw new GitHubNotFoundError(owner, `${repo}/${normalizedPath}`);
    }

    if (!res.ok) {
      const text = await res.text();
      throw new GitHubApiError(`Failed to fetch file content (${res.status}): ${text}`, res.status);
    }

    const data = (await res.json()) as any;
    if (Array.isArray(data) || (data && typeof data.type === 'string' && data.type !== 'file')) {
      throw new GitHubDirectoryError(owner, repo, normalizedPath);
    }

    const size = typeof data.size === 'number' ? data.size : 0;
    const name = data.name || normalizedPath.split('/').pop() || 'file';

    const buildTruncatedPayload = (reportedSize: number): LandmarkContent => ({
      path: normalizedPath,
      name,
      size: reportedSize,
      content: `[File size (${(reportedSize / 1024).toFixed(1)} KB) exceeds display limit of ${MAX_FILE_SIZE_BYTES / 1024} KB]`,
      encoding: 'utf-8',
      isTruncated: true,
    });

    if (size > MAX_FILE_SIZE_BYTES) {
      return buildTruncatedPayload(size);
    }

    let content = '';
    if (data.encoding === 'base64' && typeof data.content === 'string') {
      const buf = Buffer.from(data.content, 'base64');
      if (buf.byteLength > MAX_FILE_SIZE_BYTES) {
        return buildTruncatedPayload(buf.byteLength);
      }
      if (isBinaryBuffer(buf)) {
        throw new GitHubBinaryFileError(owner, repo, normalizedPath);
      }
      content = buf.toString('utf-8');
    } else if (typeof data.content === 'string') {
      const buf = Buffer.from(data.content, 'utf-8');
      if (buf.byteLength > MAX_FILE_SIZE_BYTES) {
        return buildTruncatedPayload(buf.byteLength);
      }
      if (isBinaryBuffer(buf)) {
        throw new GitHubBinaryFileError(owner, repo, normalizedPath);
      }
      content = data.content;
    } else if (typeof data.download_url === 'string' && data.download_url.length > 0) {
      const downloadUrl = new URL(data.download_url);
      if (downloadUrl.protocol !== 'https:' && downloadUrl.protocol !== 'http:') {
        throw new GitHubApiError('Unsupported download URL protocol.', 400);
      }

      const fallbackController = new AbortController();
      const timer = setTimeout(() => fallbackController.abort(), 10000);
      if (typeof timer.unref === 'function') timer.unref();
      try {
        const rawHeaders: Record<string, string> = {};
        const effectiveToken = options?.token !== undefined ? options.token : this.token;
        const allowedHosts = new Set(['raw.githubusercontent.com', 'api.github.com']);
        if (
          effectiveToken &&
          effectiveToken.trim().length > 0 &&
          allowedHosts.has(downloadUrl.hostname.toLowerCase())
        ) {
          rawHeaders.Authorization = `Bearer ${effectiveToken.trim()}`;
        }
        const rawRes = await fetch(downloadUrl.toString(), {
          signal: fallbackController.signal,
          headers: rawHeaders,
        });
        if (!rawRes.ok) {
          throw new GitHubApiError(`Failed to download raw file content (${rawRes.status}).`, rawRes.status);
        }

        const contentLengthHeader = rawRes.headers.get('content-length');
        if (contentLengthHeader) {
          const parsedLen = Number.parseInt(contentLengthHeader, 10);
          if (Number.isFinite(parsedLen) && parsedLen > MAX_FILE_SIZE_BYTES) {
            await rawRes.body?.cancel().catch(() => {});
            fallbackController.abort();
            return buildTruncatedPayload(parsedLen);
          }
        }

        if (rawRes.body) {
          const reader = rawRes.body.getReader();
          const chunks: Buffer[] = [];
          let totalBytes = 0;

          for (let next = await reader.read(); !next.done; next = await reader.read()) {
            const value = next.value;
            if (value) {
              totalBytes += value.byteLength;
              if (totalBytes > MAX_FILE_SIZE_BYTES) {
                await reader.cancel().catch(() => {});
                fallbackController.abort();
                return buildTruncatedPayload(totalBytes);
              }
              chunks.push(Buffer.from(value));
            }
          }

          const buf = Buffer.concat(chunks);
          if (isBinaryBuffer(buf)) {
            throw new GitHubBinaryFileError(owner, repo, normalizedPath);
          }
          content = buf.toString('utf-8');
        } else {
          const arrayBuf = await rawRes.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          if (buf.byteLength > MAX_FILE_SIZE_BYTES) {
            return buildTruncatedPayload(buf.byteLength);
          }
          if (isBinaryBuffer(buf)) {
            throw new GitHubBinaryFileError(owner, repo, normalizedPath);
          }
          content = buf.toString('utf-8');
        }
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      path: normalizedPath,
      name,
      size,
      content,
      encoding: 'utf-8',
      isTruncated: false,
      isBinary: false,
    };
  }
}

export const githubService = new GitHubService();

import type {
  AnalysisResult,
  ApiError,
  FileCategory,
  LandmarkContent,
  RecentRepository,
  SearchMode,
  SearchResponse,
  ServerCapabilities,
} from '@archlens/shared';

export interface ArchLensClientOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export interface AnalyzeRepositoryRequest {
  url?: string;
  owner?: string;
  repo?: string;
}

export interface LandmarkContentQuery {
  path: string;
  ref?: string;
  mode?: 'excerpt' | 'full';
  startLine?: number;
  maxLines?: number;
}

export interface SearchRepositoryRequest {
  query: string;
  limit?: number;
  pathPrefix?: string;
  category?: FileCategory;
  mode?: SearchMode;
}

export class ArchLensClientError extends Error {
  public readonly status?: number;
  public readonly code: string;
  public readonly isRateLimit: boolean;
  public readonly suggestedAction: string | null;

  constructor(
    message: string,
    options?: {
      status?: number;
      code?: string;
      isRateLimit?: boolean;
      suggestedAction?: string | null;
    }
  ) {
    super(message);
    this.name = 'ArchLensClientError';
    this.status = options?.status;
    this.code = options?.code ?? 'ApiRequestError';
    this.isRateLimit = options?.isRateLimit ?? false;
    this.suggestedAction = options?.suggestedAction ?? null;
  }
}

export class ArchLensApiClient {
  public readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: ArchLensClientOptions = {}) {
    const rawUrl = options.baseUrl ?? process.env.ARCHLENS_API_URL ?? 'http://localhost:3000';
    this.baseUrl = rawUrl.trim().replace(/\/+$/, '') || 'http://localhost:3000';
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
  }

  private async requestJson<T>(
    path: string,
    init?: { method?: string; body?: string; headers?: Record<string, string> }
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let response: Response;

    try {
      response = await this.fetchFn(url, {
        ...init,
        headers: {
          Accept: 'application/json',
          ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init?.headers ?? {}),
        },
      });
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new ArchLensClientError(
        `Unable to reach ArchLens API at ${this.baseUrl} (${detail}). Start the ArchLens API server or set ARCHLENS_API_URL.`,
        {
          code: 'ApiUnreachable',
          suggestedAction: `Ensure the ArchLens API server is listening at ${this.baseUrl}.`,
        }
      );
    }

    const rawText = await response.text();
    let parsed: unknown;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = undefined;
      }
    }

    if (!response.ok) {
      if (parsed && typeof parsed === 'object' && 'message' in parsed) {
        const apiErr = parsed as Partial<ApiError>;
        throw new ArchLensClientError(apiErr.message || `HTTP ${response.status}`, {
          status: response.status,
          code: apiErr.error || `HTTP_${response.status}`,
          isRateLimit: Boolean(apiErr.isRateLimit),
          suggestedAction: apiErr.suggestedAction ?? null,
        });
      }

      throw new ArchLensClientError(
        `ArchLens API returned HTTP ${response.status} for ${path}`,
        {
          status: response.status,
          code: `HTTP_${response.status}`,
        }
      );
    }

    return parsed as T;
  }

  async analyzeRepository(input: AnalyzeRepositoryRequest): Promise<AnalysisResult> {
    return this.requestJson<AnalysisResult>('/api/analyze', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async getLatestAnalysis(owner: string, repo: string): Promise<AnalysisResult> {
    return this.requestJson<AnalysisResult>(
      `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/latest`
    );
  }

  async getRecentRepositories(limit?: number): Promise<RecentRepository[]> {
    const qs = limit !== undefined ? `?limit=${encodeURIComponent(String(limit))}` : '';
    return this.requestJson<RecentRepository[]>(`/api/repositories/recent${qs}`);
  }

  async getLandmarkContent(
    owner: string,
    repo: string,
    query: LandmarkContentQuery
  ): Promise<LandmarkContent> {
    const params = new URLSearchParams({ path: query.path });
    if (query.ref) params.set('ref', query.ref);
    if (query.mode) params.set('mode', query.mode);
    if (query.startLine !== undefined) params.set('startLine', String(query.startLine));
    if (query.maxLines !== undefined) params.set('maxLines', String(query.maxLines));

    return this.requestJson<LandmarkContent>(
      `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/landmark-content?${params.toString()}`
    );
  }

  async searchRepository(
    owner: string,
    repo: string,
    body: SearchRepositoryRequest
  ): Promise<SearchResponse> {
    return this.requestJson<SearchResponse>(
      `/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/search`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );
  }

  async getCapabilities(): Promise<ServerCapabilities> {
    return this.requestJson<ServerCapabilities>('/api/capabilities');
  }
}

import { describe, it, expect, vi } from 'vitest';
import { buildApp } from '../server.js';
import {
  RepositoryService,
  SnapshotNotFoundError,
} from '../services/repository.service.js';
import { LandmarkValidationError } from '../services/landmark-content.js';
import {
  GitHubRateLimitError,
  GitHubPrivateRepositoryError,
  GitHubTimeoutError,
  GitHubDirectoryError,
  GitHubBinaryFileError,
  GitHubNotFoundError,
} from '../services/github.service.js';
import type { AnalysisResult, LandmarkContent } from '@archlens/shared';

describe('Repository Fastify Routes', () => {
  const mockAnalysis: AnalysisResult = {
    repository: {
      id: '42',
      owner: 'mock-owner',
      name: 'mock-repo',
      url: 'https://github.com/mock-owner/mock-repo',
      defaultBranch: 'main',
      description: 'Mock repo description',
      stars: 120,
      forks: 15,
      primaryLanguage: 'TypeScript',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-02T00:00:00Z',
    },
    commitSha: 'sha-abc',
    techStack: [
      {
        category: 'framework',
        name: 'React',
        version: '18.2.0',
        confidence: 'high',
        evidence: 'package.json',
      },
    ],
    architecture: {
      isMonorepo: false,
      monorepoTool: null,
      workspaces: [],
      detectedPatterns: ['Client-Server'],
      primaryEntrypoints: ['src/index.ts'],
      keyLandmarks: [],
    },
    metrics: {
      totalFiles: 5,
      totalBytes: 2500,
      languages: {
        TypeScript: { bytes: 2000, percentage: 80, fileCount: 4 },
      },
      categories: {
        source: { bytes: 2000, percentage: 80, fileCount: 4 },
      },
      largestFiles: [{ path: 'src/index.ts', size: 1000 }],
    },
    tree: [
      {
        path: 'src/index.ts',
        name: 'index.ts',
        type: 'file',
        size: 1000,
        extension: '.ts',
        category: 'source',
        isLandmark: false,
      },
    ],
    analyzedAt: '2024-01-02T12:00:00Z',
  };

  const mockLandmark: LandmarkContent = {
    path: 'README.md',
    name: 'README.md',
    size: 45,
    content: '# ArchLens\n\nFast deterministic code analysis',
    encoding: 'utf-8',
    isTruncated: false,
  };

  it('POST /api/analyze returns 200 and AnalysisResult on valid repository', async () => {
    const mockService = {
      analyze: vi.fn().mockResolvedValue(mockAnalysis),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn(),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      payload: { url: 'https://github.com/mock-owner/mock-repo' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.repository.name).toBe('mock-repo');
    expect(body.techStack[0].name).toBe('React');
  });

  it('POST /api/analyze returns 429 with ApiError schema when GitHub is rate-limited', async () => {
    const resetDate = new Date(Date.now() + 600000);
    const mockService = {
      analyze: vi
        .fn()
        .mockRejectedValue(new GitHubRateLimitError('Rate limit exceeded', resetDate)),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn(),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      payload: { url: 'mock-owner/mock-repo' },
    });

    expect(res.statusCode).toBe(429);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('RateLimitExceeded');
    expect(body.isRateLimit).toBe(true);
    expect(body.suggestedAction).toBeDefined();
  });

  it('POST /api/analyze returns 400 on invalid repository input', async () => {
    const app = buildApp({ logger: false });

    const res = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      payload: { url: 'not-a-valid-github-url' },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('ValidationError');
    expect(body.suggestedAction).toBeDefined();
  });

  it('GET /api/repository/latest-analysis returns 200 with latest analysis', async () => {
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn().mockResolvedValue(mockAnalysis),
      getLandmarkContent: vi.fn(),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'GET',
      url: '/api/repository/latest-analysis?owner=mock-owner&repo=mock-repo',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.repository.name).toBe('mock-repo');
  });

  it('GET /api/repositories/:owner/:repo/landmark-content returns 200 with LandmarkContent', async () => {
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn().mockResolvedValue(mockLandmark),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'GET',
      url: '/api/repositories/mock-owner/mock-repo/landmark-content?path=README.md',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.name).toBe('README.md');
    expect(body.content).toContain('# ArchLens');
  });

  it('GET /api/repositories/recent returns 200 with recent repositories list', async () => {
    const mockRecents = [
      {
        owner: 'fastify',
        name: 'fastify',
        language: 'TypeScript',
        analyzedAt: '2026-09-12T10:00:00Z',
        stars: 32000,
      },
      {
        owner: 'facebook',
        name: 'react',
        language: 'JavaScript',
        analyzedAt: '2026-09-12T09:00:00Z',
        stars: 220000,
      },
    ];

    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn(),
      getRecentRepositories: vi.fn().mockResolvedValue(mockRecents),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'GET',
      url: '/api/repositories/recent?limit=5',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toHaveLength(2);
    expect(body[0].owner).toBe('fastify');
    expect(body[0].stars).toBe(32000);
  });

  it('GET /api/repositories/recent returns 200 with empty array when no repositories analyzed', async () => {
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn(),
      getRecentRepositories: vi.fn().mockResolvedValue([]),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'GET',
      url: '/api/repositories/recent',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toEqual([]);
  });

  it('GET /api/repositories/:owner/:repo/latest returns 404 when unanalyzed', async () => {
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn().mockResolvedValue(null),
      getLandmarkContent: vi.fn(),
      getRecentRepositories: vi.fn(),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'GET',
      url: '/api/repositories/unknown-owner/unknown-repo/latest',
    });

    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('NotFound');
  });

  it('POST /api/analyze returns 403 PrivateRepositoryNotSupported for private repositories', async () => {
    const mockService = {
      analyze: vi
        .fn()
        .mockRejectedValue(new GitHubPrivateRepositoryError('corp', 'secret-repo')),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn(),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      payload: { url: 'corp/secret-repo' },
    });

    expect(res.statusCode).toBe(403);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('PrivateRepositoryNotSupported');
    expect(body.message).toContain('private');
    expect(body.suggestedAction).toContain('public');
  });

  it('POST /api/analyze returns 504 GatewayTimeout when GitHub fetch times out', async () => {
    const mockService = {
      analyze: vi
        .fn()
        .mockRejectedValue(new GitHubTimeoutError('/repos/owner/repo', 10000)),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn(),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      payload: { url: 'owner/repo' },
    });

    expect(res.statusCode).toBe(504);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('GatewayTimeout');
    expect(body.message).toContain('timed out');
  });

  it('GET /api/repositories/:owner/:repo/landmark-content returns 403 on private repository', async () => {
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi
        .fn()
        .mockRejectedValue(new GitHubPrivateRepositoryError('corp', 'private-repo')),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const res = await app.inject({
      method: 'GET',
      url: '/api/repositories/corp/private-repo/landmark-content?path=README.md',
    });

    expect(res.statusCode).toBe(403);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('PrivateRepositoryNotSupported');
  });

  it('GET /api/repositories/:owner/:repo/landmark-content forwards ref, mode, startLine, maxLines', async () => {
    const getLandmarkContentSpy = vi.fn().mockResolvedValue({
      ...mockLandmark,
      ref: '237629f',
      startLine: 5,
      endLine: 50,
      totalLines: 120,
      excerptTruncated: true,
    });
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: getLandmarkContentSpy,
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });
    const res = await app.inject({
      method: 'GET',
      url: '/api/repositories/mock-owner/mock-repo/landmark-content?path=src/a..b.ts&ref=237629f&mode=excerpt&startLine=5&maxLines=100',
    });

    expect(res.statusCode).toBe(200);
    expect(getLandmarkContentSpy).toHaveBeenCalledWith(
      'mock-owner',
      'mock-repo',
      'src/a..b.ts',
      '237629f',
      { mode: 'excerpt', startLine: 5, maxLines: 100 }
    );
  });

  it('GET /api/repositories/:owner/:repo/landmark-content rejects invalid owner/repo, path traversal, and invalid query params with 400', async () => {
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn(),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const invalidUrls = [
      '/api/repositories/mock-owner/mock-repo/landmark-content',
      '/api/repositories/mock-owner/mock-repo/landmark-content?path=../secret',
      '/api/repositories/mock-owner/mock-repo/landmark-content?path=%2e%2e/secret',
      '/api/repositories/mock-owner/mock-repo/landmark-content?path=/etc/passwd',
      '/api/repositories/mock-owner/mock-repo/landmark-content?path=a%5Cb',
      '/api/repositories/mock-owner/mock-repo/landmark-content?path=file%00.ts',
      '/api/repositories/bad..owner/mock-repo/landmark-content?path=README.md',
      '/api/repositories/mock-owner/bad!repo/landmark-content?path=README.md',
      '/api/repositories/mock-owner/mock-repo/landmark-content?path=README.md&mode=bogus',
      '/api/repositories/mock-owner/mock-repo/landmark-content?path=README.md&startLine=0',
      '/api/repositories/mock-owner/mock-repo/landmark-content?path=README.md&ref=main..other',
    ];

    for (const url of invalidUrls) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.body);
      expect(body.error).toBe('ValidationError');
    }
    expect(mockService.getLandmarkContent).not.toHaveBeenCalled();
  });

  it('GET /api/repositories/:owner/:repo/landmark-content maps directory (422), binary (415), and not-found (404) cleanly', async () => {
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi
        .fn()
        .mockRejectedValueOnce(new GitHubDirectoryError('owner', 'repo', 'src'))
        .mockRejectedValueOnce(new GitHubBinaryFileError('owner', 'repo', 'logo.png'))
        .mockRejectedValueOnce(new GitHubNotFoundError('owner', 'repo/missing.ts')),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const dirRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/owner/repo/landmark-content?path=src',
    });
    expect(dirRes.statusCode).toBe(422);
    expect(JSON.parse(dirRes.body).error).toBe('NotAFile');

    const binRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/owner/repo/landmark-content?path=logo.png',
    });
    expect(binRes.statusCode).toBe(415);
    expect(JSON.parse(binRes.body).error).toBe('BinaryFileNotSupported');

    const notFoundRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/owner/repo/landmark-content?path=missing.ts',
    });
    expect(notFoundRes.statusCode).toBe(404);
    expect(JSON.parse(notFoundRes.body).error).toBe('NotFound');
  });

  it('sets immutable Cache-Control header only for 40-char commit SHA refs on /landmark-content', async () => {
    const mockService = {
      analyze: vi.fn(),
      getLatestAnalysis: vi.fn(),
      getLandmarkContent: vi.fn().mockResolvedValue(mockLandmark),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });
    const commitSha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

    const shaRes = await app.inject({
      method: 'GET',
      url: `/api/repositories/owner/repo/landmark-content?path=package.json&ref=${commitSha}`,
    });
    expect(shaRes.statusCode).toBe(200);
    expect(shaRes.headers['cache-control']).toBe('public, max-age=3600, immutable');

    const branchRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/owner/repo/landmark-content?path=package.json&ref=main',
    });
    expect(branchRes.statusCode).toBe(200);
    expect(branchRes.headers['cache-control']).toBe('no-cache');

    const shortShaRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/owner/repo/landmark-content?path=package.json&ref=a1b2c3d',
    });
    expect(shortShaRes.statusCode).toBe(200);
    expect(shortShaRes.headers['cache-control']).toBe('no-cache');

    const unpinnedRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/owner/repo/landmark-content?path=package.json',
    });
    expect(unpinnedRes.statusCode).toBe(200);
    expect(unpinnedRes.headers['cache-control']).toBe('no-cache');
  });

  it('passes validated ref to analyze() on POST /api/analyze and rejects invalid ref', async () => {
    const mockService = {
      analyze: vi.fn().mockResolvedValue(mockAnalysis),
      getLatestAnalysis: vi.fn(),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const okRes = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      payload: { url: 'https://github.com/mock-owner/mock-repo', ref: 'v1.2.0' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(mockService.analyze).toHaveBeenCalledWith('mock-owner', 'mock-repo', {
      ref: 'v1.2.0',
    });

    const badRefRes = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      payload: { url: 'https://github.com/mock-owner/mock-repo', ref: 'bad..ref' },
    });
    expect(badRefRes.statusCode).toBe(400);
    expect(JSON.parse(badRefRes.body).error).toBe('ValidationError');
  });

  it('lists stored snapshots on GET /api/repositories/:owner/:repo/snapshots and handles 400/404', async () => {
    const mockService = {
      listSnapshots: vi
        .fn()
        .mockResolvedValueOnce([
          {
            id: 10,
            commitSha: '1111111111111111111111111111111111111111',
            analyzedAt: '2026-10-01T00:00:00.000Z',
            totalFiles: 50,
            totalBytes: 12000,
            primaryLanguage: 'TypeScript',
            techStackCount: 3,
            hasImportGraph: true,
          },
        ])
        .mockRejectedValueOnce(new SnapshotNotFoundError('Repo not analyzed')),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const okRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/mock-owner/mock-repo/snapshots?limit=10',
    });
    expect(okRes.statusCode).toBe(200);
    expect(JSON.parse(okRes.body).snapshots).toHaveLength(1);
    expect(mockService.listSnapshots).toHaveBeenCalledWith('mock-owner', 'mock-repo', 10);

    const badLimitRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/mock-owner/mock-repo/snapshots?limit=99',
    });
    expect(badLimitRes.statusCode).toBe(400);
    expect(JSON.parse(badLimitRes.body).error).toBe('ValidationError');

    const notFoundRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/unknown/repo/snapshots',
    });
    expect(notFoundRes.statusCode).toBe(404);
    expect(JSON.parse(notFoundRes.body).error).toBe('NotFound');
  });

  it('computes commit-to-commit diff on GET /api/repositories/:owner/:repo/diff and handles 400/404', async () => {
    const mockDiff = {
      repository: { owner: 'mock-owner', name: 'mock-repo' },
      base: { commitSha: 'aaaaaaa111111111111111111111111111111111', analyzedAt: '2026-10-01T00:00:00.000Z' },
      head: { commitSha: 'bbbbbbb222222222222222222222222222222222', analyzedAt: '2026-10-02T00:00:00.000Z' },
      isSameCommit: false,
      techStack: { added: [], removed: [], versionChanged: [] },
      architecture: {
        workspacesAdded: [],
        workspacesRemoved: [],
        patternsAdded: [],
        patternsRemoved: [],
        entrypointsAdded: [],
        entrypointsRemoved: [],
        landmarksAdded: [],
        landmarksRemoved: [],
        importGraph: {
          available: false,
          edgeCountDelta: 0,
          addedEdges: [],
          removedEdges: [],
          hotspotDeltas: [],
        },
      },
      metrics: { totalFilesDelta: 3, totalBytesDelta: 500, languageDeltas: [] },
      files: {
        addedCount: 3,
        removedCount: 0,
        addedSample: ['src/new.ts'],
        removedSample: [],
        truncated: false,
      },
    };

    const mockService = {
      diffSnapshots: vi
        .fn()
        .mockResolvedValueOnce(mockDiff)
        .mockRejectedValueOnce(new LandmarkValidationError('Ambiguous prefix'))
        .mockRejectedValueOnce(new SnapshotNotFoundError('Missing snapshot')),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const okRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/mock-owner/mock-repo/diff?base=aaaaaaa&head=bbbbbbb',
    });
    expect(okRes.statusCode).toBe(200);
    expect(JSON.parse(okRes.body).metrics.totalFilesDelta).toBe(3);

    const missingParamRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/mock-owner/mock-repo/diff?base=aaaaaaa',
    });
    expect(missingParamRes.statusCode).toBe(400);
    expect(JSON.parse(missingParamRes.body).error).toBe('ValidationError');

    const ambiguousRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/mock-owner/mock-repo/diff?base=aaaaaaa&head=bbbbbbb',
    });
    expect(ambiguousRes.statusCode).toBe(400);
    expect(JSON.parse(ambiguousRes.body).error).toBe('ValidationError');

    const notFoundRes = await app.inject({
      method: 'GET',
      url: '/api/repositories/mock-owner/mock-repo/diff?base=aaaaaaa&head=ccccccc',
    });
    expect(notFoundRes.statusCode).toBe(404);
    expect(JSON.parse(notFoundRes.body).error).toBe('NotFound');
  });

  it('forwards X-GitHub-Token header, rejects malformed tokens, sets private no-store cache headers, and enforces 403 on unauthenticated private reads', async () => {
    const commitSha = 'f'.repeat(40);
    const mockService = {
      analyze: vi.fn().mockResolvedValue(mockAnalysis),
      getLatestAnalysis: vi
        .fn()
        .mockResolvedValueOnce(mockAnalysis)
        .mockRejectedValueOnce(new GitHubPrivateRepositoryError('acme', 'secret')),
      getLandmarkContent: vi.fn().mockResolvedValue(mockLandmark),
      isRepositoryPrivate: vi.fn().mockResolvedValue(true),
      listSnapshots: vi.fn().mockRejectedValue(new GitHubPrivateRepositoryError('acme', 'secret')),
      diffSnapshots: vi.fn().mockRejectedValue(new GitHubPrivateRepositoryError('acme', 'secret')),
    } as unknown as RepositoryService;

    const app = buildApp({ logger: false, repositoryService: mockService });

    const analyzeRes = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      headers: { 'x-github-token': '  github_pat_validtoken12345  ' },
      payload: { url: 'https://github.com/acme/secret', ref: 'v2.0.0' },
    });
    expect(analyzeRes.statusCode).toBe(200);
    expect(mockService.analyze).toHaveBeenCalledWith('acme', 'secret', {
      ref: 'v2.0.0',
      githubToken: 'github_pat_validtoken12345',
    });

    // Malformed control characters in header are ignored
    const malformedAnalyze = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      headers: { 'x-github-token': 'bad\ntoken' },
      payload: { url: 'https://github.com/acme/public' },
    });
    expect(malformedAnalyze.statusCode).toBe(200);
    expect(mockService.analyze).toHaveBeenLastCalledWith('acme', 'public');

    // Cache-Control: private, no-store when X-GitHub-Token is sent (even on 40-char commit SHA)
    const tokenPeekRes = await app.inject({
      method: 'GET',
      url: `/api/repositories/acme/secret/landmark-content?path=package.json&ref=${commitSha}`,
      headers: { 'x-github-token': 'github_pat_validtoken12345' },
    });
    expect(tokenPeekRes.statusCode).toBe(200);
    expect(tokenPeekRes.headers['cache-control']).toBe('private, no-store');

    // Cache-Control: private, no-store when repository is private in DB
    const privateDbPeekRes = await app.inject({
      method: 'GET',
      url: `/api/repositories/acme/secret/landmark-content?path=package.json&ref=${commitSha}`,
    });
    expect(privateDbPeekRes.statusCode).toBe(200);
    expect(privateDbPeekRes.headers['cache-control']).toBe('private, no-store');

    // Authenticated latest succeeds, unauthenticated private latest/snapshots/diff fail with 403
    const okLatest = await app.inject({
      method: 'GET',
      url: '/api/repositories/acme/secret/latest',
      headers: { 'x-github-token': 'github_pat_validtoken12345' },
    });
    expect(okLatest.statusCode).toBe(200);

    const unauthLatest = await app.inject({
      method: 'GET',
      url: '/api/repositories/acme/secret/latest',
    });
    expect(unauthLatest.statusCode).toBe(403);
    expect(JSON.parse(unauthLatest.body).error).toBe('PrivateRepositoryNotSupported');

    const unauthSnaps = await app.inject({
      method: 'GET',
      url: '/api/repositories/acme/secret/snapshots',
    });
    expect(unauthSnaps.statusCode).toBe(403);

    const unauthDiff = await app.inject({
      method: 'GET',
      url: '/api/repositories/acme/secret/diff?base=aaaaaaa&head=bbbbbbb',
    });
    expect(unauthDiff.statusCode).toBe(403);
  });
});

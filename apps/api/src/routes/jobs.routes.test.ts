import { describe, it, expect, vi } from 'vitest';
import { buildApp } from '../server.js';
import type { BackgroundJobStore } from '../services/jobs/background-job.service.js';
import type { RepositoryService } from '../services/repository.service.js';
import { GitHubPrivateRepositoryError } from '../services/github.service.js';
import type { BackgroundJob } from '@archlens/shared';

function createMockJobStore(jobs: BackgroundJob[] = []): BackgroundJobStore {
  return {
    enqueueJob: vi.fn(async () => null),
    markRunning: vi.fn(async () => null),
    markCompleted: vi.fn(async () => null),
    markFailed: vi.fn(async () => null),
    getLatestJobByKey: vi.fn(async () => null),
    recoverInterruptedJobs: vi.fn(async () => 0),
    listJobs: vi.fn(async (filters) => {
      return jobs
        .filter((job) => {
          if (filters?.owner && !job.repositoryFullName?.toLowerCase().startsWith(`${filters.owner.toLowerCase()}/`)) {
            return false;
          }
          if (filters?.repo && !job.repositoryFullName?.toLowerCase().endsWith(`/${filters.repo.toLowerCase()}`)) {
            return false;
          }
          if (filters?.jobType && job.jobType !== filters.jobType) return false;
          if (filters?.status && job.status !== filters.status) return false;
          return true;
        })
        .slice(0, filters?.limit ?? 20);
    }),
  };
}

describe('GET /api/jobs', () => {
  it('lists background jobs with optional filtering', async () => {
    const sampleJobs: BackgroundJob[] = [
      {
        id: 2,
        jobType: 'semantic_index',
        jobKey: 'semantic_index:octocat/Hello-World:abc1234',
        repositoryId: 1,
        repositoryFullName: 'octocat/Hello-World',
        commitSha: 'abc1234',
        status: 'completed',
        metadata: { indexedChunks: 42 },
        error: null,
        startedAt: '2026-10-01T00:00:00.000Z',
        completedAt: '2026-10-01T00:00:05.000Z',
        updatedAt: '2026-10-01T00:00:05.000Z',
      },
      {
        id: 1,
        jobType: 'ai_explanation',
        jobKey: 'ai_explanation:tiangolo/fastapi:def5678:architecture',
        repositoryId: 2,
        repositoryFullName: 'tiangolo/fastapi',
        commitSha: 'def5678',
        status: 'interrupted',
        metadata: { topic: 'architecture' },
        error: 'Interrupted by server restart.',
        startedAt: '2026-10-01T00:00:00.000Z',
        completedAt: '2026-10-01T00:01:00.000Z',
        updatedAt: '2026-10-01T00:01:00.000Z',
      },
    ];

    const jobStore = createMockJobStore(sampleJobs);
    const app = await buildApp({
      logger: false,
      jobStore,
    });

    const resAll = await app.inject({
      method: 'GET',
      url: '/api/jobs',
    });
    expect(resAll.statusCode).toBe(200);
    expect(resAll.json().jobs).toHaveLength(2);

    const resFiltered = await app.inject({
      method: 'GET',
      url: '/api/jobs?owner=octocat&jobType=semantic_index&status=completed&limit=5',
    });
    expect(resFiltered.statusCode).toBe(200);
    expect(resFiltered.json().jobs).toHaveLength(1);
    expect(resFiltered.json().jobs[0].jobKey).toBe('semantic_index:octocat/Hello-World:abc1234');
    expect(jobStore.listJobs).toHaveBeenCalledWith({
      owner: 'octocat',
      repo: undefined,
      jobType: 'semantic_index',
      status: 'completed',
      limit: 5,
      includePrivate: false,
    });

    await app.close();
  });

  it('excludes private jobs globally and requires verified X-GitHub-Token when querying scoped private repo jobs', async () => {
    const jobStore = createMockJobStore();
    const mockRepoService = {
      getLatestAnalysisWithRecord: vi
        .fn()
        .mockResolvedValueOnce({ analysis: {}, analysisId: 1, repositoryId: 1, isPrivate: true })
        .mockRejectedValueOnce(new GitHubPrivateRepositoryError('acme', 'secret')),
    } as unknown as RepositoryService;

    const app = await buildApp({
      logger: false,
      jobStore,
      repositoryService: mockRepoService,
    });

    // Global listing omits private repos even if token header is present
    const globalRes = await app.inject({
      method: 'GET',
      url: '/api/jobs',
      headers: { 'x-github-token': 'github_pat_valid123' },
    });
    expect(globalRes.statusCode).toBe(200);
    expect(jobStore.listJobs).toHaveBeenLastCalledWith(
      expect.objectContaining({ includePrivate: false })
    );

    // Scoped owner+repo WITH verified token sets includePrivate: true
    const scopedValid = await app.inject({
      method: 'GET',
      url: '/api/jobs?owner=acme&repo=secret',
      headers: { 'x-github-token': 'github_pat_valid123' },
    });
    expect(scopedValid.statusCode).toBe(200);
    expect(mockRepoService.getLatestAnalysisWithRecord).toHaveBeenCalledWith('acme', 'secret', {
      githubToken: 'github_pat_valid123',
    });
    expect(jobStore.listJobs).toHaveBeenLastCalledWith(
      expect.objectContaining({ owner: 'acme', repo: 'secret', includePrivate: true })
    );

    // Scoped owner+repo WITH invalid/revoked token returns 403
    const scopedInvalid = await app.inject({
      method: 'GET',
      url: '/api/jobs?owner=acme&repo=secret',
      headers: { 'x-github-token': 'github_pat_revoked' },
    });
    expect(scopedInvalid.statusCode).toBe(403);
    expect(scopedInvalid.json().error).toBe('PrivateRepositoryNotSupported');

    await app.close();
  });

  it('rejects invalid jobType, status, or out-of-range limit with 400 ValidationError', async () => {
    const jobStore = createMockJobStore();
    const app = await buildApp({
      logger: false,
      jobStore,
    });

    const resBadStatus = await app.inject({
      method: 'GET',
      url: '/api/jobs?status=bogus',
    });
    expect(resBadStatus.statusCode).toBe(400);
    expect(resBadStatus.json().error).toBe('ValidationError');

    const resBadLimit = await app.inject({
      method: 'GET',
      url: '/api/jobs?limit=999',
    });
    expect(resBadLimit.statusCode).toBe(400);
    expect(resBadLimit.json().error).toBe('ValidationError');

    await app.close();
  });
});

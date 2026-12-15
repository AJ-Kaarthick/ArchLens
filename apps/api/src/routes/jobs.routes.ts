import type { FastifyPluginAsync } from 'fastify';
import {
  BackgroundJobStatusSchema,
  BackgroundJobTypeSchema,
  type ApiError,
  type BackgroundJobStatus,
  type BackgroundJobType,
} from '@archlens/shared';
import {
  postgresBackgroundJobStore,
  type BackgroundJobStore,
} from '../services/jobs/background-job.service.js';
import { repositoryService, type RepositoryService } from '../services/repository.service.js';
import { GitHubPrivateRepositoryError } from '../services/github.service.js';
import { extractGitHubTokenHeader } from '../utils/github-token.js';
import { getRateLimitConfig, type RateLimitConfig } from '../config/rate-limit.js';

function parseJobsQuery(rawQuery: Record<string, unknown>): {
  ok: true;
  data: {
    owner?: string;
    repo?: string;
    jobType?: BackgroundJobType;
    status?: BackgroundJobStatus;
    limit: number;
  };
} | {
  ok: false;
  message: string;
} {
  const owner =
    typeof rawQuery.owner === 'string' && rawQuery.owner.trim().length > 0
      ? rawQuery.owner.trim().slice(0, 100)
      : undefined;
  const repo =
    typeof rawQuery.repo === 'string' && rawQuery.repo.trim().length > 0
      ? rawQuery.repo.trim().slice(0, 100)
      : undefined;

  let jobType: BackgroundJobType | undefined;
  if (rawQuery.jobType !== undefined && rawQuery.jobType !== '') {
    const parsedType = BackgroundJobTypeSchema.safeParse(rawQuery.jobType);
    if (!parsedType.success) {
      return { ok: false, message: "Invalid 'jobType' filter." };
    }
    jobType = parsedType.data;
  }

  let status: BackgroundJobStatus | undefined;
  if (rawQuery.status !== undefined && rawQuery.status !== '') {
    const parsedStatus = BackgroundJobStatusSchema.safeParse(rawQuery.status);
    if (!parsedStatus.success) {
      return { ok: false, message: "Invalid 'status' filter." };
    }
    status = parsedStatus.data;
  }

  let limit = 20;
  if (rawQuery.limit !== undefined && rawQuery.limit !== '') {
    const parsedLimit = Number(rawQuery.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      return { ok: false, message: "Query parameter 'limit' must be an integer between 1 and 50." };
    }
    limit = parsedLimit;
  }

  return { ok: true, data: { owner, repo, jobType, status, limit } };
}

export function createJobsRoutes(
  customJobStore?: BackgroundJobStore,
  customRateLimitConfig?: RateLimitConfig,
  customRepositoryService?: RepositoryService
): FastifyPluginAsync {
  const jobStore = customJobStore || postgresBackgroundJobStore;
  const rateLimits = customRateLimitConfig || getRateLimitConfig();
  const repoService = customRepositoryService || repositoryService;

  return async (fastify) => {
    fastify.get(
      '/api/jobs',
      {
        config: {
          rateLimit: {
            max: rateLimits.generalMax,
            timeWindow: rateLimits.timeWindowMs,
          },
        },
      },
      async (request, reply) => {
        const parsed = parseJobsQuery((request.query || {}) as Record<string, unknown>);
        if (!parsed.ok) {
          const errorResponse: ApiError = {
            error: 'ValidationError',
            message: parsed.message,
            isRateLimit: false,
            suggestedAction: 'Check owner, repo, jobType, status, and limit (1-50) query parameters.',
          };
          return reply.status(400).send(errorResponse);
        }

        const githubToken = extractGitHubTokenHeader(request.headers as Record<string, unknown>);

        try {
          let includePrivate = false;
          if (parsed.data.owner && parsed.data.repo && githubToken) {
            // Verify caller PAT has live read permission for private repository jobs
            await repoService.getLatestAnalysisWithRecord(parsed.data.owner, parsed.data.repo, {
              githubToken,
            });
            includePrivate = true;
          }

          const jobs = await jobStore.listJobs({
            owner: parsed.data.owner,
            repo: parsed.data.repo,
            jobType: parsed.data.jobType,
            status: parsed.data.status,
            limit: parsed.data.limit,
            includePrivate,
          });
          return reply.status(200).send({ jobs });
        } catch (err) {
          if (err instanceof GitHubPrivateRepositoryError) {
            return reply.status(403).send({
              error: 'PrivateRepositoryNotSupported',
              message: err.message,
              isRateLimit: false,
              suggestedAction:
                'Provide a valid GitHub Personal Access Token with read access to inspect jobs for this private repository.',
            } satisfies ApiError);
          }
          fastify.log.error(err);
          const errorResponse: ApiError = {
            error: 'ServerError',
            message: 'Failed to retrieve background jobs.',
            isRateLimit: false,
            suggestedAction: null,
          };
          return reply.status(500).send(errorResponse);
        }
      }
    );
  };
}

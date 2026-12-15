import type { FastifyPluginAsync } from 'fastify';
import { RepoInputSchema, parseGitHubRepo, type ApiError } from '@archlens/shared';
import {
  repositoryService,
  RepositoryService,
  SnapshotNotFoundError,
} from '../services/repository.service.js';
import {
  GitHubRateLimitError,
  GitHubNotFoundError,
  GitHubTreeTooLargeError,
  GitHubPrivateRepositoryError,
  GitHubTimeoutError,
  GitHubDirectoryError,
  GitHubBinaryFileError,
} from '../services/github.service.js';
import {
  LandmarkValidationError,
  parseExcerptParams,
  validateGitRef,
  validateLandmarkPath,
  validateOwnerRepo,
} from '../services/landmark-content.js';
import { getRateLimitConfig, type RateLimitConfig } from '../config/rate-limit.js';
import { extractGitHubTokenHeader } from '../utils/github-token.js';

export function createRepositoryRoutes(
  customService?: RepositoryService,
  customRateLimitConfig?: RateLimitConfig
): FastifyPluginAsync {
  const service = customService || repositoryService;
  const rateLimits = customRateLimitConfig || getRateLimitConfig();

  return async (fastify) => {
    // 1. POST /api/analyze
    fastify.post(
      '/api/analyze',
      {
        config: {
          rateLimit: {
            max: rateLimits.analyzeMax,
            timeWindow: rateLimits.timeWindowMs,
          },
        },
      },
      async (request, reply) => {
        let owner: string;
        let repo: string;
        let ref: string | undefined;

        try {
          const parsed = RepoInputSchema.parse(request.body);
          owner = parsed.owner;
          repo = parsed.repo;
          if (parsed.ref !== undefined && parsed.ref.trim().length > 0) {
            ref = validateGitRef(parsed.ref);
          }
        } catch (err: unknown) {
          if (err instanceof LandmarkValidationError) {
            return reply.status(400).send({
              error: 'ValidationError',
              message: err.message,
              isRateLimit: false,
              suggestedAction: err.suggestedAction,
            });
          }

          const message =
            err && typeof err === 'object' && 'issues' in err && Array.isArray((err as any).issues)
              ? (err as any).issues[0]?.message
              : "Invalid request payload. Expected 'url' or 'owner' and 'repo'.";

          const errorResponse: ApiError = {
            error: 'ValidationError',
            message,
            isRateLimit: false,
            suggestedAction:
              "Provide a valid repository format like 'owner/repo' or 'https://github.com/owner/repo'",
          };
          return reply.status(400).send(errorResponse);
        }

        const githubToken = extractGitHubTokenHeader(request.headers as Record<string, unknown>);
        const startTime = Date.now();
        try {
          const analyzeOptions =
            ref || githubToken
              ? {
                  ...(ref ? { ref } : {}),
                  ...(githubToken ? { githubToken } : {}),
                }
              : undefined;
          const result = analyzeOptions
            ? await service.analyze(owner, repo, analyzeOptions)
            : await service.analyze(owner, repo);
          request.log.info(
            {
              event: 'analysis_completed',
              owner,
              repo,
              durationMs: Date.now() - startTime,
              totalFiles: result.metrics?.totalFiles,
            },
            'Repository analysis completed'
          );
          return reply.status(200).send(result);
      } catch (err: unknown) {
        if (err instanceof GitHubRateLimitError) {
          const errorResponse: ApiError = {
            error: 'RateLimitExceeded',
            message: err.message,
            isRateLimit: true,
            suggestedAction: err.suggestedAction,
          };
          return reply.status(429).send(errorResponse);
        }

        if (err instanceof GitHubPrivateRepositoryError) {
          const errorResponse: ApiError = {
            error: 'PrivateRepositoryNotSupported',
            message: err.message,
            isRateLimit: false,
            suggestedAction:
              'Unlock private repository access with a session GitHub PAT (X-GitHub-Token) having read permission, or analyze a public repository.',
          };
          return reply.status(403).send(errorResponse);
        }

        if (err instanceof GitHubTimeoutError) {
          const errorResponse: ApiError = {
            error: 'GatewayTimeout',
            message: err.message,
            isRateLimit: false,
            suggestedAction: 'GitHub API request timed out. Please retry shortly.',
          };
          return reply.status(504).send(errorResponse);
        }

        if (err instanceof GitHubNotFoundError) {
          const errorResponse: ApiError = {
            error: 'NotFound',
            message: err.message,
            isRateLimit: false,
            suggestedAction:
              'Ensure the repository exists, is public, and the name is spelled correctly.',
          };
          return reply.status(404).send(errorResponse);
        }

        if (err instanceof GitHubTreeTooLargeError) {
          const errorResponse: ApiError = {
            error: 'TreeTooLarge',
            message: err.message,
            isRateLimit: false,
            suggestedAction: 'Repository exceeds bounded limit of 10,000 files.',
          };
          return reply.status(400).send(errorResponse);
        }

        const msg = err instanceof Error ? err.message : 'Internal analysis error';
        fastify.log.error(err);
        return reply.status(500).send({
          error: 'AnalysisError',
          message: msg,
          isRateLimit: false,
          suggestedAction: null,
        });
      }
    });

    // 2. GET /api/repository/latest-analysis
    fastify.get('/api/repository/latest-analysis', async (request, reply) => {
      const query = request.query as Record<string, string | undefined>;
      let owner = query.owner;
      let repo = query.repo || query.name;

      if (!owner || !repo) {
        if (query.url) {
          const parsed = parseGitHubRepo(query.url);
          if (parsed) {
            owner = parsed.owner;
            repo = parsed.repo;
          }
        }
      }

      if (!owner || !repo) {
        return reply.status(400).send({
          error: 'ValidationError',
          message: "Query parameters 'owner' and 'repo' (or 'url') are required.",
          isRateLimit: false,
          suggestedAction: null,
        });
      }

      const githubToken = extractGitHubTokenHeader(request.headers as Record<string, unknown>);

      try {
        const result = githubToken
          ? await service.getLatestAnalysis(owner, repo, { githubToken })
          : await service.getLatestAnalysis(owner, repo);
        if (!result) {
          return reply.status(404).send({
            error: 'NotFound',
            message: `No analysis found for repository '${owner}/${repo}'.`,
            isRateLimit: false,
            suggestedAction: 'Run POST /api/analyze first to ingest and analyze this repository.',
          });
        }
        return reply.status(200).send(result);
      } catch (err) {
        if (err instanceof GitHubPrivateRepositoryError) {
          return reply.status(403).send({
            error: 'PrivateRepositoryNotSupported',
            message: err.message,
            isRateLimit: false,
            suggestedAction:
              'Unlock private repository access with a session GitHub PAT (X-GitHub-Token) having read permission, or analyze a public repository.',
          });
        }
        fastify.log.error(err);
        return reply.status(500).send({
          error: 'ServerError',
          message: 'Failed to retrieve analysis record.',
          isRateLimit: false,
          suggestedAction: null,
        });
      }
    });

    // 3. GET /api/repositories/recent
    fastify.get('/api/repositories/recent', async (request, reply) => {
      const query = request.query as { limit?: string };
      const limit = query.limit ? parseInt(query.limit, 10) : 10;

      try {
        const recents = await service.getRecentRepositories(Number.isNaN(limit) ? 10 : limit);
        return reply.status(200).send(recents);
      } catch (err) {
        fastify.log.error(err);
        return reply.status(500).send({
          error: 'ServerError',
          message: 'Failed to retrieve recent repositories.',
          isRateLimit: false,
          suggestedAction: null,
        });
      }
    });

    // 4. GET /api/repositories/:owner/:repo/latest
    fastify.get('/api/repositories/:owner/:repo/latest', async (request, reply) => {
      const { owner, repo } = request.params as { owner: string; repo: string };
      const githubToken = extractGitHubTokenHeader(request.headers as Record<string, unknown>);

      try {
        const result = githubToken
          ? await service.getLatestAnalysis(owner, repo, { githubToken })
          : await service.getLatestAnalysis(owner, repo);
        if (!result) {
          return reply.status(404).send({
            error: 'NotFound',
            message: `No analysis found for repository '${owner}/${repo}'.`,
            isRateLimit: false,
            suggestedAction: 'Run POST /api/analyze first to ingest and analyze this repository.',
          });
        }
        return reply.status(200).send(result);
      } catch (err) {
        if (err instanceof GitHubPrivateRepositoryError) {
          return reply.status(403).send({
            error: 'PrivateRepositoryNotSupported',
            message: err.message,
            isRateLimit: false,
            suggestedAction:
              'Unlock private repository access with a session GitHub PAT (X-GitHub-Token) having read permission, or analyze a public repository.',
          });
        }
        fastify.log.error(err);
        return reply.status(500).send({
          error: 'ServerError',
          message: 'Failed to retrieve analysis record.',
          isRateLimit: false,
          suggestedAction: null,
        });
      }
    });

    const COMMIT_SHA_REGEX = /^[0-9a-f]{40}$/i;

    // 4. GET /api/repositories/:owner/:repo/landmark-content
    fastify.get('/api/repositories/:owner/:repo/landmark-content', async (request, reply) => {
      const { owner: rawOwner, repo: rawRepo } = request.params as {
        owner: string;
        repo: string;
      };
      const { path: rawPath, ref: rawRef, mode, startLine, maxLines } = request.query as {
        path?: string;
        ref?: string;
        mode?: string;
        startLine?: string;
        maxLines?: string;
      };

      const githubToken = extractGitHubTokenHeader(request.headers as Record<string, unknown>);

      try {
        const { owner, repo } = validateOwnerRepo(rawOwner, rawRepo);
        const cleanPath = validateLandmarkPath(rawPath ?? '');
        const cleanRef =
          rawRef !== undefined && rawRef.trim().length > 0 ? validateGitRef(rawRef) : undefined;
        const excerptParams = parseExcerptParams({ mode, startLine, maxLines });

        const content = await service.getLandmarkContent(
          owner,
          repo,
          cleanPath,
          cleanRef,
          githubToken ? { ...excerptParams, githubToken } : excerptParams
        );

        const isPrivate =
          githubToken !== undefined ||
          (typeof service.isRepositoryPrivate === 'function'
            ? await service.isRepositoryPrivate(owner, repo)
            : false);
        const isImmutableRef = cleanRef !== undefined && COMMIT_SHA_REGEX.test(cleanRef);
        reply.header(
          'Cache-Control',
          isPrivate
            ? 'private, no-store'
            : isImmutableRef
              ? 'public, max-age=3600, immutable'
              : 'no-cache'
        );

        return reply.status(200).send(content);
      } catch (err: unknown) {
        if (err instanceof LandmarkValidationError) {
          return reply.status(400).send({
            error: 'ValidationError',
            message: err.message,
            isRateLimit: false,
            suggestedAction: err.suggestedAction,
          });
        }

        if (err instanceof GitHubDirectoryError) {
          return reply.status(422).send({
            error: 'NotAFile',
            message: err.message,
            isRateLimit: false,
            suggestedAction: 'Select a file within the repository tree instead of a directory.',
          });
        }

        if (err instanceof GitHubBinaryFileError) {
          return reply.status(415).send({
            error: 'BinaryFileNotSupported',
            message: err.message,
            isRateLimit: false,
            suggestedAction: 'Binary and compiled assets cannot be previewed as source text.',
          });
        }

        if (err instanceof GitHubRateLimitError) {
          return reply.status(429).send({
            error: 'RateLimitExceeded',
            message: err.message,
            isRateLimit: true,
            suggestedAction: err.suggestedAction,
          });
        }

        if (err instanceof GitHubPrivateRepositoryError) {
          return reply.status(403).send({
            error: 'PrivateRepositoryNotSupported',
            message: err.message,
            isRateLimit: false,
            suggestedAction: 'ArchLens currently supports public repositories only.',
          });
        }

        if (err instanceof GitHubTimeoutError) {
          return reply.status(504).send({
            error: 'GatewayTimeout',
            message: err.message,
            isRateLimit: false,
            suggestedAction: 'GitHub API request timed out. Please retry shortly.',
          });
        }

        if (err instanceof GitHubNotFoundError) {
          return reply.status(404).send({
            error: 'NotFound',
            message: err.message,
            isRateLimit: false,
            suggestedAction: null,
          });
        }

        const msg = err instanceof Error ? err.message : 'Failed to fetch landmark content';
        return reply.status(500).send({
          error: 'ContentFetchError',
          message: msg,
          isRateLimit: false,
          suggestedAction: null,
        });
      }
    });

    // 5. GET /api/repositories/:owner/:repo/snapshots
    fastify.get('/api/repositories/:owner/:repo/snapshots', async (request, reply) => {
      const { owner: rawOwner, repo: rawRepo } = request.params as {
        owner: string;
        repo: string;
      };
      const { limit: rawLimit } = request.query as { limit?: string };

      const githubToken = extractGitHubTokenHeader(request.headers as Record<string, unknown>);

      try {
        const { owner, repo } = validateOwnerRepo(rawOwner, rawRepo);
        let limit = 20;
        if (rawLimit !== undefined && rawLimit !== '') {
          const parsedLimit = Number(rawLimit);
          if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
            throw new LandmarkValidationError(
              "Query parameter 'limit' must be an integer between 1 and 50.",
              'Provide a limit between 1 and 50.'
            );
          }
          limit = parsedLimit;
        }

        const snapshots = githubToken
          ? await service.listSnapshots(owner, repo, limit, { githubToken })
          : await service.listSnapshots(owner, repo, limit);
        return reply.status(200).send({ snapshots });
      } catch (err: unknown) {
        if (err instanceof GitHubPrivateRepositoryError) {
          return reply.status(403).send({
            error: 'PrivateRepositoryNotSupported',
            message: err.message,
            isRateLimit: false,
            suggestedAction:
              'Unlock private repository access with a session GitHub PAT (X-GitHub-Token) having read permission, or analyze a public repository.',
          });
        }
        if (err instanceof LandmarkValidationError) {
          return reply.status(400).send({
            error: 'ValidationError',
            message: err.message,
            isRateLimit: false,
            suggestedAction: err.suggestedAction,
          });
        }
        if (err instanceof SnapshotNotFoundError) {
          return reply.status(404).send({
            error: 'NotFound',
            message: err.message,
            isRateLimit: false,
            suggestedAction: err.suggestedAction,
          });
        }
        fastify.log.error(err);
        return reply.status(500).send({
          error: 'ServerError',
          message: 'Failed to retrieve repository analysis snapshots.',
          isRateLimit: false,
          suggestedAction: null,
        });
      }
    });

    // 6. GET /api/repositories/:owner/:repo/diff
    fastify.get('/api/repositories/:owner/:repo/diff', async (request, reply) => {
      const { owner: rawOwner, repo: rawRepo } = request.params as {
        owner: string;
        repo: string;
      };
      const { base, head } = request.query as { base?: string; head?: string };

      const githubToken = extractGitHubTokenHeader(request.headers as Record<string, unknown>);

      try {
        const { owner, repo } = validateOwnerRepo(rawOwner, rawRepo);
        if (!base || !head || !base.trim() || !head.trim()) {
          throw new LandmarkValidationError(
            "Query parameters 'base' and 'head' commit SHAs are required.",
            'Provide both ?base=<sha>&head=<sha> query parameters.'
          );
        }

        const diff = githubToken
          ? await service.diffSnapshots(owner, repo, base.trim(), head.trim(), { githubToken })
          : await service.diffSnapshots(owner, repo, base.trim(), head.trim());
        return reply.status(200).send(diff);
      } catch (err: unknown) {
        if (err instanceof GitHubPrivateRepositoryError) {
          return reply.status(403).send({
            error: 'PrivateRepositoryNotSupported',
            message: err.message,
            isRateLimit: false,
            suggestedAction:
              'Unlock private repository access with a session GitHub PAT (X-GitHub-Token) having read permission, or analyze a public repository.',
          });
        }
        if (err instanceof LandmarkValidationError) {
          return reply.status(400).send({
            error: 'ValidationError',
            message: err.message,
            isRateLimit: false,
            suggestedAction: err.suggestedAction,
          });
        }
        if (err instanceof SnapshotNotFoundError) {
          return reply.status(404).send({
            error: 'NotFound',
            message: err.message,
            isRateLimit: false,
            suggestedAction: err.suggestedAction,
          });
        }
        fastify.log.error(err);
        return reply.status(500).send({
          error: 'ServerError',
          message: 'Failed to compute architecture diff between snapshots.',
          isRateLimit: false,
          suggestedAction: null,
        });
      }
    });
  };
}

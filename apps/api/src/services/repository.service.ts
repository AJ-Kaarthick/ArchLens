import { eq, and, desc, isNotNull, sql as drizzleSql } from 'drizzle-orm';
import {
  diffAnalyses,
  type AnalysisResult,
  type AnalysisSnapshotSummary,
  type ArchitectureDiff,
  type LandmarkContent,
  type RepositoryMetadata,
  type RecentRepository,
} from '@archlens/shared';
import { db } from '../db/index.js';
import { repositories, analyses } from '../db/schema.js';
import { githubService, GitHubRateLimitError, GitHubService } from './github.service.js';
import {
  analyzeRepositoryData,
  detectArchitecture,
  selectSourcePathsToFetch,
} from './analyzer/index.js';
import { selectManifestPathsToFetch, runWithConcurrency } from './analyzer/manifest-selector.js';
import {
  DEFAULT_EXCERPT_LINES,
  LandmarkValidationError,
  sliceLandmarkContent,
  validateGitRef,
  validateLandmarkPath,
  validateOwnerRepo,
  type LandmarkMode,
} from './landmark-content.js';

export class SnapshotNotFoundError extends Error {
  readonly statusCode = 404;
  readonly suggestedAction: string | null;

  constructor(message: string, suggestedAction: string | null = null) {
    super(message);
    this.name = 'SnapshotNotFoundError';
    this.suggestedAction = suggestedAction;
  }
}

const COMMIT_SHA_OR_PREFIX_REGEX = /^[0-9a-f]{7,40}$/i;

export interface GetLandmarkContentOptions {
  mode?: LandmarkMode;
  startLine?: number;
  maxLines?: number;
}

export class RepositoryService {
  private gh: GitHubService;
  private inFlightAnalyses = new Map<string, Promise<AnalysisResult>>();

  constructor(customGhService?: GitHubService) {
    this.gh = customGhService || githubService;
  }

  private formatAnalysisResult(
    repoRow: {
      id: number;
      owner: string;
      name: string;
      url: string;
      defaultBranch: string;
      description: string | null;
      stars: number;
      forks: number;
      primaryLanguage: string | null;
      createdAt: Date;
      updatedAt: Date;
    },
    analysisRow: {
      commitSha: string | null;
      techStack: any;
      architecture: any;
      metrics: any;
      tree: any;
      analyzedAt: Date;
    }
  ): AnalysisResult {
    return {
      repository: {
        id: String(repoRow.id),
        owner: repoRow.owner,
        name: repoRow.name,
        url: repoRow.url,
        defaultBranch: repoRow.defaultBranch,
        description: repoRow.description,
        stars: repoRow.stars,
        forks: repoRow.forks,
        primaryLanguage: repoRow.primaryLanguage,
        createdAt: repoRow.createdAt.toISOString(),
        updatedAt: repoRow.updatedAt.toISOString(),
      },
      commitSha: analysisRow.commitSha ?? null,
      techStack: analysisRow.techStack,
      architecture: analysisRow.architecture,
      metrics: analysisRow.metrics,
      tree: analysisRow.tree,
      analyzedAt: analysisRow.analyzedAt.toISOString(),
    };
  }

  private async findRepositoryRow(owner: string, repo: string) {
    const cleanOwner = owner.trim();
    const cleanRepo = repo.trim().replace(/\.git$/, '');
    const [repoRow] = await db
      .select()
      .from(repositories)
      .where(
        and(
          drizzleSql`lower(${repositories.owner}) = lower(${cleanOwner})`,
          drizzleSql`lower(${repositories.name}) = lower(${cleanRepo})`
        )
      )
      .limit(1);

    return repoRow ?? null;
  }

  async analyze(
    owner: string,
    repo: string,
    options?: { signal?: AbortSignal; ref?: string }
  ): Promise<AnalysisResult> {
    const cleanOwner = owner.trim();
    const cleanRepo = repo.trim().replace(/\.git$/, '');
    const targetRef =
      options?.ref !== undefined && options.ref.trim().length > 0
        ? validateGitRef(options.ref)
        : 'HEAD';
    const timings: Record<string, number> = {};
    const t0 = Date.now();

    // 1. Resolve target ref / HEAD commit SHA (lightweight request)
    const headCommit = await this.gh.getHeadCommit(cleanOwner, cleanRepo, targetRef, {
      signal: options?.signal,
    });
    const currentCommitSha = headCommit.commitSha;
    timings.resolveSha = Date.now() - t0;

    // 2. Query repository record in PostgreSQL (case-insensitive)
    const existingRepo = await this.findRepositoryRow(cleanOwner, cleanRepo);

    if (existingRepo) {
      // 2a. Check for existing analysis by repository_id + commit_sha
      const [existingAnalysis] = await db
        .select()
        .from(analyses)
        .where(
          and(
            eq(analyses.repositoryId, existingRepo.id),
            eq(analyses.commitSha, currentCommitSha)
          )
        )
        .limit(1);

      if (existingAnalysis) {
        timings.db = Date.now() - (t0 + timings.resolveSha);
        timings.totalMs = Date.now() - t0;
        console.log(
          `[RepositoryService] Analysis cache hit for ${cleanOwner}/${cleanRepo}@${currentCommitSha}:`,
          timings
        );
        return this.formatAnalysisResult(existingRepo, existingAnalysis);
      }

      // 2b. Backward compatibility: check if existing analysis stored legacy treeSha
      if (headCommit.treeSha) {
        const [legacyAnalysis] = await db
          .select()
          .from(analyses)
          .where(
            and(
              eq(analyses.repositoryId, existingRepo.id),
              eq(analyses.commitSha, headCommit.treeSha)
            )
          )
          .limit(1);

        if (legacyAnalysis) {
          // Safely upgrade legacy row to actual commit SHA
          await db
            .update(analyses)
            .set({ commitSha: currentCommitSha })
            .where(eq(analyses.id, legacyAnalysis.id));

          legacyAnalysis.commitSha = currentCommitSha;
          timings.db = Date.now() - (t0 + timings.resolveSha);
          timings.totalMs = Date.now() - t0;
          console.log(
            `[RepositoryService] Analysis legacy tree-SHA migrated to commit-SHA for ${cleanOwner}/${cleanRepo}:`,
            timings
          );
          return this.formatAnalysisResult(existingRepo, legacyAnalysis);
        }
      }
    }

    // 3. Single-flight for concurrent cold analyses on the same repo, ref & commit SHA
    const flightKey = `${cleanOwner.toLowerCase()}/${cleanRepo.toLowerCase()}@${targetRef}:${currentCommitSha}`;
    const inFlight = this.inFlightAnalyses.get(flightKey);
    if (inFlight) {
      return await inFlight;
    }

    const coldPromise = this.performColdAnalysis(
      cleanOwner,
      cleanRepo,
      currentCommitSha,
      headCommit.treeSha,
      timings,
      t0,
      options?.signal
    );

    this.inFlightAnalyses.set(flightKey, coldPromise);
    try {
      return await coldPromise;
    } finally {
      this.inFlightAnalyses.delete(flightKey);
    }
  }

  private async performColdAnalysis(
    cleanOwner: string,
    cleanRepo: string,
    currentCommitSha: string,
    headTreeSha: string | undefined,
    timings: Record<string, number>,
    t0: number,
    signal?: AbortSignal
  ): Promise<AnalysisResult> {
    // 1. Fetch metadata
    const tMeta = Date.now();
    const repoMetadata = await this.gh.getRepositoryMetadata(cleanOwner, cleanRepo, { signal });
    timings.metadata = Date.now() - tMeta;

    // 2. Upsert repository in PostgreSQL
    const tDbRepo = Date.now();
    const [repoRow] = await db
      .insert(repositories)
      .values({
        owner: cleanOwner,
        name: cleanRepo,
        url: repoMetadata.url,
        defaultBranch: repoMetadata.defaultBranch,
        description: repoMetadata.description,
        stars: repoMetadata.stars,
        forks: repoMetadata.forks,
        primaryLanguage: repoMetadata.primaryLanguage,
        createdAt: new Date(repoMetadata.createdAt),
        updatedAt: new Date(repoMetadata.updatedAt),
      })
      .onConflictDoUpdate({
        target: [repositories.owner, repositories.name],
        set: {
          url: repoMetadata.url,
          defaultBranch: repoMetadata.defaultBranch,
          description: repoMetadata.description,
          stars: repoMetadata.stars,
          forks: repoMetadata.forks,
          primaryLanguage: repoMetadata.primaryLanguage,
          updatedAt: new Date(repoMetadata.updatedAt),
        },
      })
      .returning();

    // 3. Fetch full recursive tree from GitHub
    const tTree = Date.now();
    const treeRef = headTreeSha || currentCommitSha || repoMetadata.defaultBranch;
    const treeResult = await this.gh.getGitTree(cleanOwner, cleanRepo, treeRef);
    timings.tree = Date.now() - tTree;

    // 4. Fetch bounded manifests (workspace-aware, capped at 25 manifests) with bounded concurrency (4 parallel workers)
    const tManifests = Date.now();
    const manifestContents: Record<string, string> = {};
    const candidateManifestPaths = selectManifestPathsToFetch(treeResult.tree, 25);

    await runWithConcurrency(candidateManifestPaths, 4, async (manifestPath) => {
      try {
        const file = await this.gh.getFileContent(
          cleanOwner,
          cleanRepo,
          manifestPath,
          currentCommitSha
        );
        if (!file.isTruncated) {
          manifestContents[manifestPath] = file.content;
        }
      } catch (err: unknown) {
        console.warn(
          `[RepositoryService] Optional manifest '${manifestPath}' failed to load for ${cleanOwner}/${cleanRepo}: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    });
    timings.manifests = Date.now() - tManifests;

    // 4b. Fetch bounded source files (max 20) prioritized by entrypoints and landmarks for static import graph
    const initialArchitecture = detectArchitecture(treeResult.tree, manifestContents);
    const sourceSelection = selectSourcePathsToFetch(
      treeResult.tree,
      {
        entrypoints: initialArchitecture.primaryEntrypoints,
        landmarks: initialArchitecture.keyLandmarks,
      },
      20
    );
    const sourceContents: Record<string, string> = {};
    let rateLimitHitDuringSourceFetch = false;

    if (sourceSelection.paths.length > 0 && !signal?.aborted) {
      const tSources = Date.now();
      await runWithConcurrency(sourceSelection.paths, 4, async (sourcePath) => {
        if (rateLimitHitDuringSourceFetch || signal?.aborted) return;
        try {
          const file = await this.gh.getFileContent(
            cleanOwner,
            cleanRepo,
            sourcePath,
            currentCommitSha
          );
          if (!file.isTruncated) {
            sourceContents[sourcePath] = file.content;
          }
        } catch (err: unknown) {
          if (
            err instanceof GitHubRateLimitError ||
            (err as { isRateLimit?: boolean })?.isRateLimit
          ) {
            rateLimitHitDuringSourceFetch = true;
          }
          console.warn(
            `[RepositoryService] Optional source file '${sourcePath}' failed to load for ${cleanOwner}/${cleanRepo}: ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      });
      timings.sources = Date.now() - tSources;
    }

    // 5. Perform deterministic analysis with the REAL commit SHA
    const tAnalyze = Date.now();
    const analysis = analyzeRepositoryData({
      repository: repoMetadata,
      commitSha: currentCommitSha,
      rawTree: treeResult.tree,
      manifestContents,
      sourceContents,
      sourceSelectionTruncated: sourceSelection.truncated,
      analyzedAt: new Date().toISOString(),
    });
    timings.analyze = Date.now() - tAnalyze;

    // 6. Store analysis record in PostgreSQL
    const tDb = Date.now();
    await db
      .insert(analyses)
      .values({
        repositoryId: repoRow.id,
        commitSha: currentCommitSha,
        techStack: analysis.techStack,
        architecture: analysis.architecture,
        metrics: analysis.metrics,
        tree: analysis.tree,
        analyzedAt: new Date(analysis.analyzedAt),
      })
      .onConflictDoUpdate({
        target: [analyses.repositoryId, analyses.commitSha],
        set: {
          techStack: analysis.techStack,
          architecture: analysis.architecture,
          metrics: analysis.metrics,
          tree: analysis.tree,
          analyzedAt: new Date(analysis.analyzedAt),
        },
      });

    timings.db = Date.now() - tDb + (Date.now() - tDbRepo);
    timings.totalMs = Date.now() - t0;
    console.log(
      `[RepositoryService] Cold analysis completed for ${cleanOwner}/${cleanRepo}@${currentCommitSha}:`,
      timings
    );

    analysis.repository.id = String(repoRow.id);
    return analysis;
  }

  async getLatestAnalysisWithRecord(
    owner: string,
    repo: string
  ): Promise<{ analysis: AnalysisResult; analysisId: number; repositoryId: number } | null> {
    const cleanOwner = owner.trim();
    const cleanRepo = repo.trim().replace(/\.git$/, '');

    const [repoRow] = await db
      .select()
      .from(repositories)
      .where(
        and(
          drizzleSql`lower(${repositories.owner}) = lower(${cleanOwner})`,
          drizzleSql`lower(${repositories.name}) = lower(${cleanRepo})`
        )
      )
      .limit(1);

    if (!repoRow) {
      return null;
    }

    const [analysisRow] = await db
      .select()
      .from(analyses)
      .where(eq(analyses.repositoryId, repoRow.id))
      .orderBy(desc(analyses.analyzedAt))
      .limit(1);

    if (!analysisRow) {
      return null;
    }

    const repository: RepositoryMetadata = {
      id: String(repoRow.id),
      owner: repoRow.owner,
      name: repoRow.name,
      url: repoRow.url,
      defaultBranch: repoRow.defaultBranch,
      description: repoRow.description,
      stars: repoRow.stars,
      forks: repoRow.forks,
      primaryLanguage: repoRow.primaryLanguage,
      createdAt: repoRow.createdAt.toISOString(),
      updatedAt: repoRow.updatedAt.toISOString(),
    };

    const analysis: AnalysisResult = {
      repository,
      commitSha: analysisRow.commitSha,
      techStack: analysisRow.techStack,
      architecture: analysisRow.architecture,
      metrics: analysisRow.metrics,
      tree: analysisRow.tree,
      analyzedAt: analysisRow.analyzedAt.toISOString(),
    };

    return {
      analysis,
      analysisId: analysisRow.id,
      repositoryId: repoRow.id,
    };
  }

  async getLatestAnalysis(owner: string, repo: string): Promise<AnalysisResult | null> {
    const record = await this.getLatestAnalysisWithRecord(owner, repo);
    return record ? record.analysis : null;
  }

  async getLandmarkContent(
    owner: string,
    repo: string,
    path: string,
    ref?: string,
    options?: GetLandmarkContentOptions
  ): Promise<LandmarkContent> {
    const { owner: cleanOwner, repo: cleanRepo } = validateOwnerRepo(owner, repo);
    const cleanPath = validateLandmarkPath(path);
    const validatedRef = ref !== undefined && ref.trim().length > 0 ? validateGitRef(ref) : undefined;

    const mode: LandmarkMode = options?.mode ?? 'excerpt';
    const startLine = options?.startLine ?? 1;
    const maxLines = options?.maxLines ?? DEFAULT_EXCERPT_LINES;

    // Ensure repository exists and is public (rejects unanalyzed private repos)
    const record = await this.getLatestAnalysisWithRecord(cleanOwner, cleanRepo);
    if (!record) {
      await this.gh.getRepositoryMetadata(cleanOwner, cleanRepo);
    }

    // Pin to analyzed commitSha whenever ref is omitted on an analyzed repository
    const pinnedRef = validatedRef ?? record?.analysis.commitSha ?? undefined;

    const raw = await this.gh.getFileContent(cleanOwner, cleanRepo, cleanPath, pinnedRef);
    return sliceLandmarkContent(raw, {
      mode,
      startLine,
      maxLines,
      ref: pinnedRef,
    });
  }

  async getRecentRepositories(limit = 10): Promise<RecentRepository[]> {
    const clampedLimit = Math.max(1, Math.min(limit, 50));

    const rows = await db
      .select({
        owner: repositories.owner,
        name: repositories.name,
        language: repositories.primaryLanguage,
        analyzedAt: analyses.analyzedAt,
        stars: repositories.stars,
      })
      .from(analyses)
      .innerJoin(repositories, eq(analyses.repositoryId, repositories.id))
      .orderBy(desc(analyses.analyzedAt))
      .limit(clampedLimit * 5);

    const seen = new Set<string>();
    const recents: RecentRepository[] = [];

    for (const r of rows) {
      const key = `${r.owner}/${r.name}`.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        recents.push({
          owner: r.owner,
          name: r.name,
          language: r.language,
          analyzedAt: r.analyzedAt.toISOString(),
          stars: r.stars,
        });
        if (recents.length >= clampedLimit) break;
      }
    }

    return recents;
  }

  async listSnapshots(
    owner: string,
    repo: string,
    limit = 20
  ): Promise<AnalysisSnapshotSummary[]> {
    const { owner: cleanOwner, repo: cleanRepo } = validateOwnerRepo(owner, repo);
    const clampedLimit = Math.max(1, Math.min(50, limit));

    const repoRow = await this.findRepositoryRow(cleanOwner, cleanRepo);
    if (!repoRow) {
      throw new SnapshotNotFoundError(
        `No repository record found for '${cleanOwner}/${cleanRepo}'.`,
        'Run POST /api/analyze first to ingest and store an analysis snapshot.'
      );
    }

    const rows = await db
      .select()
      .from(analyses)
      .where(and(eq(analyses.repositoryId, repoRow.id), isNotNull(analyses.commitSha)))
      .orderBy(desc(analyses.analyzedAt), desc(analyses.id))
      .limit(clampedLimit);

    return rows.map((row) => ({
      id: row.id,
      commitSha: row.commitSha as string,
      analyzedAt: row.analyzedAt.toISOString(),
      totalFiles: row.metrics.totalFiles,
      totalBytes: row.metrics.totalBytes,
      primaryLanguage: repoRow.primaryLanguage ?? null,
      techStackCount: row.techStack.length,
      hasImportGraph: Boolean(row.architecture.importGraph),
    }));
  }

  private async resolveSnapshotByShaOrPrefix(
    repoRow: typeof repositories.$inferSelect,
    shaOrPrefix: string,
    label: 'base' | 'head'
  ): Promise<AnalysisResult> {
    const trimmed = typeof shaOrPrefix === 'string' ? shaOrPrefix.trim() : '';
    if (!COMMIT_SHA_OR_PREFIX_REGEX.test(trimmed)) {
      throw new LandmarkValidationError(
        `Invalid '${label}' commit SHA '${shaOrPrefix}'. Expected 7 to 40 hexadecimal characters.`,
        'Pass a full 40-character commit SHA or an unambiguous prefix of at least 7 hex characters.'
      );
    }

    const normalized = trimmed.toLowerCase();
    const matches = await db
      .select()
      .from(analyses)
      .where(
        and(
          eq(analyses.repositoryId, repoRow.id),
          normalized.length === 40
            ? drizzleSql`lower(${analyses.commitSha}) = ${normalized}`
            : drizzleSql`lower(${analyses.commitSha}) LIKE ${`${normalized}%`}`
        )
      )
      .orderBy(desc(analyses.analyzedAt), desc(analyses.id))
      .limit(2);

    if (matches.length === 0) {
      throw new SnapshotNotFoundError(
        `No stored snapshot matching ${label} commit '${trimmed}' found for '${repoRow.owner}/${repoRow.name}'.`,
        'Check GET /api/repositories/:owner/:repo/snapshots or analyze the target ref via POST /api/analyze.'
      );
    }

    if (matches.length > 1) {
      throw new LandmarkValidationError(
        `Commit prefix '${trimmed}' for '${label}' matches multiple stored snapshots.`,
        'Provide a longer commit SHA prefix or the full 40-character commit SHA.'
      );
    }

    return this.formatAnalysisResult(repoRow, matches[0]);
  }

  async diffSnapshots(
    owner: string,
    repo: string,
    baseSha: string,
    headSha: string
  ): Promise<ArchitectureDiff> {
    const { owner: cleanOwner, repo: cleanRepo } = validateOwnerRepo(owner, repo);

    if (!COMMIT_SHA_OR_PREFIX_REGEX.test(baseSha.trim())) {
      throw new LandmarkValidationError(
        `Invalid 'base' commit SHA '${baseSha}'. Expected 7 to 40 hexadecimal characters.`,
        'Pass a full 40-character commit SHA or a prefix of at least 7 hex characters.'
      );
    }

    if (!COMMIT_SHA_OR_PREFIX_REGEX.test(headSha.trim())) {
      throw new LandmarkValidationError(
        `Invalid 'head' commit SHA '${headSha}'. Expected 7 to 40 hexadecimal characters.`,
        'Pass a full 40-character commit SHA or a prefix of at least 7 hex characters.'
      );
    }

    const repoRow = await this.findRepositoryRow(cleanOwner, cleanRepo);
    if (!repoRow) {
      throw new SnapshotNotFoundError(
        `No repository record found for '${cleanOwner}/${cleanRepo}'.`,
        'Run POST /api/analyze first to ingest and store snapshots before diffing.'
      );
    }

    const baseAnalysis = await this.resolveSnapshotByShaOrPrefix(repoRow, baseSha, 'base');
    const headAnalysis = await this.resolveSnapshotByShaOrPrefix(repoRow, headSha, 'head');

    return diffAnalyses(baseAnalysis, headAnalysis);
  }
}

export const repositoryService = new RepositoryService();

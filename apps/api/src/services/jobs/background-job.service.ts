import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type {
  BackgroundJob,
  BackgroundJobStatus,
  BackgroundJobType,
} from '@archlens/shared';
import { db } from '../../db/index.js';
import { backgroundJobs, repositories, type BackgroundJobRecord } from '../../db/schema.js';
import { sanitizeErrorMessage } from '../ai/sanitize-error.js';

export interface EnqueueBackgroundJobInput {
  jobType: BackgroundJobType;
  jobKey: string;
  repositoryId: number;
  commitSha?: string | null;
  metadata?: Record<string, unknown> | null;
}

export type StartBackgroundJobInput = EnqueueBackgroundJobInput;

export interface ListBackgroundJobsFilter {
  owner?: string;
  repo?: string;
  jobType?: BackgroundJobType;
  status?: BackgroundJobStatus;
  limit?: number;
  includePrivate?: boolean;
}

export interface BackgroundJobStore {
  enqueueJob(input: EnqueueBackgroundJobInput): Promise<BackgroundJob | null>;
  markRunning(input: StartBackgroundJobInput): Promise<BackgroundJob | null>;
  markCompleted(
    jobKey: string,
    metadata?: Record<string, unknown> | null
  ): Promise<BackgroundJob | null>;
  markFailed(
    jobKey: string,
    errorMessage: string,
    metadata?: Record<string, unknown> | null
  ): Promise<BackgroundJob | null>;
  getLatestJobByKey(jobKey: string): Promise<BackgroundJob | null>;
  listJobs(filters?: ListBackgroundJobsFilter): Promise<BackgroundJob[]>;
  recoverInterruptedJobs(): Promise<number>;
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toBackgroundJob(
  row: BackgroundJobRecord,
  repo?: { owner: string; name: string } | null
): BackgroundJob {
  return {
    id: row.id,
    jobType: row.jobType as BackgroundJobType,
    jobKey: row.jobKey,
    repositoryId: row.repositoryId,
    ...(repo ? { repositoryFullName: `${repo.owner}/${repo.name}` } : {}),
    commitSha: row.commitSha ?? null,
    status: row.status as BackgroundJobStatus,
    metadata: row.metadata ?? null,
    error: row.error ?? null,
    startedAt: toIsoString(row.startedAt),
    completedAt: toIsoString(row.completedAt),
    updatedAt: toIsoString(row.updatedAt) ?? new Date().toISOString(),
  };
}

export class PostgresBackgroundJobStore implements BackgroundJobStore {
  constructor(private readonly database: typeof db = db) {}

  async enqueueJob(input: EnqueueBackgroundJobInput): Promise<BackgroundJob | null> {
    try {
      const now = new Date();
      const [active] = await this.database
        .select()
        .from(backgroundJobs)
        .where(
          and(
            eq(backgroundJobs.jobKey, input.jobKey),
            inArray(backgroundJobs.status, ['queued', 'running'])
          )
        )
        .orderBy(desc(backgroundJobs.id))
        .limit(1);

      if (active) {
        const [updated] = await this.database
          .update(backgroundJobs)
          .set({
            commitSha: input.commitSha ?? active.commitSha,
            metadata: input.metadata !== undefined ? input.metadata : active.metadata,
            updatedAt: now,
          })
          .where(eq(backgroundJobs.id, active.id))
          .returning();

        return updated ? toBackgroundJob(updated) : toBackgroundJob(active);
      }

      const [inserted] = await this.database
        .insert(backgroundJobs)
        .values({
          jobType: input.jobType,
          jobKey: input.jobKey,
          repositoryId: input.repositoryId,
          commitSha: input.commitSha ?? null,
          status: 'queued',
          metadata: input.metadata ?? null,
          error: null,
          startedAt: null,
          completedAt: null,
          updatedAt: now,
        })
        .returning();

      return inserted ? toBackgroundJob(inserted) : null;
    } catch (err) {
      console.warn('[BackgroundJobStore] enqueueJob failed:', err);
      return null;
    }
  }

  async markRunning(input: StartBackgroundJobInput): Promise<BackgroundJob | null> {
    try {
      const now = new Date();
      const [active] = await this.database
        .select()
        .from(backgroundJobs)
        .where(
          and(
            eq(backgroundJobs.jobKey, input.jobKey),
            inArray(backgroundJobs.status, ['queued', 'running'])
          )
        )
        .orderBy(desc(backgroundJobs.id))
        .limit(1);

      if (active) {
        const [updated] = await this.database
          .update(backgroundJobs)
          .set({
            status: 'running',
            commitSha: input.commitSha ?? active.commitSha,
            metadata: input.metadata !== undefined ? input.metadata : active.metadata,
            error: null,
            startedAt: active.startedAt ?? now,
            completedAt: null,
            updatedAt: now,
          })
          .where(eq(backgroundJobs.id, active.id))
          .returning();

        return updated ? toBackgroundJob(updated) : null;
      }

      const [inserted] = await this.database
        .insert(backgroundJobs)
        .values({
          jobType: input.jobType,
          jobKey: input.jobKey,
          repositoryId: input.repositoryId,
          commitSha: input.commitSha ?? null,
          status: 'running',
          metadata: input.metadata ?? null,
          error: null,
          startedAt: now,
          completedAt: null,
          updatedAt: now,
        })
        .returning();

      return inserted ? toBackgroundJob(inserted) : null;
    } catch (err) {
      console.warn('[BackgroundJobStore] markRunning failed:', err);
      return null;
    }
  }

  async markCompleted(
    jobKey: string,
    metadata?: Record<string, unknown> | null
  ): Promise<BackgroundJob | null> {
    try {
      const now = new Date();
      const [latest] = await this.database
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.jobKey, jobKey))
        .orderBy(desc(backgroundJobs.id))
        .limit(1);

      if (!latest) return null;

      const [updated] = await this.database
        .update(backgroundJobs)
        .set({
          status: 'completed',
          error: null,
          completedAt: now,
          updatedAt: now,
          ...(metadata !== undefined ? { metadata } : {}),
        })
        .where(eq(backgroundJobs.id, latest.id))
        .returning();

      return updated ? toBackgroundJob(updated) : null;
    } catch (err) {
      console.warn('[BackgroundJobStore] markCompleted failed:', err);
      return null;
    }
  }

  async markFailed(
    jobKey: string,
    errorMessage: string,
    metadata?: Record<string, unknown> | null
  ): Promise<BackgroundJob | null> {
    try {
      const now = new Date();
      const [latest] = await this.database
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.jobKey, jobKey))
        .orderBy(desc(backgroundJobs.id))
        .limit(1);

      if (!latest) return null;

      const [updated] = await this.database
        .update(backgroundJobs)
        .set({
          status: 'failed',
          error: sanitizeErrorMessage(errorMessage),
          completedAt: now,
          updatedAt: now,
          ...(metadata !== undefined ? { metadata } : {}),
        })
        .where(eq(backgroundJobs.id, latest.id))
        .returning();

      return updated ? toBackgroundJob(updated) : null;
    } catch (err) {
      console.warn('[BackgroundJobStore] markFailed failed:', err);
      return null;
    }
  }

  async getLatestJobByKey(jobKey: string): Promise<BackgroundJob | null> {
    try {
      const [row] = await this.database
        .select({
          job: backgroundJobs,
          repoOwner: repositories.owner,
          repoName: repositories.name,
        })
        .from(backgroundJobs)
        .leftJoin(repositories, eq(backgroundJobs.repositoryId, repositories.id))
        .where(eq(backgroundJobs.jobKey, jobKey))
        .orderBy(desc(backgroundJobs.updatedAt), desc(backgroundJobs.id))
        .limit(1);

      if (!row) return null;
      const repoInfo =
        row.repoOwner && row.repoName
          ? { owner: row.repoOwner, name: row.repoName }
          : null;
      return toBackgroundJob(row.job, repoInfo);
    } catch (err) {
      console.warn('[BackgroundJobStore] getLatestJobByKey failed:', err);
      return null;
    }
  }

  async listJobs(filters: ListBackgroundJobsFilter = {}): Promise<BackgroundJob[]> {
    const conditions = [];
    if (!filters.includePrivate) {
      conditions.push(eq(repositories.isPrivate, false));
    }
    if (filters.owner) {
      conditions.push(sql`lower(${repositories.owner}) = ${filters.owner.toLowerCase()}`);
    }
    if (filters.repo) {
      conditions.push(sql`lower(${repositories.name}) = ${filters.repo.toLowerCase()}`);
    }
    if (filters.jobType) {
      conditions.push(eq(backgroundJobs.jobType, filters.jobType));
    }
    if (filters.status) {
      conditions.push(eq(backgroundJobs.status, filters.status));
    }

    const clampedLimit = Math.min(50, Math.max(1, filters.limit ?? 20));

    const query = this.database
      .select({
        job: backgroundJobs,
        repoOwner: repositories.owner,
        repoName: repositories.name,
      })
      .from(backgroundJobs)
      .innerJoin(repositories, eq(backgroundJobs.repositoryId, repositories.id));

    const rows =
      conditions.length > 0
        ? await query
            .where(and(...conditions))
            .orderBy(desc(backgroundJobs.updatedAt), desc(backgroundJobs.id))
            .limit(clampedLimit)
        : await query
            .orderBy(desc(backgroundJobs.updatedAt), desc(backgroundJobs.id))
            .limit(clampedLimit);

    return rows.map((row) =>
      toBackgroundJob(row.job, { owner: row.repoOwner, name: row.repoName })
    );
  }

  async recoverInterruptedJobs(): Promise<number> {
    const now = new Date();
    const updated = await this.database
      .update(backgroundJobs)
      .set({
        status: 'interrupted',
        error: 'Background job was interrupted by server restart or process termination.',
        completedAt: now,
        updatedAt: now,
      })
      .where(inArray(backgroundJobs.status, ['queued', 'running']))
      .returning({ id: backgroundJobs.id });

    return updated.length;
  }
}

export const postgresBackgroundJobStore = new PostgresBackgroundJobStore();

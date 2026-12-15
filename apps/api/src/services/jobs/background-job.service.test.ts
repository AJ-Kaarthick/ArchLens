import { describe, it, expect } from 'vitest';
import { PostgresBackgroundJobStore } from './background-job.service.js';

interface StoredRow {
  id: number;
  jobType: string;
  jobKey: string;
  repositoryId: number;
  commitSha: string | null;
  status: string;
  metadata: Record<string, unknown> | null;
  error: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  updatedAt: Date;
}

function createFakeDb(initialRows: StoredRow[] = []) {
  let nextId = initialRows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
  const rows: StoredRow[] = initialRows.map((r) => ({ ...r }));
  const repoMap = new Map<number, { owner: string; name: string }>([
    [1, { owner: 'octocat', name: 'Hello-World' }],
    [2, { owner: 'tiangolo', name: 'fastapi' }],
  ]);

  let currentMode: 'select' | 'insert' | 'update' = 'select';
  let hasJoin = false;
  let updateValues: Partial<StoredRow> = {};
  let insertValues: Partial<StoredRow> | null = null;
  let limitCount = 100;

  // Minimal predicate helper via inspecting call order in unit tests:
  // Instead of parsing drizzle SQL ASTs, we support explicit hooks / simple state tracking.
  let filterJobKey: string | null = null;
  let filterId: number | null = null;
  let filterInStatuses: string[] | null = null;

  function extractFilters(clause: any) {
    if (!clause || typeof clause !== 'object') return;
    const tokens: Array<{ col?: string; val?: unknown }> = [];
    const seen = new Set<any>();

    function walk(node: any, inheritedCol?: string) {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) {
        for (const item of node) walk(item, inheritedCol);
        return;
      }
      if ('queryChunks' in node && Array.isArray(node.queryChunks)) {
        let lastCol: string | undefined = inheritedCol;
        for (const chunk of node.queryChunks) {
          if (chunk && typeof chunk === 'object') {
            if ('name' in chunk && typeof chunk.name === 'string' && 'table' in chunk) {
              lastCol = chunk.name;
            } else if ('value' in chunk && !('queryChunks' in chunk)) {
              tokens.push({ col: lastCol, val: chunk.value });
            } else {
              walk(chunk, lastCol);
            }
          }
        }
      } else if ('value' in node) {
        tokens.push({ col: inheritedCol, val: node.value });
      }
    }

    walk(clause);

    for (const token of tokens) {
      if (token.col === 'job_key' && typeof token.val === 'string') {
        filterJobKey = token.val;
      } else if (token.col === 'status') {
        const vals = Array.isArray(token.val) ? token.val : [token.val];
        filterInStatuses = [...(filterInStatuses || []), ...vals.map(String)];
      } else if (token.col === 'id' && typeof token.val === 'number') {
        filterId = token.val;
      }
    }
  }

  function applyFilters(source: StoredRow[]): StoredRow[] {
    return source.filter((r) => {
      if (filterJobKey !== null && r.jobKey !== filterJobKey) return false;
      if (filterId !== null && r.id !== filterId) return false;
      if (filterInStatuses !== null && !filterInStatuses.includes(r.status)) return false;
      return true;
    });
  }

  function resetChain() {
    filterJobKey = null;
    filterId = null;
    filterInStatuses = null;
    limitCount = 100;
    hasJoin = false;
    updateValues = {};
    insertValues = null;
  }

  const builder: any = {
    select(fields?: any) {
      resetChain();
      currentMode = 'select';
      hasJoin = Boolean(fields && fields.repoOwner);
      return builder;
    },
    from() {
      return builder;
    },
    leftJoin() {
      hasJoin = true;
      return builder;
    },
    innerJoin() {
      hasJoin = true;
      return builder;
    },
    where(clause: any) {
      extractFilters(clause);
      return builder;
    },
    orderBy() {
      return builder;
    },
    limit(n: number) {
      limitCount = n;
      return builder;
    },
    insert() {
      resetChain();
      currentMode = 'insert';
      return builder;
    },
    values(vals: Partial<StoredRow>) {
      insertValues = vals;
      return builder;
    },
    update() {
      resetChain();
      currentMode = 'update';
      return builder;
    },
    set(vals: Partial<StoredRow>) {
      updateValues = vals;
      return builder;
    },
    returning() {
      return builder;
    },
    then(resolve: (val: any) => void) {
      if (currentMode === 'insert' && insertValues) {
        const created: StoredRow = {
          id: nextId++,
          jobType: insertValues.jobType || 'semantic_index',
          jobKey: insertValues.jobKey || '',
          repositoryId: insertValues.repositoryId || 1,
          commitSha: insertValues.commitSha ?? null,
          status: insertValues.status || 'queued',
          metadata: insertValues.metadata ?? null,
          error: insertValues.error ?? null,
          startedAt: insertValues.startedAt ?? null,
          completedAt: insertValues.completedAt ?? null,
          updatedAt: insertValues.updatedAt ?? new Date(),
        };
        rows.push(created);
        resolve([created]);
        return;
      }

      if (currentMode === 'update') {
        const matched = applyFilters(rows);
        const updated: StoredRow[] = [];
        for (const r of matched) {
          Object.assign(r, updateValues);
          updated.push({ ...r });
        }
        resolve(updated);
        return;
      }

      const matched = applyFilters(rows)
        .slice()
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || b.id - a.id)
        .slice(0, limitCount);

      if (hasJoin) {
        resolve(
          matched.map((r) => {
            const repo = repoMap.get(r.repositoryId);
            return {
              job: r,
              repoOwner: repo?.owner ?? null,
              repoName: repo?.name ?? null,
            };
          })
        );
      } else {
        resolve(matched);
      }
    },
  };

  return { db: builder, rows };
}

describe('PostgresBackgroundJobStore', () => {
  it('tracks queued -> running -> completed lifecycle and retrieves by key', async () => {
    const fake = createFakeDb();
    const store = new PostgresBackgroundJobStore(fake.db as any);

    const queued = await store.enqueueJob({
      jobType: 'ai_explanation',
      jobKey: 'ai_explanation:octocat/Hello-World:abc1234:architecture',
      repositoryId: 1,
      commitSha: 'abc1234',
      metadata: { topic: 'architecture' },
    });
    expect(queued?.status).toBe('queued');
    expect(queued?.startedAt).toBeNull();

    const running = await store.markRunning({
      jobType: 'ai_explanation',
      jobKey: 'ai_explanation:octocat/Hello-World:abc1234:architecture',
      repositoryId: 1,
      commitSha: 'abc1234',
    });
    expect(running?.status).toBe('running');
    expect(running?.startedAt).not.toBeNull();

    const completed = await store.markCompleted(
      'ai_explanation:octocat/Hello-World:abc1234:architecture',
      { topic: 'architecture', provider: 'gemini' }
    );
    expect(completed?.status).toBe('completed');
    expect(completed?.completedAt).not.toBeNull();
    expect(completed?.metadata).toEqual({ topic: 'architecture', provider: 'gemini' });

    const latest = await store.getLatestJobByKey(
      'ai_explanation:octocat/Hello-World:abc1234:architecture'
    );
    expect(latest?.status).toBe('completed');
    expect(latest?.repositoryFullName).toBe('octocat/Hello-World');
  });

  it('sanitizes failure error messages and marks failed jobs cleanly', async () => {
    const fake = createFakeDb();
    const store = new PostgresBackgroundJobStore(fake.db as any);

    await store.markRunning({
      jobType: 'semantic_index',
      jobKey: 'semantic_index:octocat/Hello-World:def5678',
      repositoryId: 1,
      commitSha: 'def5678',
    });

    const failed = await store.markFailed(
      'semantic_index:octocat/Hello-World:def5678',
      'Embedding call failed with key AIzaSySecret123456789012345678901234567'
    );

    expect(failed?.status).toBe('failed');
    expect(failed?.error).not.toContain('AIzaSySecret');
    expect(failed?.completedAt).not.toBeNull();
  });

  it('recovers stale queued and running jobs as interrupted on startup', async () => {
    const now = new Date('2026-10-01T00:00:00.000Z');
    const fake = createFakeDb([
      {
        id: 1,
        jobType: 'semantic_index',
        jobKey: 'semantic_index:octocat/Hello-World:111',
        repositoryId: 1,
        commitSha: '111',
        status: 'running',
        metadata: null,
        error: null,
        startedAt: now,
        completedAt: null,
        updatedAt: now,
      },
      {
        id: 2,
        jobType: 'ai_explanation',
        jobKey: 'ai_explanation:octocat/Hello-World:111:architecture',
        repositoryId: 1,
        commitSha: '111',
        status: 'queued',
        metadata: null,
        error: null,
        startedAt: null,
        completedAt: null,
        updatedAt: now,
      },
      {
        id: 3,
        jobType: 'semantic_index',
        jobKey: 'semantic_index:tiangolo/fastapi:222',
        repositoryId: 2,
        commitSha: '222',
        status: 'completed',
        metadata: null,
        error: null,
        startedAt: now,
        completedAt: now,
        updatedAt: now,
      },
    ]);

    const store = new PostgresBackgroundJobStore(fake.db as any);
    const recovered = await store.recoverInterruptedJobs();

    expect(recovered).toBe(2);
    expect(fake.rows[0].status).toBe('interrupted');
    expect(fake.rows[1].status).toBe('interrupted');
    expect(fake.rows[2].status).toBe('completed');
  });

  it('lists jobs ordered descending with clamped limit', async () => {
    const t1 = new Date('2026-10-01T00:00:00.000Z');
    const t2 = new Date('2026-10-02T00:00:00.000Z');
    const fake = createFakeDb([
      {
        id: 1,
        jobType: 'semantic_index',
        jobKey: 'semantic_index:octocat/Hello-World:111',
        repositoryId: 1,
        commitSha: '111',
        status: 'completed',
        metadata: null,
        error: null,
        startedAt: t1,
        completedAt: t1,
        updatedAt: t1,
      },
      {
        id: 2,
        jobType: 'ai_explanation',
        jobKey: 'ai_explanation:tiangolo/fastapi:222:architecture',
        repositoryId: 2,
        commitSha: '222',
        status: 'failed',
        metadata: null,
        error: 'Timed out',
        startedAt: t2,
        completedAt: t2,
        updatedAt: t2,
      },
    ]);

    const store = new PostgresBackgroundJobStore(fake.db as any);
    const list = await store.listJobs({ limit: 100 });
    expect(list).toHaveLength(2);
    expect(list[0].id).toBe(2);
    expect(list[0].repositoryFullName).toBe('tiangolo/fastapi');
  });
});

import React, { useState, useEffect, useCallback } from 'react';
import type {
  AnalysisResult,
  AnalysisSnapshotSummary,
  ApiError,
  ArchitectureDiff,
  BackgroundJob,
  RepositoryMetadata,
} from '@archlens/shared';
import {
  GitCompare,
  GitCommit,
  RefreshCw,
  Plus,
  Minus,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  FileCode2,
  AlertCircle,
  Clock,
  Activity,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from './ui/Card.tsx';
import { Badge } from './ui/Badge.tsx';
import { Button } from './ui/Button.tsx';
import { apiFetch } from '../utils/apiClient.ts';

interface DiffViewProps {
  repository: RepositoryMetadata;
  currentCommitSha: string | null;
  onSelectFile?: (_path: string, _ref?: string) => void;
}

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDeltaNumber(delta: number, unit = ''): string {
  const prefix = delta > 0 ? '+' : '';
  return `${prefix}${delta.toLocaleString()}${unit ? ` ${unit}` : ''}`;
}

function formatBytesDelta(bytesDelta: number): string {
  const abs = Math.abs(bytesDelta);
  const sign = bytesDelta > 0 ? '+' : bytesDelta < 0 ? '-' : '';
  if (abs < 1024) return `${sign}${abs} B`;
  if (abs < 1024 * 1024) return `${sign}${(abs / 1024).toFixed(1)} KB`;
  return `${sign}${(abs / (1024 * 1024)).toFixed(2)} MB`;
}

function getJobStatusBadgeVariant(
  status: BackgroundJob['status']
): 'success' | 'warning' | 'danger' | 'primary' | 'default' {
  switch (status) {
    case 'completed':
      return 'success';
    case 'running':
      return 'primary';
    case 'queued':
      return 'default';
    case 'interrupted':
      return 'warning';
    case 'failed':
      return 'danger';
  }
}

export const DiffView: React.FC<DiffViewProps> = ({
  repository,
  currentCommitSha,
  onSelectFile,
}) => {
  const [snapshots, setSnapshots] = useState<AnalysisSnapshotSummary[]>([]);
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);
  const [snapshotsError, setSnapshotsError] = useState<string | null>(null);

  const [baseSha, setBaseSha] = useState<string>('');
  const [headSha, setHeadSha] = useState<string>('');

  const [diff, setDiff] = useState<ArchitectureDiff | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  const [refInput, setRefInput] = useState('');
  const [analyzingRef, setAnalyzingRef] = useState(false);
  const [analyzeRefError, setAnalyzeRefError] = useState<string | null>(null);
  const [analyzeRefMessage, setAnalyzeRefMessage] = useState<string | null>(null);

  const [showFileSamples, setShowFileSamples] = useState(false);

  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);

  const fetchSnapshots = useCallback(
    async (preferredBaseSha?: string) => {
      setLoadingSnapshots(true);
      setSnapshotsError(null);
      try {
        const res = await apiFetch(
          `/api/repositories/${encodeURIComponent(repository.owner)}/${encodeURIComponent(
            repository.name
          )}/snapshots?limit=20`
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as Partial<ApiError> | null;
          setSnapshotsError(err?.message || `Failed to load snapshots (HTTP ${res.status}).`);
          setSnapshots([]);
          return;
        }
        const data = (await res.json()) as { snapshots?: AnalysisSnapshotSummary[] };
        const list = data.snapshots ?? [];
        setSnapshots(list);

        if (list.length >= 2) {
          if (preferredBaseSha && list.some((s) => s.commitSha === preferredBaseSha)) {
            const preferredHead =
              currentCommitSha &&
              currentCommitSha !== preferredBaseSha &&
              list.some((s) => s.commitSha === currentCommitSha)
                ? currentCommitSha
                : list.find((s) => s.commitSha !== preferredBaseSha)?.commitSha ?? list[0].commitSha;
            setBaseSha(preferredBaseSha);
            setHeadSha(preferredHead);
          } else {
            const nextHead = currentCommitSha || list[0].commitSha;
            const fallbackBase =
              list.find((s) => s.commitSha !== nextHead)?.commitSha ?? list[1].commitSha;
            setHeadSha((prev) =>
              prev && list.some((s) => s.commitSha === prev) ? prev : nextHead
            );
            setBaseSha((prev) =>
              prev && list.some((s) => s.commitSha === prev) ? prev : fallbackBase
            );
          }
        } else if (list.length === 1) {
          setHeadSha(list[0].commitSha);
          setBaseSha(list[0].commitSha);
        } else {
          setHeadSha('');
          setBaseSha('');
        }
      } catch {
        setSnapshotsError('Network error while loading stored commit snapshots.');
      } finally {
        setLoadingSnapshots(false);
      }
    },
    [repository.owner, repository.name, currentCommitSha]
  );

  const fetchJobs = useCallback(async () => {
    setLoadingJobs(true);
    try {
      const params = new URLSearchParams({
        owner: repository.owner,
        repo: repository.name,
        limit: '10',
      });
      const res = await apiFetch(`/api/jobs?${params.toString()}`);
      if (!res.ok) {
        return;
      }
      const data = (await res.json()) as { jobs?: BackgroundJob[] };
      setJobs(data.jobs ?? []);
    } catch {
      // Non-blocking diagnostic panel
    } finally {
      setLoadingJobs(false);
    }
  }, [repository.owner, repository.name]);

  useEffect(() => {
    setDiff(null);
    setDiffError(null);
    setAnalyzeRefError(null);
    setAnalyzeRefMessage(null);
    void fetchSnapshots();
    void fetchJobs();
  }, [fetchSnapshots, fetchJobs]);

  useEffect(() => {
    if (!baseSha || !headSha) {
      setDiff(null);
      return;
    }

    let cancelled = false;
    const runDiff = async () => {
      setLoadingDiff(true);
      setDiffError(null);
      try {
        const params = new URLSearchParams({ base: baseSha, head: headSha });
        const res = await apiFetch(
          `/api/repositories/${encodeURIComponent(repository.owner)}/${encodeURIComponent(
            repository.name
          )}/diff?${params.toString()}`
        );
        if (cancelled) return;

        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as Partial<ApiError> | null;
          setDiffError(err?.message || `Failed to compute diff (HTTP ${res.status}).`);
          setDiff(null);
          return;
        }

        const data = (await res.json()) as ArchitectureDiff;
        if (!cancelled) {
          setDiff(data);
        }
      } catch {
        if (!cancelled) {
          setDiffError('Network error while fetching commit-to-commit diff.');
          setDiff(null);
        }
      } finally {
        if (!cancelled) {
          setLoadingDiff(false);
        }
      }
    };

    void runDiff();
    return () => {
      cancelled = true;
    };
  }, [repository.owner, repository.name, baseSha, headSha]);

  const handleAnalyzeRef = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetRef = refInput.trim();
    if (!targetRef) return;

    setAnalyzingRef(true);
    setAnalyzeRefError(null);
    setAnalyzeRefMessage(null);

    try {
      const res = await apiFetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: repository.owner,
          repo: repository.name,
          ref: targetRef,
        }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as Partial<ApiError> | null;
        setAnalyzeRefError(err?.message || `Analysis failed for ref '${targetRef}' (HTTP ${res.status}).`);
        return;
      }

      const analyzed = (await res.json()) as AnalysisResult;
      const newSha = analyzed.commitSha;
      setRefInput('');
      setAnalyzeRefMessage(
        newSha
          ? `Snapshot stored for ref '${targetRef}' (${shortSha(newSha)}).`
          : `Snapshot stored for ref '${targetRef}'.`
      );
      await fetchSnapshots(newSha ?? undefined);
    } catch {
      setAnalyzeRefError(`Network error while analyzing ref '${targetRef}'.`);
    } finally {
      setAnalyzingRef(false);
    }
  };

  const peekFile = (path: string, preferredRef?: string) => {
    onSelectFile?.(path, preferredRef ?? (headSha || currentCommitSha || undefined));
  };

  return (
    <div className="space-y-6">
      {/* Snapshot Selection & Ref Ingestion Bar */}
      <Card variant="default" className="border-slate-800/80 bg-slate-900/60">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>
              <GitCompare size={16} className="text-sky-400" />
              <span>Commit-to-Commit Architecture Diff</span>
            </CardTitle>
            <div className="flex items-center gap-2">
              <Badge variant="primary" size="xs">
                {snapshots.length} Snapshot{snapshots.length === 1 ? '' : 's'} Stored
              </Badge>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void fetchSnapshots();
                  void fetchJobs();
                }}
                disabled={loadingSnapshots}
                className="text-xs"
              >
                <RefreshCw size={12} className={loadingSnapshots ? 'animate-spin' : ''} />
                Refresh
              </Button>
            </div>
          </div>
          <CardDescription>
            Compare deterministic tech stack, workspaces, patterns, hotspots, and file tree changes across any two stored commit snapshots.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {snapshotsError && (
            <div className="p-3 rounded-lg bg-red-950/30 border border-red-800/60 text-xs text-red-200 flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0 text-red-400" />
              <span>{snapshotsError}</span>
            </div>
          )}

          {snapshots.length === 1 && (
            <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 text-xs text-slate-300">
              Only one commit snapshot (<span className="font-mono text-sky-300">{shortSha(snapshots[0].commitSha)}</span>) is currently stored. Analyze another branch, tag, or commit SHA below to compare historical architecture changes.
            </div>
          )}

          {snapshots.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-end">
              <div>
                <label
                  htmlFor="diff-base-select"
                  className="block text-[11px] uppercase tracking-wider font-semibold text-slate-400 mb-1.5"
                >
                  Base Snapshot (From)
                </label>
                <select
                  id="diff-base-select"
                  value={baseSha}
                  onChange={(e) => setBaseSha(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  {snapshots.map((snap) => (
                    <option key={`base-${snap.id}`} value={snap.commitSha}>
                      {shortSha(snap.commitSha)}
                      {snap.refLabel ? ` (${snap.refLabel})` : ''} • {snap.totalFiles} files •{' '}
                      {formatDateTime(snap.analyzedAt)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="hidden md:flex items-center justify-center pb-2 text-slate-500">
                <ArrowRight size={16} />
              </div>

              <div>
                <label
                  htmlFor="diff-head-select"
                  className="block text-[11px] uppercase tracking-wider font-semibold text-slate-400 mb-1.5"
                >
                  Head Snapshot (To)
                </label>
                <select
                  id="diff-head-select"
                  value={headSha}
                  onChange={(e) => setHeadSha(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  {snapshots.map((snap) => (
                    <option key={`head-${snap.id}`} value={snap.commitSha}>
                      {shortSha(snap.commitSha)}
                      {snap.refLabel ? ` (${snap.refLabel})` : ''} • {snap.totalFiles} files •{' '}
                      {formatDateTime(snap.analyzedAt)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Inline Ref Snapshot Analyzer */}
          <form
            onSubmit={handleAnalyzeRef}
            className="pt-3 border-t border-slate-800/70 flex flex-col sm:flex-row gap-2.5 sm:items-center"
          >
            <div className="flex-1">
              <label htmlFor="analyze-ref-input" className="sr-only">
                Analyze another commit, branch, or tag
              </label>
              <input
                id="analyze-ref-input"
                type="text"
                value={refInput}
                onChange={(e) => setRefInput(e.target.value)}
                placeholder="Analyze another commit SHA, branch, or tag (e.g. v1.2.0 or 40-char SHA)"
                disabled={analyzingRef}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder-slate-500 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={analyzingRef}
              disabled={!refInput.trim() || analyzingRef}
              className="shrink-0"
            >
              <GitCommit size={13} />
              Analyze Ref Snapshot
            </Button>
          </form>

          {analyzeRefError && (
            <div className="text-xs text-red-300 flex items-center gap-1.5">
              <AlertCircle size={13} className="text-red-400 shrink-0" />
              <span>{analyzeRefError}</span>
            </div>
          )}
          {analyzeRefMessage && (
            <div className="text-xs text-emerald-300 flex items-center gap-1.5">
              <GitCommit size={13} className="text-emerald-400 shrink-0" />
              <span>{analyzeRefMessage}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Diff Results */}
      {loadingDiff && (
        <div className="p-6 rounded-xl bg-slate-900/50 border border-slate-800 text-xs text-slate-400 flex items-center gap-2">
          <RefreshCw size={14} className="animate-spin text-sky-400" />
          <span>Computing deterministic architecture diff...</span>
        </div>
      )}

      {diffError && (
        <div className="p-4 rounded-xl bg-red-950/30 border border-red-800/60 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle size={14} className="text-red-400 shrink-0" />
          <span>{diffError}</span>
        </div>
      )}

      {diff && !loadingDiff && (
        <div className="space-y-6">
          {diff.isSameCommit && (
            <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-300">
              Base and Head reference the same commit SHA (<span className="font-mono text-sky-300">{shortSha(diff.base.commitSha)}</span>). Select two different snapshots to inspect deltas.
            </div>
          )}

          {/* Metric Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card variant="default" className="bg-slate-900/60 border-slate-800/80 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Total Files</div>
              <div className="text-xl font-bold font-mono text-white mt-1">
                {formatDeltaNumber(diff.metrics.totalFilesDelta)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Net file count delta</div>
            </Card>

            <Card variant="default" className="bg-slate-900/60 border-slate-800/80 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Total Size</div>
              <div className="text-xl font-bold font-mono text-white mt-1">
                {formatBytesDelta(diff.metrics.totalBytesDelta)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Tracked byte delta</div>
            </Card>

            <Card variant="default" className="bg-slate-900/60 border-slate-800/80 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Files Changed</div>
              <div className="text-xl font-bold font-mono mt-1 flex items-center gap-2">
                <span className="text-emerald-400">+{diff.files.addedCount}</span>
                <span className="text-slate-600">/</span>
                <span className="text-rose-400">-{diff.files.removedCount}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Added / removed paths</div>
            </Card>

            <Card variant="default" className="bg-slate-900/60 border-slate-800/80 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Import Edges</div>
              <div className="text-xl font-bold font-mono text-white mt-1">
                {diff.architecture.importGraph.available
                  ? formatDeltaNumber(diff.architecture.importGraph.edgeCountDelta)
                  : 'N/A'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {diff.architecture.importGraph.available
                  ? 'Internal static edges'
                  : 'Graph absent on snapshot'}
              </div>
            </Card>
          </div>

          {/* Tech Stack Changes */}
          <Card variant="default" className="bg-slate-900/60 border-slate-800/80">
            <CardHeader>
              <CardTitle className="text-sm">Tech Stack Changes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {diff.techStack.added.length === 0 &&
              diff.techStack.removed.length === 0 &&
              diff.techStack.versionChanged.length === 0 ? (
                <p className="text-slate-500">No technology additions, removals, or version changes detected.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <div className="text-[11px] uppercase font-semibold text-emerald-400 mb-1.5">
                      Added ({diff.techStack.added.length})
                    </div>
                    {diff.techStack.added.length === 0 ? (
                      <p className="text-slate-500">None</p>
                    ) : (
                      <ul className="space-y-1">
                        {diff.techStack.added.map((t) => (
                          <li key={`add-${t.category}-${t.name}`} className="flex items-center gap-1.5 text-slate-200">
                            <Plus size={12} className="text-emerald-400 shrink-0" />
                            <span>{t.name}</span>
                            {t.version && <span className="font-mono text-slate-400">{t.version}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <div className="text-[11px] uppercase font-semibold text-rose-400 mb-1.5">
                      Removed ({diff.techStack.removed.length})
                    </div>
                    {diff.techStack.removed.length === 0 ? (
                      <p className="text-slate-500">None</p>
                    ) : (
                      <ul className="space-y-1">
                        {diff.techStack.removed.map((t) => (
                          <li key={`rem-${t.category}-${t.name}`} className="flex items-center gap-1.5 text-slate-300">
                            <Minus size={12} className="text-rose-400 shrink-0" />
                            <span>{t.name}</span>
                            {t.version && <span className="font-mono text-slate-500">{t.version}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <div className="text-[11px] uppercase font-semibold text-amber-400 mb-1.5">
                      Version Changed ({diff.techStack.versionChanged.length})
                    </div>
                    {diff.techStack.versionChanged.length === 0 ? (
                      <p className="text-slate-500">None</p>
                    ) : (
                      <ul className="space-y-1">
                        {diff.techStack.versionChanged.map((v) => (
                          <li key={`ver-${v.category}-${v.name}`} className="text-slate-200 font-mono">
                            <span className="font-sans text-slate-200">{v.name}: </span>
                            <span className="text-slate-400">{v.fromVersion ?? 'unpinned'}</span>
                            <span className="text-slate-500"> → </span>
                            <span className="text-amber-300">{v.toVersion ?? 'unpinned'}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Architecture & Topology Changes */}
          <Card variant="default" className="bg-slate-900/60 border-slate-800/80">
            <CardHeader>
              <CardTitle className="text-sm">Architecture & Landmark Topology</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2">
                <div className="text-[11px] uppercase font-semibold text-slate-400">
                  Workspaces & Patterns
                </div>
                {diff.architecture.workspacesAdded.length === 0 &&
                diff.architecture.workspacesRemoved.length === 0 &&
                diff.architecture.patternsAdded.length === 0 &&
                diff.architecture.patternsRemoved.length === 0 ? (
                  <p className="text-slate-500">No workspace or architectural pattern changes.</p>
                ) : (
                  <ul className="space-y-1">
                    {diff.architecture.workspacesAdded.map((w) => (
                      <li key={`ws-add-${w}`} className="text-emerald-300 font-mono">
                        + workspace: {w}
                      </li>
                    ))}
                    {diff.architecture.workspacesRemoved.map((w) => (
                      <li key={`ws-rem-${w}`} className="text-rose-300 font-mono">
                        - workspace: {w}
                      </li>
                    ))}
                    {diff.architecture.patternsAdded.map((p) => (
                      <li key={`pat-add-${p}`} className="text-emerald-300">
                        + pattern: {p}
                      </li>
                    ))}
                    {diff.architecture.patternsRemoved.map((p) => (
                      <li key={`pat-rem-${p}`} className="text-rose-300">
                        - pattern: {p}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-[11px] uppercase font-semibold text-slate-400">
                  Entrypoints & Key Landmarks
                </div>
                {diff.architecture.entrypointsAdded.length === 0 &&
                diff.architecture.entrypointsRemoved.length === 0 &&
                diff.architecture.landmarksAdded.length === 0 &&
                diff.architecture.landmarksRemoved.length === 0 ? (
                  <p className="text-slate-500">No entrypoint or landmark path changes.</p>
                ) : (
                  <ul className="space-y-1">
                    {diff.architecture.entrypointsAdded.map((ep) => (
                      <li key={`ep-add-${ep}`}>
                        <button
                          type="button"
                          onClick={() => peekFile(ep, diff.head.commitSha)}
                          className="text-emerald-300 hover:text-emerald-200 font-mono inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus size={11} /> {ep}
                        </button>
                      </li>
                    ))}
                    {diff.architecture.entrypointsRemoved.map((ep) => (
                      <li key={`ep-rem-${ep}`}>
                        <button
                          type="button"
                          onClick={() => peekFile(ep, diff.base.commitSha)}
                          className="text-rose-300 hover:text-rose-200 font-mono inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Minus size={11} /> {ep}
                        </button>
                      </li>
                    ))}
                    {diff.architecture.landmarksAdded.map((lm) => (
                      <li key={`lm-add-${lm}`}>
                        <button
                          type="button"
                          onClick={() => peekFile(lm, diff.head.commitSha)}
                          className="text-sky-300 hover:text-sky-200 font-mono inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus size={11} /> {lm}
                        </button>
                      </li>
                    ))}
                    {diff.architecture.landmarksRemoved.map((lm) => (
                      <li key={`lm-rem-${lm}`}>
                        <button
                          type="button"
                          onClick={() => peekFile(lm, diff.base.commitSha)}
                          className="text-amber-300 hover:text-amber-200 font-mono inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Minus size={11} /> {lm}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Hotspot Deltas */}
          {diff.architecture.importGraph.available &&
            diff.architecture.importGraph.hotspotDeltas.length > 0 && (
              <Card variant="default" className="bg-slate-900/60 border-slate-800/80">
                <CardHeader>
                  <CardTitle className="text-sm">Module Hotspot Deltas</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-2 pr-4 font-semibold">Module</th>
                          <th className="py-2 px-3 font-semibold">Ecosystem</th>
                          <th className="py-2 px-3 font-semibold">Inbound (Base → Head)</th>
                          <th className="py-2 pl-3 font-semibold">Outbound (Base → Head)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {diff.architecture.importGraph.hotspotDeltas.map((h) => (
                          <tr key={h.path} className="hover:bg-slate-900/40">
                            <td className="py-2 pr-4">
                              <button
                                type="button"
                                onClick={() => peekFile(h.path, diff.head.commitSha)}
                                className="font-mono text-sky-300 hover:text-sky-200 hover:underline cursor-pointer text-left"
                              >
                                {h.path}
                              </button>
                            </td>
                            <td className="py-2 px-3">
                              <Badge variant="default" size="xs">
                                {h.ecosystem}
                              </Badge>
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-200">
                              {h.baseInbound} → {h.headInbound}{' '}
                              <span
                                className={
                                  h.inboundDelta > 0
                                    ? 'text-emerald-400'
                                    : h.inboundDelta < 0
                                    ? 'text-rose-400'
                                    : 'text-slate-500'
                                }
                              >
                                ({formatDeltaNumber(h.inboundDelta)})
                              </span>
                            </td>
                            <td className="py-2 pl-3 font-mono text-slate-200">
                              {h.baseOutbound} → {h.headOutbound}{' '}
                              <span
                                className={
                                  h.outboundDelta > 0
                                    ? 'text-emerald-400'
                                    : h.outboundDelta < 0
                                    ? 'text-rose-400'
                                    : 'text-slate-500'
                                }
                              >
                                ({formatDeltaNumber(h.outboundDelta)})
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

          {/* Collapsible File Sample Changes */}
          <Card variant="default" className="bg-slate-900/60 border-slate-800/80">
            <CardHeader>
              <button
                type="button"
                onClick={() => setShowFileSamples((v) => !v)}
                className="w-full flex items-center justify-between text-left cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  {showFileSamples ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  <span className="text-sm font-semibold text-white">
                    Changed File Paths (+{diff.files.addedCount} / -{diff.files.removedCount})
                  </span>
                  {diff.files.truncated && (
                    <Badge variant="default" size="xs">
                      Sampled top 25 each
                    </Badge>
                  )}
                </div>
              </button>
            </CardHeader>
            {showFileSamples && (
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="text-[11px] uppercase font-semibold text-emerald-400 mb-2">
                    Added Files ({diff.files.addedCount})
                  </div>
                  {diff.files.addedSample.length === 0 ? (
                    <p className="text-slate-500">No added files.</p>
                  ) : (
                    <ul className="space-y-1 max-h-60 overflow-y-auto pr-1">
                      {diff.files.addedSample.map((path) => (
                        <li key={`file-add-${path}`}>
                          <button
                            type="button"
                            onClick={() => peekFile(path, diff.head.commitSha)}
                            className="inline-flex items-center gap-1.5 font-mono text-emerald-300 hover:text-emerald-200 hover:underline cursor-pointer text-left"
                          >
                            <FileCode2 size={12} className="shrink-0" />
                            <span>{path}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <div className="text-[11px] uppercase font-semibold text-rose-400 mb-2">
                    Removed Files ({diff.files.removedCount})
                  </div>
                  {diff.files.removedSample.length === 0 ? (
                    <p className="text-slate-500">No removed files.</p>
                  ) : (
                    <ul className="space-y-1 max-h-60 overflow-y-auto pr-1">
                      {diff.files.removedSample.map((path) => (
                        <li key={`file-rem-${path}`}>
                          <button
                            type="button"
                            onClick={() => peekFile(path, diff.base.commitSha)}
                            className="inline-flex items-center gap-1.5 font-mono text-rose-300 hover:text-rose-200 hover:underline cursor-pointer text-left"
                          >
                            <FileCode2 size={12} className="shrink-0" />
                            <span>{path}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            )}
          </Card>
        </div>
      )}

      {/* Recent Background Jobs Panel */}
      <Card variant="default" className="bg-slate-900/60 border-slate-800/80">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-sm">
              <Activity size={15} className="text-cyan-400" />
              <span>Recent Background Jobs</span>
            </CardTitle>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void fetchJobs()}
              disabled={loadingJobs}
              className="text-xs"
            >
              <RefreshCw size={12} className={loadingJobs ? 'animate-spin' : ''} />
              Refresh Jobs
            </Button>
          </div>
          <CardDescription>
            PostgreSQL-backed status of semantic indexing and AI explanation tasks for this repository.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <p className="text-xs text-slate-500">No persisted background jobs recorded for this repository yet.</p>
          ) : (
            <div className="space-y-2">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="p-3 rounded-lg bg-slate-950/70 border border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Badge variant={getJobStatusBadgeVariant(job.status)} size="xs">
                      {job.status}
                    </Badge>
                    <span className="font-mono text-slate-200">{job.jobType}</span>
                    {job.commitSha && (
                      <span className="font-mono text-slate-500">{shortSha(job.commitSha)}</span>
                    )}
                    {job.error && (
                      <span className="text-rose-300 truncate max-w-md" title={job.error}>
                        {job.error}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
                    <Clock size={11} />
                    <span>{formatDateTime(job.updatedAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

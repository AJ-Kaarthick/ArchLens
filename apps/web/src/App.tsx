import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ARCHLENS_VERSION,
  buildOnboardingBrief,
  type AnalysisResult,
  type LandmarkContent,
  type LandmarkSelection,
  type ReadingGuidanceItem,
  type ApiError,
  type FileTreeItem,
  type ServerCapabilities,
} from '@archlens/shared';
import { RepoHeader } from './components/RepoHeader.tsx';
import { ArchitectureView } from './components/ArchitectureView.tsx';
import { ArchitectureMapView } from './components/ArchitectureMapView.tsx';
import { DiffView } from './components/DiffView.tsx';
import { TechStackView } from './components/TechStackView.tsx';
import { MetricsView } from './components/MetricsView.tsx';
import { FileTreeExplorer } from './components/FileTreeExplorer.tsx';
import { LandmarkViewer } from './components/LandmarkViewer.tsx';
import { AIInsightsView } from './components/AIInsightsView.tsx';
import { SemanticSearchView } from './components/SemanticSearchView.tsx';
import { ExecutionView } from './components/ExecutionView.tsx';
import { RecentlyAnalyzed } from './components/RecentlyAnalyzed.tsx';
import { IntroSplash } from './components/IntroSplash.tsx';
import { ArchMascot } from './components/ArchMascot.tsx';
import { SessionPatModal } from './components/SessionPatModal.tsx';
import { shouldShowIntro } from './utils/introState.ts';
import { apiFetch, hasSessionPat } from './utils/apiClient.ts';
import {
  parseRoute,
  buildRepoUrl,
  navigateTo,
  subscribeToNavigation,
  type TabId,
  type ParsedRoute,
} from './utils/router.ts';
import {
  LandmarkSessionCache,
  computeExcerptStartLine,
  getReadingNavigationState,
} from './utils/landmarkCache.ts';
import {
  Layers,
  Network,
  Cpu,
  BarChart3,
  FolderTree,
  Search,
  AlertCircle,
  Clock,
  Sparkles,
  Github,
  CheckCircle2,
  FileCode2,
  ShieldCheck,
  ArrowRight,
  RefreshCw,
  Terminal,
  GitCompare,
  Lock,
  Unlock,
} from 'lucide-react';
import { Button } from './components/ui/Button.tsx';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from './components/ui/Card.tsx';

interface PresetRepo {
  name: string;
  tag: string;
}

const PRESET_REPOSITORIES: PresetRepo[] = [
  { name: 'fastify/fastify', tag: 'TypeScript' },
  { name: 'facebook/react', tag: 'JavaScript' },
  { name: 'gin-gonic/gin', tag: 'Go' },
  { name: 'tokio-rs/tokio', tag: 'Rust' },
  { name: 'tiangolo/fastapi', tag: 'Python' },
];

export function App() {
  const [currentRoute, setCurrentRoute] = useState<ParsedRoute>(() =>
    typeof window !== 'undefined'
      ? parseRoute(window.location.pathname, window.location.search)
      : { type: 'home' }
  );
  const [repoInput, setRepoInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [unanalyzedRepo, setUnanalyzedRepo] = useState<{ owner: string; repo: string } | null>(null);
  const [capabilities, setCapabilities] = useState<ServerCapabilities>({
    ai: true,
    execution: false,
    semanticIndex: true,
  });
  const [patModalOpen, setPatModalOpen] = useState(false);
  const [sessionPatActive, setSessionPatActive] = useState(() => hasSessionPat());
  const [capabilitiesReady, setCapabilitiesReady] = useState(false);
  const [showIntro, setShowIntro] = useState(() => shouldShowIntro());
  const handleIntroComplete = useCallback(() => {
    setShowIntro(false);
  }, []);

  const [landmarkContent, setLandmarkContent] = useState<LandmarkContent | null>(null);
  const [landmarkSelection, setLandmarkSelection] = useState<LandmarkSelection | null>(null);
  const [landmarkError, setLandmarkError] = useState<ApiError | null>(null);
  const [loadingLandmark, setLoadingLandmark] = useState(false);

  // Track currently loaded repository key (lowercase "owner/repo")
  const loadedRepoKeyRef = useRef<string | null>(null);
  const landmarkCacheRef = useRef(new LandmarkSessionCache());

  // Automatically invalidate landmark session cache when analyzed repository or commit SHA changes
  useEffect(() => {
    const fullName = analysis ? `${analysis.repository.owner}/${analysis.repository.name}` : null;
    landmarkCacheRef.current.syncScope(fullName, analysis?.commitSha ?? null);
  }, [analysis]);

  // Fetch server capabilities once on mount
  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/capabilities')
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as ServerCapabilities;
      })
      .then((caps) => {
        if (!cancelled && caps) {
          setCapabilities(caps);
        }
      })
      .catch(() => {
        // Retain safe defaults if capabilities probe fails
      })
      .finally(() => {
        if (!cancelled) {
          setCapabilitiesReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Ensure execution tab is exited if capabilities report execution disabled
  useEffect(() => {
    if (capabilitiesReady && !capabilities.execution && activeTab === 'execution') {
      setActiveTab('overview');
      if (currentRoute.type === 'repo') {
        navigateTo(buildRepoUrl(currentRoute.owner, currentRoute.repo, 'overview'), {
          replace: true,
        });
      }
    }
  }, [capabilitiesReady, capabilities.execution, activeTab, currentRoute]);

  // Subscribe to browser navigation events (popstate and programmatic navigateTo)
  useEffect(() => {
    return subscribeToNavigation((newRoute) => {
      setCurrentRoute(newRoute);
    });
  }, []);

  // Synchronize route changes with analysis state and deep link cache restoration
  useEffect(() => {
    if (currentRoute.type === 'home') {
      if (loadedRepoKeyRef.current !== null) {
        setAnalysis(null);
        loadedRepoKeyRef.current = null;
      }
      setUnanalyzedRepo(null);
      setError(null);
      return;
    }

    if (currentRoute.type === 'invalid') {
      if (loadedRepoKeyRef.current !== null) {
        setAnalysis(null);
        loadedRepoKeyRef.current = null;
      }
      setUnanalyzedRepo(null);
      return;
    }

    if (currentRoute.type === 'repo') {
      const { owner, repo, tab } = currentRoute;
      const targetKey = `${owner.toLowerCase()}/${repo.toLowerCase()}`;

      // If execution tab is requested while execution capability is disabled, redirect to overview
      if (tab === 'execution' && !capabilities.execution) {
        navigateTo(buildRepoUrl(owner, repo, 'overview'), { replace: true });
        return;
      }

      // If this exact repository is already in memory, just synchronize the active tab
      if (loadedRepoKeyRef.current === targetKey) {
        setActiveTab(tab);
        setUnanalyzedRepo(null);
        setError(null);
        return;
      }

      // Otherwise, restore the cached analysis from the database
      let isCancelled = false;
      setLoading(true);
      setError(null);
      setUnanalyzedRepo(null);
      setRepoInput(`${owner}/${repo}`);

      apiFetch(`/api/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/latest`)
        .then(async (res) => {
          if (isCancelled) return;
          if (res.ok) {
            const data: AnalysisResult = await res.json();
            setAnalysis(data);
            loadedRepoKeyRef.current = targetKey;
            setActiveTab(tab === 'execution' && !capabilities.execution ? 'overview' : tab);
            setUnanalyzedRepo(null);
            setError(null);
          } else if (res.status === 404) {
            setAnalysis(null);
            loadedRepoKeyRef.current = null;
            setUnanalyzedRepo({ owner, repo });
            setError(null);
          } else {
            const errData = await res.json().catch(() => null);
            setAnalysis(null);
            loadedRepoKeyRef.current = null;
            setUnanalyzedRepo(null);
            setError(
              errData || {
                error: 'FetchError',
                message: `Failed to load cached analysis for ${owner}/${repo}.`,
                isRateLimit: false,
              }
            );
          }
        })
        .catch((err) => {
          if (isCancelled) return;
          setAnalysis(null);
          loadedRepoKeyRef.current = null;
          setUnanalyzedRepo(null);
          setError({
            error: 'NetworkError',
            message: err instanceof Error ? err.message : 'Network error connecting to ArchLens API.',
            isRateLimit: false,
            suggestedAction: 'Ensure backend server is running on port 3000.',
          });
        })
        .finally(() => {
          if (!isCancelled) {
            setLoading(false);
          }
        });

      return () => {
        isCancelled = true;
      };
    }
  }, [currentRoute, capabilities.execution]);

  const handleAnalyze = async (inputToAnalyze?: string) => {
    const target = (inputToAnalyze || repoInput).trim();
    if (!target) return;

    if (inputToAnalyze) {
      setRepoInput(inputToAnalyze);
    }

    setLoading(true);
    setError(null);
    setUnanalyzedRepo(null);

    try {
      const res = await apiFetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data as ApiError);
      } else {
        const analysisData = data as AnalysisResult;
        const repoKey = `${analysisData.repository.owner.toLowerCase()}/${analysisData.repository.name.toLowerCase()}`;
        loadedRepoKeyRef.current = repoKey;
        setAnalysis(analysisData);
        setActiveTab('overview');
        setUnanalyzedRepo(null);
        setError(null);

        // Synchronize browser URL with analyzed repo route
        navigateTo(buildRepoUrl(analysisData.repository.owner, analysisData.repository.name, 'overview'));
      }
    } catch (err) {
      setError({
        error: 'NetworkError',
        message: err instanceof Error ? err.message : 'Failed to connect to ArchLens API server.',
        isRateLimit: false,
        suggestedAction: 'Ensure backend server is running on port 3000.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleTabChange = (tab: TabId) => {
    if (tab === 'execution' && !capabilities.execution) return;
    setActiveTab(tab);
    if (analysis) {
      navigateTo(buildRepoUrl(analysis.repository.owner, analysis.repository.name, tab));
    }
  };

  const handleSelectRecentRepo = (fullName: string) => {
    const parts = fullName.split('/');
    if (parts.length === 2 && parts[0] && parts[1]) {
      navigateTo(buildRepoUrl(parts[0], parts[1], 'overview'));
    } else {
      handleAnalyze(fullName);
    }
  };

  const handleFetchLandmark = async (
    target: string | LandmarkSelection,
    options?: { mode?: 'excerpt' | 'full'; startLine?: number; ref?: string }
  ) => {
    if (!analysis) return;

    const selection: LandmarkSelection =
      typeof target === 'string'
        ? { path: target, name: target.split('/').pop() || target }
        : target;

    const mode = options?.mode ?? 'excerpt';
    const startLine =
      options?.startLine ??
      (mode === 'excerpt'
        ? computeExcerptStartLine(selection.highlightStartLine, selection.highlightEndLine)
        : 1);

    const resolvedRef = options?.ref ?? analysis.commitSha;
    const repoFullName = `${analysis.repository.owner}/${analysis.repository.name}`;
    landmarkCacheRef.current.syncScope(repoFullName, analysis.commitSha);
    const cacheKey = LandmarkSessionCache.buildKey(
      resolvedRef,
      selection.path,
      mode,
      startLine
    );

    setLandmarkSelection(selection);
    setLandmarkError(null);

    const cached = landmarkCacheRef.current.get(cacheKey);
    if (cached) {
      setLandmarkContent(cached);
      return;
    }

    setLoadingLandmark(true);
    try {
      const params = new URLSearchParams({
        path: selection.path,
        mode,
        startLine: String(startLine),
      });
      if (resolvedRef) {
        params.set('ref', resolvedRef);
      }

      const res = await apiFetch(
        `/api/repositories/${encodeURIComponent(analysis.repository.owner)}/${encodeURIComponent(
          analysis.repository.name
        )}/landmark-content?${params.toString()}`
      );
      if (!res.ok) {
        let parsedError: ApiError = {
          error: 'ContentFetchError',
          message: `Unable to load file content (HTTP ${res.status}).`,
          isRateLimit: res.status === 429,
          suggestedAction: null,
        };
        try {
          const errBody = (await res.json()) as Partial<ApiError>;
          if (errBody && errBody.message) {
            parsedError = {
              error: errBody.error || parsedError.error,
              message: errBody.message,
              isRateLimit: Boolean(errBody.isRateLimit),
              suggestedAction: errBody.suggestedAction ?? null,
            };
          }
        } catch {
          // Retain HTTP status fallback message
        }
        setLandmarkContent(null);
        setLandmarkError(parsedError);
        return;
      }

      const data: LandmarkContent = await res.json();
      landmarkCacheRef.current.set(cacheKey, data);
      setLandmarkContent(data);
    } catch {
      setLandmarkContent(null);
      setLandmarkError({
        error: 'NetworkError',
        message: 'Network error while fetching landmark content from the API.',
        isRateLimit: false,
        suggestedAction: 'Check that the backend API is reachable and try again.',
      });
    } finally {
      setLoadingLandmark(false);
    }
  };

  const handleSelectLandmarkInfo = (lm: LandmarkSelection) => {
    handleFetchLandmark(lm);
  };

  const handleSelectTreeItem = (item: FileTreeItem) => {
    handleFetchLandmark({ path: item.path, name: item.name });
  };

  const handleNavigateReadingStep = (item: ReadingGuidanceItem) => {
    handleFetchLandmark({
      path: item.path,
      name: item.name,
      type:
        item.role === 'overview'
          ? 'doc'
          : item.role === 'root-manifest'
          ? 'manifest'
          : item.role === 'entrypoint'
          ? 'entry'
          : 'config',
      description: item.rationale,
      step: item.step,
      role: item.role,
      rationale: item.rationale,
      evidence: item.evidence,
      evidenceSource: item.evidenceSource,
    });
  };

  const handleLoadFullLandmark = () => {
    if (!landmarkSelection) return;
    handleFetchLandmark(landmarkSelection, { mode: 'full', startLine: 1 });
  };

  const readingNav =
    landmarkSelection?.step !== undefined
      ? getReadingNavigationState(
          analysis?.architecture.readingGuidance,
          landmarkSelection.path,
          landmarkSelection.step
        )
      : null;

  const handleResetAnalysis = () => {
    setAnalysis(null);
    loadedRepoKeyRef.current = null;
    setRepoInput('');
    setError(null);
    setUnanalyzedRepo(null);
    navigateTo('/');
  };

  const hasReadme = analysis?.tree.some((t) => t.name.toLowerCase() === 'readme.md') ?? false;

  return (
    <div className="min-h-screen bg-slate-950 bg-blueprint-grid text-slate-100 flex flex-col font-sans selection:bg-blue-500/30 selection:text-blue-200">
      {showIntro && (
        <IntroSplash capabilitiesReady={capabilitiesReady} onComplete={handleIntroComplete} />
      )}
      {/* Top Header / App Shell */}
      <header className="border-b border-slate-800/80 bg-slate-900/85 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleResetAnalysis}
              className="flex items-center gap-2.5 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg"
              title="Return to Home / New Search"
            >
              <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-sm shadow-md shadow-blue-500/20 group-hover:bg-blue-500 transition">
                AL
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-bold text-lg tracking-tight text-white group-hover:text-blue-400 transition">
                  ArchLens
                </span>
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/60">
                  v{ARCHLENS_VERSION}
                </span>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => setPatModalOpen(true)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition cursor-pointer ${
                sessionPatActive
                  ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300 hover:bg-emerald-950/80'
                  : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
              }`}
              title="Manage session-only GitHub PAT for private repository access"
            >
              {sessionPatActive ? (
                <Unlock size={12} className="text-emerald-400" />
              ) : (
                <Lock size={12} className="text-slate-400" />
              )}
              <span className="hidden sm:inline">
                {sessionPatActive ? 'Session PAT Active' : 'Private Access'}
              </span>
            </button>

            <div className="hidden sm:flex items-center gap-2 px-3 py-1 bg-slate-950/60 rounded-full border border-slate-800">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Bounded REST Ingestion</span>
            </div>

            <a
              href="https://github.com/AJ-Kaarthick/ArchLens"
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 hover:text-white hover:bg-slate-800/80 rounded-lg border border-transparent hover:border-slate-700 transition"
              title="View ArchLens source repository on GitHub"
              aria-label="View source repository on GitHub"
            >
              <Github size={18} />
            </a>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Repository Ingestion Bar */}
        <Card variant="elevated" className="space-y-4">
          <CardHeader className="pb-0 border-b-0">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <CardTitle className="text-base sm:text-lg">
                  <Search size={18} className="text-blue-400" />
                  Analyze GitHub Repository
                </CardTitle>
                <CardDescription className="mt-1">
                  Enter a repository identifier (e.g.{' '}
                  <code className="text-slate-300 font-mono bg-slate-950 px-1 py-0.5 rounded border border-slate-800">
                    fastify/fastify
                  </code>{' '}
                  or full GitHub URL) for instant, deterministic architectural comprehension.
                </CardDescription>
              </div>

              {analysis && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleResetAnalysis}
                  icon={<RefreshCw size={13} />}
                  className="self-start sm:self-auto"
                >
                  Analyze Another Repo
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="pt-2 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAnalyze();
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <div className="relative flex-1">
                <Search
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                />
                <input
                  type="text"
                  placeholder="e.g. fastify/fastify, facebook/react, or https://github.com/..."
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  disabled={loading}
                  aria-label="GitHub repository name or URL"
                  className="w-full pl-10 pr-24 py-2.5 bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition"
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 hidden md:flex items-center gap-1 text-[11px] font-mono text-slate-600 pointer-events-none">
                  <span>↵ Enter</span>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={loading}
                disabled={loading || !repoInput.trim()}
                icon={<Sparkles size={14} />}
                className="shrink-0 px-6 py-2.5"
              >
                {loading ? 'Analyzing...' : 'Analyze'}
              </Button>
            </form>

            {/* Curated Sample Presets */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-400">
              <span className="text-[11px] font-medium text-slate-500">Quick explore:</span>
              {PRESET_REPOSITORIES.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  disabled={loading}
                  onClick={() => handleSelectRecentRepo(preset.name)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-950 hover:bg-slate-800/80 active:bg-slate-800 text-slate-300 hover:text-white rounded-lg border border-slate-800/80 hover:border-slate-700 transition cursor-pointer text-xs"
                >
                  <span className="font-mono text-[11px] text-slate-200">{preset.name}</span>
                  <span className="text-[9px] uppercase px-1 py-0.2 rounded bg-slate-900 text-slate-500 font-mono">
                    {preset.tag}
                  </span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Loading Progress State */}
        {loading && (
          <div className="p-8 rounded-2xl bg-slate-900/70 border border-cyan-500/20 space-y-4 text-center">
            <div className="flex justify-center">
              <ArchMascot size="md" mood="scanning" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-white">Analyzing Repository Architecture</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Ingesting recursive tree & manifests via GitHub REST API, calculating language
                breakdowns, detecting framework versions, and indexing semantic code chunks...
              </p>
            </div>
            <div className="flex items-center justify-center gap-4 text-[11px] text-slate-500 pt-2 font-mono">
              <span>Bounded 10k Items</span>
              <span>•</span>
              <span>Zero Git Clone</span>
              <span>•</span>
              <span>Deterministic Heuristics</span>
            </div>
          </div>
        )}

        {/* Error Display */}
        {error && (
          <div
            role="alert"
            className={`border rounded-xl p-5 shadow-lg flex items-start gap-3.5 ${
              error.isRateLimit
                ? 'bg-amber-950/40 border-amber-800/80 text-amber-200'
                : 'bg-red-950/40 border-red-800/80 text-red-200'
            }`}
          >
            <ArchMascot size="sm" mood="alert" className="hidden sm:block mt-0.5" />
            {error.isRateLimit ? (
              <Clock size={20} className="text-amber-400 shrink-0 mt-0.5 sm:hidden" />
            ) : (
              <AlertCircle size={20} className="text-red-400 shrink-0 mt-0.5 sm:hidden" />
            )}
            <div className="space-y-1 flex-1 min-w-0">
              <div className="font-semibold text-sm flex items-center gap-2">
                {error.isRateLimit ? (
                  <Clock size={15} className="text-amber-400 shrink-0 hidden sm:inline" />
                ) : (
                  <AlertCircle size={15} className="text-red-400 shrink-0 hidden sm:inline" />
                )}
                <span>
                  {error.isRateLimit ? 'GitHub API Rate Limit Reached' : error.error || 'Analysis Error'}
                </span>
              </div>
              <p className="text-xs opacity-90 leading-relaxed">{error.message}</p>
              {error.suggestedAction && (
                <div className="mt-2 p-2.5 rounded-lg bg-black/30 border border-white/10 text-xs font-medium text-white/95">
                  <strong>Recommended Action:</strong> {error.suggestedAction}
                </div>
              )}
              {error.error === 'PrivateRepositoryNotSupported' && (
                <div className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPatModalOpen(true)}
                    icon={<Lock size={13} />}
                    className="border-red-400/40 bg-slate-950/60 text-white hover:bg-slate-900"
                  >
                    {sessionPatActive ? 'Update Session PAT' : 'Unlock with Session PAT'}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Unanalyzed Repository State */}
        {unanalyzedRepo && !loading && !analysis && (
          <Card variant="elevated" className="p-8 text-center space-y-4 max-w-xl mx-auto my-8">
            <div className="flex justify-center">
              <ArchMascot size="md" mood="idle" />
            </div>
            <div className="space-y-1.5">
              <CardTitle className="text-lg justify-center">Repository Not Yet Analyzed</CardTitle>
              <CardDescription className="text-sm max-w-md mx-auto">
                ArchLens does not have a cached architectural analysis for{' '}
                <code className="text-slate-200 font-mono bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                  {unanalyzedRepo.owner}/{unanalyzedRepo.repo}
                </code>
                . Run an analysis now to inspect its architecture, dependencies, metrics, and sandboxed preview.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button
                variant="primary"
                size="md"
                loading={loading}
                onClick={() => handleAnalyze(`${unanalyzedRepo.owner}/${unanalyzedRepo.repo}`)}
                icon={<Sparkles size={14} />}
              >
                Analyze Repository Now
              </Button>
              <Button variant="outline" size="md" onClick={handleResetAnalysis}>
                Back to Home
              </Button>
            </div>
          </Card>
        )}

        {/* Invalid Route State */}
        {currentRoute.type === 'invalid' && !loading && (
          <Card variant="elevated" className="p-8 text-center space-y-4 max-w-xl mx-auto my-8">
            <div className="flex justify-center">
              <ArchMascot size="md" mood="alert" />
            </div>
            <div className="space-y-1.5">
              <CardTitle className="text-lg justify-center">Invalid Route</CardTitle>
              <CardDescription className="text-sm max-w-md mx-auto">
                The requested path{' '}
                <code className="text-slate-200 font-mono bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                  {currentRoute.path}
                </code>{' '}
                is not a recognized ArchLens route.
              </CardDescription>
            </div>
            <div className="pt-2">
              <Button variant="outline" size="md" onClick={handleResetAnalysis}>
                Return to Home
              </Button>
            </div>
          </Card>
        )}

        {/* Onboarding / Empty State (when no repo analyzed yet) */}
        {!analysis && !loading && !unanalyzedRepo && currentRoute.type === 'home' && (
          <div className="space-y-6 py-2">
            {/* Home Mascot Welcome Strip */}
            <div className="relative overflow-hidden rounded-2xl bg-slate-900/80 border border-cyan-500/20 px-5 py-4 shadow-lg shadow-cyan-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="p-2 rounded-2xl bg-slate-950/90 border border-slate-800/90 shrink-0 shadow-inner">
                  <ArchMascot size="md" mood="idle" label="ArchLens Cat Mascot" />
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-cyan-950/60 text-cyan-300 border border-cyan-500/25">
                      Precision Blueprint Explorer
                    </span>
                    <span className="text-xs font-medium text-cyan-300/95">
                      See the architecture before you read a single line.
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
                    Deterministic repository structure, evidence-linked Start Here reading order, and commit-pinned Code Peek—no cloning required.
                  </p>
                </div>
              </div>

              <div className="hidden lg:flex items-center gap-2 text-[11px] font-mono text-slate-400 bg-slate-950/80 px-3 py-1.5 rounded-lg border border-slate-800 shrink-0">
                <CheckCircle2 size={13} className="text-emerald-400" />
                <span>Deterministic First · Zero Clone</span>
              </div>
            </div>

            {/* Recently Analyzed Repositories */}
            <RecentlyAnalyzed onSelectRepo={handleSelectRecentRepo} disabled={loading} />

            {/* 3 Pillars of ArchLens */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Pillar 1 */}
              <Card variant="default" className="p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center">
                  <Layers size={20} />
                </div>
                <h3 className="text-sm font-semibold text-white">1. Deterministic Explorer</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Extracts package manifests, framework versions, primary entrypoints, monorepo
                  workspaces, and structural language metrics—establishing a verified, factual
                  baseline without cloning gigabytes of history.
                </p>
                <div className="pt-1 flex items-center gap-1.5 text-[11px] text-blue-400 font-medium">
                  <CheckCircle2 size={13} />
                  <span>Authoritative Ground Truth</span>
                </div>
              </Card>

              {/* Pillar 2 */}
              <Card variant="default" className="p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center justify-center">
                  <Sparkles size={20} />
                </div>
                <h3 className="text-sm font-semibold text-white">2. Grounded AI Insights</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Synthesizes high-level architectural comprehension across 4 topics (Overview,
                  Patterns, Tech Stack, Entrypoints). Every claim produces typed evidence citations
                  validated by <code className="text-slate-300 font-mono">EvidenceValidator</code>.
                </p>
                <div className="pt-1 flex items-center gap-1.5 text-[11px] text-amber-400 font-medium">
                  <ShieldCheck size={13} />
                  <span>Strict Evidence Validation</span>
                </div>
              </Card>

              {/* Pillar 3 */}
              <Card variant="default" className="p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 flex items-center justify-center">
                  <Search size={20} />
                </div>
                <h3 className="text-sm font-semibold text-white">3. Semantic Code Search</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Line-aware chunking (50 lines, 10-line overlap) with dual-mode vector search
                  (PostgreSQL <code className="text-slate-300 font-mono">pgvector</code> HNSW with
                  relational in-memory cosine fallback). Locate relevant code slices safely.
                </p>
                <div className="pt-1 flex items-center gap-1.5 text-[11px] text-cyan-400 font-medium">
                  <FileCode2 size={13} />
                  <span>Dual-Mode Vector Ranking</span>
                </div>
              </Card>
            </div>

            {/* Explanatory Banner */}
            <div className="bg-slate-900/60 border border-cyan-500/15 rounded-xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
              <div className="space-y-1">
                <div className="font-semibold text-slate-200 flex items-center gap-2">
                  <span>How ArchLens Works Under the Hood</span>
                </div>
                <p className="text-slate-400 max-w-2xl leading-relaxed">
                  ArchLens ingestion and analysis never execute or clone repository code, operating
                  purely via bounded GitHub REST APIs (10k items, 256 KB landmark previews). Host
                  execution and live preview are optional, restricted host-process subsystems disabled by
                  default across all environments. PostgreSQL persists analysis snapshots with instant,
                  token-free cached explanation retrieval.
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleSelectRecentRepo('fastify/fastify')}
                className="px-4 py-2 bg-blue-600/10 hover:bg-blue-600/20 text-blue-400 border border-blue-500/30 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 shrink-0"
              >
                <span>Try fastify/fastify</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Results Workspace */}
        {analysis && (
          <div className="space-y-6">
            <RepoHeader
              repository={analysis.repository}
              analyzedAt={analysis.analyzedAt}
              hasReadme={hasReadme}
              onViewReadme={() => handleFetchLandmark('README.md')}
              onCopyOnboardingBrief={async () => {
                try {
                  await navigator.clipboard.writeText(buildOnboardingBrief(analysis));
                  return true;
                } catch {
                  return false;
                }
              }}
              onDownloadOnboardingBrief={() => {
                const brief = buildOnboardingBrief(analysis);
                const blob = new Blob([brief], { type: 'text/markdown;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = 'ARCHITECTURE.md';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
              }}
              onNewAnalysis={handleResetAnalysis}
            />

            {/* Navigation Tabs Bar */}
            <div
              role="tablist"
              aria-label="Repository Analysis Views"
              className="flex items-center gap-1.5 border-b border-slate-800/90 pb-2 overflow-x-auto scrollbar-none"
            >
              <button
                role="tab"
                id="tab-overview"
                aria-selected={activeTab === 'overview'}
                aria-controls="panel-overview"
                onClick={() => handleTabChange('overview')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === 'overview'
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Layers size={14} />
                Architecture & Patterns
              </button>

              <button
                role="tab"
                id="tab-map"
                aria-selected={activeTab === 'map'}
                aria-controls="panel-map"
                onClick={() => handleTabChange('map')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === 'map'
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Network size={14} className={activeTab === 'map' ? 'text-white' : 'text-sky-400'} />
                Architecture Map
              </button>

              <button
                role="tab"
                id="tab-diff"
                aria-selected={activeTab === 'diff'}
                aria-controls="panel-diff"
                onClick={() => handleTabChange('diff')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === 'diff'
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <GitCompare size={14} className={activeTab === 'diff' ? 'text-white' : 'text-indigo-400'} />
                Commit Diff
              </button>

              <button
                role="tab"
                id="tab-ai"
                aria-selected={activeTab === 'ai'}
                aria-controls="panel-ai"
                onClick={() => handleTabChange('ai')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === 'ai'
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Sparkles size={14} className="text-amber-400" />
                AI Insights
              </button>

              <button
                role="tab"
                id="tab-search"
                aria-selected={activeTab === 'search'}
                aria-controls="panel-search"
                onClick={() => handleTabChange('search')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === 'search'
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Search size={14} className="text-cyan-400" />
                Semantic Search
              </button>

              <button
                role="tab"
                id="tab-tech"
                aria-selected={activeTab === 'tech'}
                aria-controls="panel-tech"
                onClick={() => handleTabChange('tech')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === 'tech'
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <Cpu size={14} />
                Tech Stack
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-950/60 font-mono">
                  {analysis.techStack.length}
                </span>
              </button>

              <button
                role="tab"
                id="tab-metrics"
                aria-selected={activeTab === 'metrics'}
                aria-controls="panel-metrics"
                onClick={() => handleTabChange('metrics')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === 'metrics'
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <BarChart3 size={14} />
                Metrics & Breakdown
              </button>

              <button
                role="tab"
                id="tab-tree"
                aria-selected={activeTab === 'tree'}
                aria-controls="panel-tree"
                onClick={() => handleTabChange('tree')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === 'tree'
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <FolderTree size={14} />
                File Tree
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-950/60 font-mono">
                  {analysis.tree.length}
                </span>
              </button>

              {capabilities.execution && (
                <button
                  role="tab"
                  id="tab-execution"
                  aria-selected={activeTab === 'execution'}
                  aria-controls="panel-execution"
                  onClick={() => handleTabChange('execution')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    activeTab === 'execution'
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/30'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  <Terminal size={14} className="text-emerald-400" />
                  Run & Preview
                </button>
              )}
            </div>

            {/* View Panels */}
            <div className="pt-1">
              {activeTab === 'overview' && (
                <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" tabIndex={0}>
                  <ArchitectureView
                    architecture={analysis.architecture}
                    onSelectLandmark={handleSelectLandmarkInfo}
                  />
                </div>
              )}

              {activeTab === 'map' && (
                <div role="tabpanel" id="panel-map" aria-labelledby="tab-map" tabIndex={0}>
                  <ArchitectureMapView
                    analysis={analysis}
                    onSelectLandmark={handleSelectLandmarkInfo}
                  />
                </div>
              )}

              {activeTab === 'diff' && (
                <div role="tabpanel" id="panel-diff" aria-labelledby="tab-diff" tabIndex={0}>
                  <DiffView
                    repository={analysis.repository}
                    currentCommitSha={analysis.commitSha}
                    onSelectFile={(path, ref) =>
                      handleFetchLandmark(
                        { path, name: path.split('/').pop() || path },
                        ref ? { ref } : undefined
                      )
                    }
                  />
                </div>
              )}

              {activeTab === 'ai' && (
                <div role="tabpanel" id="panel-ai" aria-labelledby="tab-ai" tabIndex={0}>
                  <AIInsightsView
                    analysis={analysis}
                    onSelectLandmark={handleSelectLandmarkInfo}
                  />
                </div>
              )}

              {activeTab === 'search' && (
                <div role="tabpanel" id="panel-search" aria-labelledby="tab-search" tabIndex={0}>
                  <SemanticSearchView
                    repository={analysis.repository}
                    onSelectFile={(selection) => handleFetchLandmark(selection)}
                  />
                </div>
              )}

              {activeTab === 'tech' && (
                <div role="tabpanel" id="panel-tech" aria-labelledby="tab-tech" tabIndex={0}>
                  <TechStackView techStack={analysis.techStack} />
                </div>
              )}

              {activeTab === 'metrics' && (
                <div role="tabpanel" id="panel-metrics" aria-labelledby="tab-metrics" tabIndex={0}>
                  <MetricsView metrics={analysis.metrics} />
                </div>
              )}

              {activeTab === 'tree' && (
                <div role="tabpanel" id="panel-tree" aria-labelledby="tab-tree" tabIndex={0}>
                  <FileTreeExplorer tree={analysis.tree} onSelectFile={handleSelectTreeItem} />
                </div>
              )}

              {capabilities.execution && activeTab === 'execution' && (
                <div role="tabpanel" id="panel-execution" aria-labelledby="tab-execution" tabIndex={0}>
                  <ExecutionView repository={analysis.repository} />
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Landmark Viewer Modal */}
      <LandmarkViewer
        content={landmarkContent}
        selection={landmarkSelection}
        loading={loadingLandmark}
        error={landmarkError}
        pinnedRef={analysis?.commitSha ?? null}
        readingNav={readingNav}
        onNavigateStep={handleNavigateReadingStep}
        onLoadFullFile={handleLoadFullLandmark}
        onClose={() => {
          setLandmarkContent(null);
          setLandmarkSelection(null);
          setLandmarkError(null);
        }}
      />

      {/* Session-Scoped Private Repo PAT Modal */}
      <SessionPatModal
        isOpen={patModalOpen}
        onClose={() => setPatModalOpen(false)}
        onPatChanged={(active) => setSessionPatActive(active)}
      />
    </div>
  );
}

export default App;

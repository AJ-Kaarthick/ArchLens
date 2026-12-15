import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AnalysisResult, LandmarkSelection } from '@archlens/shared';
import {
  Network,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Copy,
  Check,
  Download,
  FileCode2,
  Layers,
  GitBranch,
} from 'lucide-react';
import {
  buildArchitectureGraph,
  serializeGraphToMermaid,
  serializeGraphToSvg,
  type ArchitectureGraphNode,
  type GraphNodeKind,
} from '../utils/architectureGraph.ts';
import {
  MAX_SCALE,
  MIN_SCALE,
  computeFitViewport,
  isDragGesture,
  zoomAtPoint,
  type ViewportState,
} from '../utils/mapViewport.ts';
import { Card, CardHeader, CardTitle, CardContent } from './ui/Card.tsx';
import { Badge } from './ui/Badge.tsx';
import { Button } from './ui/Button.tsx';

interface ArchitectureMapViewProps {
  analysis: AnalysisResult;
  onSelectLandmark?: (_selection: LandmarkSelection) => void;
}

interface LayerFilters {
  workspaces: boolean;
  entrypoints: boolean;
  landmarks: boolean;
  tech: boolean;
}

const NODE_COLORS: Record<
  GraphNodeKind,
  { fill: string; stroke: string; badgeBg: string; badgeText: string; badge: string }
> = {
  repo: {
    fill: '#0f172a',
    stroke: '#38bdf8',
    badgeBg: '#0c4a6e',
    badgeText: '#7dd3fc',
    badge: 'REPO',
  },
  manifest: {
    fill: '#131126',
    stroke: '#a855f7',
    badgeBg: '#3b0764',
    badgeText: '#d8b4fe',
    badge: 'MANIFEST',
  },
  workspace: {
    fill: '#111936',
    stroke: '#6366f1',
    badgeBg: '#1e1b4b',
    badgeText: '#a5b4fc',
    badge: 'WORKSPACE',
  },
  entrypoint: {
    fill: '#0c1b33',
    stroke: '#3b82f6',
    badgeBg: '#172554',
    badgeText: '#93c5fd',
    badge: 'ENTRYPOINT',
  },
  landmark: {
    fill: '#1a150b',
    stroke: '#f59e0b',
    badgeBg: '#451a03',
    badgeText: '#fcd34d',
    badge: 'LANDMARK',
  },
  tech: {
    fill: '#071d24',
    stroke: '#06b6d4',
    badgeBg: '#083344',
    badgeText: '#67e8f9',
    badge: 'STACK',
  },
};

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const ArchitectureMapView: React.FC<ArchitectureMapViewProps> = ({
  analysis,
  onSelectLandmark,
}) => {
  const graph = useMemo(() => buildArchitectureGraph(analysis), [analysis]);
  const mermaidText = useMemo(() => serializeGraphToMermaid(graph), [graph]);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originTx: number;
    originTy: number;
    hasDragged: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string>('node_repo_root');
  const [viewport, setViewport] = useState<ViewportState>(() =>
    computeFitViewport(graph.width, graph.height, 860, 540, 24)
  );
  const [isFitMode, setIsFitMode] = useState<boolean>(true);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [copiedMermaid, setCopiedMermaid] = useState(false);
  const [filters, setFilters] = useState<LayerFilters>({
    workspaces: true,
    entrypoints: true,
    landmarks: true,
    tech: true,
  });

  const getContainerSize = useCallback(() => {
    const el = viewportRef.current;
    if (!el) {
      return { width: 860, height: 540 };
    }
    const rect = el.getBoundingClientRect();
    return {
      width: rect.width > 0 ? rect.width : 860,
      height: rect.height > 0 ? rect.height : 540,
    };
  }, []);

  const applyFitViewport = useCallback(() => {
    const { width, height } = getContainerSize();
    setIsFitMode(true);
    setViewport(computeFitViewport(graph.width, graph.height, width, height, 24));
  }, [getContainerSize, graph.width, graph.height]);

  // Fit on initial mount and whenever the repository / graph dimensions change.
  useLayoutEffect(() => {
    setSelectedNodeId('node_repo_root');
    applyFitViewport();
  }, [applyFitViewport]);

  // Keep fitted diagrams centered smoothly across window/container resizes until manual pan/zoom.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      if (!isFitMode) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewport(computeFitViewport(graph.width, graph.height, rect.width, rect.height, 24));
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [isFitMode, graph.width, graph.height]);

  // Cursor-anchored wheel & trackpad pinch zoom (`passive: false` stops page scroll only inside canvas).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;

      const lineMultiplier = e.deltaMode === 1 ? 24 : 1;
      const delta = -e.deltaY * lineMultiplier;
      const clampedDelta = Math.max(-180, Math.min(180, delta));
      const sensitivity = e.ctrlKey ? 0.01 : 0.0018;
      const factor = Math.exp(clampedDelta * sensitivity);

      setIsFitMode(false);
      setViewport((prev) => zoomAtPoint(prev, prev.scale * factor, pointerX, pointerY));
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, []);

  const handleZoomStep = useCallback(
    (delta: number) => {
      const { width, height } = getContainerSize();
      const cx = width / 2;
      const cy = height / 2;
      setIsFitMode(false);
      setViewport((prev) => zoomAtPoint(prev, Number((prev.scale + delta).toFixed(2)), cx, cy));
    },
    [getContainerSize]
  );

  const handleResetZoom100 = useCallback(() => {
    const { width, height } = getContainerSize();
    setIsFitMode(false);
    setViewport({
      scale: 1,
      tx: (width - graph.width) / 2,
      ty: Math.max(20, (height - graph.height) / 2),
    });
  }, [getContainerSize, graph.width, graph.height]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      suppressNextClickRef.current = false;
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originTx: viewport.tx,
        originTy: viewport.ty,
        hasDragged: false,
      };
    },
    [viewport.tx, viewport.ty]
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (!drag.hasDragged && !isDragGesture(drag.startX, drag.startY, e.clientX, e.clientY)) {
      return;
    }

    if (!drag.hasDragged) {
      drag.hasDragged = true;
      setIsDragging(true);
      setIsFitMode(false);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic/unsupported environments
      }
    }

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    setViewport((prev) => ({
      ...prev,
      tx: drag.originTx + dx,
      ty: drag.originTy + dy,
    }));
  }, []);

  const handlePointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (drag.hasDragged) {
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 0);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release failures
      }
    }

    dragRef.current = null;
    setIsDragging(false);
  }, []);

  const handleClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      e.stopPropagation();
    }
  }, []);

  const visibleNodes = useMemo(() => {
    return graph.nodes.filter((n) => {
      if (n.kind === 'workspace' && !filters.workspaces) return false;
      if (n.kind === 'entrypoint' && !filters.entrypoints) return false;
      if (n.kind === 'landmark' && !filters.landmarks) return false;
      if (n.kind === 'tech' && !filters.tech) return false;
      return true;
    });
  }, [graph.nodes, filters]);

  const visibleNodeIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const visibleEdges = useMemo(
    () => graph.edges.filter((e) => visibleNodeIds.has(e.from) && visibleNodeIds.has(e.to)),
    [graph.edges, visibleNodeIds]
  );

  const activeNode: ArchitectureGraphNode | undefined =
    visibleNodes.find((n) => n.id === selectedNodeId) ?? visibleNodes[0];

  const connectedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!activeNode) return ids;
    for (const edge of visibleEdges) {
      if (edge.from === activeNode.id) ids.add(edge.to);
      if (edge.to === activeNode.id) ids.add(edge.from);
    }
    return ids;
  }, [activeNode, visibleEdges]);

  const connectedNodes = useMemo(
    () => visibleNodes.filter((n) => connectedNodeIds.has(n.id)),
    [visibleNodes, connectedNodeIds]
  );

  const handleCopyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(mermaidText);
      setCopiedMermaid(true);
      setTimeout(() => setCopiedMermaid(false), 2000);
    } catch {
      // Clipboard fallback
    }
  };

  const handleDownloadMermaid = () => {
    const safeRepo = `${analysis.repository.owner}-${analysis.repository.name}`.replace(
      /[^a-zA-Z0-9_.-]/g,
      '-'
    );
    triggerTextDownload(`${safeRepo}-architecture.mmd`, mermaidText, 'text/plain;charset=utf-8');
  };

  const handleDownloadSvg = () => {
    const safeRepo = `${analysis.repository.owner}-${analysis.repository.name}`.replace(
      /[^a-zA-Z0-9_.-]/g,
      '-'
    );
    const svg = serializeGraphToSvg(graph);
    triggerTextDownload(`${safeRepo}-architecture.svg`, svg, 'image/svg+xml;charset=utf-8');
  };

  const handleOpenPeek = (node: ArchitectureGraphNode) => {
    if (!node.filePath || !onSelectLandmark) return;
    onSelectLandmark({
      path: node.filePath,
      name: node.filePath.split('/').pop() || node.filePath,
      type: node.landmarkType || (node.kind === 'entrypoint' ? 'entry' : 'config'),
      description: node.rationale,
      evidence: node.evidence,
      evidenceSource: node.evidenceSource,
    });
  };

  const totalOverflow =
    graph.overflow.workspaces +
    graph.overflow.entrypoints +
    graph.overflow.landmarks +
    graph.overflow.tech;

  const hasWorkspaces = graph.nodes.some((n) => n.kind === 'workspace');
  const hasEntrypoints = graph.nodes.some((n) => n.kind === 'entrypoint');
  const hasLandmarks = graph.nodes.some((n) => n.kind === 'landmark');
  const hasTech = graph.nodes.some((n) => n.kind === 'tech');

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <Card variant="default">
        <CardHeader className="py-3.5 px-5">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <CardTitle>
                <Network size={16} className="text-cyan-400" />
                <span>Deterministic Architecture Map</span>
              </CardTitle>
              <Badge variant="cyan" size="xs" mono>
                {visibleNodes.length} nodes · {visibleEdges.length} edges
              </Badge>
              {totalOverflow > 0 && (
                <Badge
                  variant="neutral"
                  size="xs"
                  title="Capped top landmarks and packages for clean layout legibility"
                >
                  +{totalOverflow} additional items summarized
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Zoom Controls */}
              <div className="inline-flex items-center rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => handleZoomStep(-0.2)}
                  disabled={viewport.scale <= MIN_SCALE + 0.001}
                  className="p-1.5 text-slate-400 hover:text-white rounded transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Zoom out"
                  aria-label="Zoom out"
                >
                  <ZoomOut size={13} />
                </button>
                <button
                  type="button"
                  onClick={handleResetZoom100}
                  className={`px-2 py-1 rounded font-mono text-[11px] transition cursor-pointer ${
                    !isFitMode && Math.abs(viewport.scale - 1) < 0.01
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="Reset zoom to 100%"
                >
                  {`${Math.round(viewport.scale * 100)}%`}
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomStep(0.2)}
                  disabled={viewport.scale >= MAX_SCALE - 0.001}
                  className="p-1.5 text-slate-400 hover:text-white rounded transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Zoom in"
                  aria-label="Zoom in"
                >
                  <ZoomIn size={13} />
                </button>
                <button
                  type="button"
                  onClick={applyFitViewport}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition cursor-pointer ${
                    isFitMode
                      ? 'bg-cyan-950/70 text-cyan-300 border border-cyan-500/30'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="Fit diagram to viewport"
                >
                  <Maximize2 size={11} />
                  <span>Fit</span>
                </button>
              </div>

              {/* Export Actions */}
              <Button
                variant="secondary"
                size="sm"
                onClick={handleCopyMermaid}
                icon={
                  copiedMermaid ? (
                    <Check size={13} className="text-emerald-400" />
                  ) : (
                    <Copy size={13} />
                  )
                }
              >
                {copiedMermaid ? 'Copied' : 'Copy Mermaid'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadMermaid}
                icon={<Download size={13} />}
                title="Download Mermaid (.mmd) diagram source"
              >
                .mmd
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadSvg}
                icon={<Download size={13} />}
                title="Download standalone SVG blueprint"
              >
                .svg
              </Button>
            </div>
          </div>

          {/* Layer Visibility Toggles */}
          <div className="flex flex-wrap items-center gap-2 pt-2.5 text-xs">
            <span className="text-[11px] font-medium text-slate-500 flex items-center gap-1 mr-1">
              <Layers size={12} />
              Layers:
            </span>
            {hasWorkspaces && (
              <button
                type="button"
                aria-pressed={filters.workspaces}
                onClick={() => setFilters((f) => ({ ...f, workspaces: !f.workspaces }))}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition cursor-pointer ${
                  filters.workspaces
                    ? 'bg-indigo-950/70 text-indigo-300 border-indigo-500/40'
                    : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
                }`}
              >
                Workspaces
              </button>
            )}
            {hasEntrypoints && (
              <button
                type="button"
                aria-pressed={filters.entrypoints}
                onClick={() => setFilters((f) => ({ ...f, entrypoints: !f.entrypoints }))}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition cursor-pointer ${
                  filters.entrypoints
                    ? 'bg-blue-950/70 text-blue-300 border-blue-500/40'
                    : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
                }`}
              >
                Entrypoints
              </button>
            )}
            {hasLandmarks && (
              <button
                type="button"
                aria-pressed={filters.landmarks}
                onClick={() => setFilters((f) => ({ ...f, landmarks: !f.landmarks }))}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition cursor-pointer ${
                  filters.landmarks
                    ? 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                    : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
                }`}
              >
                Landmarks
              </button>
            )}
            {hasTech && (
              <button
                type="button"
                aria-pressed={filters.tech}
                onClick={() => setFilters((f) => ({ ...f, tech: !f.tech }))}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition cursor-pointer ${
                  filters.tech
                    ? 'bg-cyan-950/70 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
                }`}
              >
                Core Stack
              </button>
            )}
          </div>
        </CardHeader>
      </Card>

      {/* Main Canvas + Node Inspector */}
      <div className="flex flex-col lg:flex-row gap-4 items-stretch">
        {/* Interactive Blueprint SVG Canvas */}
        <Card variant="default" className="flex-1 min-w-0 overflow-hidden bg-slate-950/90">
          <div
            ref={viewportRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onClickCapture={handleClickCapture}
            className={`relative w-full h-[500px] sm:h-[540px] lg:h-[580px] overflow-hidden select-none touch-none bg-[#020617] ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <svg
              className="w-full h-full block"
              role="img"
              aria-label={`Interactive architecture map for ${graph.repoFullName}`}
            >
              <defs>
                <pattern
                  id="arch-map-grid"
                  width="28"
                  height="28"
                  patternUnits="userSpaceOnUse"
                  patternTransform={`translate(${viewport.tx} ${viewport.ty}) scale(${viewport.scale})`}
                >
                  <path
                    d="M 28 0 L 0 0 0 28"
                    fill="none"
                    stroke="#22d3ee"
                    strokeOpacity="0.06"
                    strokeWidth="1"
                  />
                </pattern>
                <marker
                  id="arch-map-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#38bdf8" fillOpacity="0.75" />
                </marker>
                <marker
                  id="arch-map-arrow-active"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#22d3ee" />
                </marker>
              </defs>

              <rect width="100%" height="100%" fill="#020617" />
              <rect width="100%" height="100%" fill="url(#arch-map-grid)" />

              <g transform={`translate(${viewport.tx}, ${viewport.ty}) scale(${viewport.scale})`}>
                <rect
                  width={graph.width}
                  height={graph.height}
                  rx="12"
                  fill="#020617"
                  fillOpacity="0.45"
                  stroke="#1e293b"
                  strokeOpacity="0.7"
                  strokeWidth="1"
                />

              {/* Edges */}
              {visibleEdges.map((edge) => {
                const isConnected =
                  activeNode && (edge.from === activeNode.id || edge.to === activeNode.id);
                const isImportEdge = edge.relation === 'imports';
                const strokeColor = isImportEdge
                  ? isConnected
                    ? '#34d399'
                    : '#10b981'
                  : isConnected
                  ? '#22d3ee'
                  : '#38bdf8';
                return (
                  <path
                    key={edge.id}
                    d={edge.path}
                    fill="none"
                    stroke={strokeColor}
                    strokeDasharray={isImportEdge ? '4 3' : undefined}
                    strokeOpacity={activeNode ? (isConnected ? 0.92 : 0.18) : isImportEdge ? 0.55 : 0.45}
                    strokeWidth={isConnected ? 2.2 : 1.5}
                    markerEnd={
                      isConnected ? 'url(#arch-map-arrow-active)' : 'url(#arch-map-arrow)'
                    }
                  />
                );
              })}

              {/* Nodes */}
              {visibleNodes.map((node) => {
                const palette = NODE_COLORS[node.kind];
                const isSelected = activeNode?.id === node.id;
                const isNeighbor = connectedNodeIds.has(node.id);
                const opacity = activeNode && !isSelected && !isNeighbor ? 0.62 : 1;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    onClick={() => setSelectedNodeId(node.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedNodeId(node.id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-pressed={isSelected}
                    aria-label={`${palette.badge}: ${node.label}`}
                    style={{ cursor: 'pointer', opacity }}
                    className="focus:outline-none"
                  >
                    <rect
                      width={node.width}
                      height={node.height}
                      rx="10"
                      fill={palette.fill}
                      stroke={isSelected ? '#22d3ee' : palette.stroke}
                      strokeWidth={isSelected ? 2.4 : 1.4}
                    />
                    <rect
                      x="10"
                      y="9"
                      width="72"
                      height="15"
                      rx="4"
                      fill={palette.badgeBg}
                    />
                    <text
                      x="15"
                      y="19.5"
                      fill={palette.badgeText}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fontSize="9"
                      fontWeight="600"
                    >
                      {palette.badge}
                    </text>
                    {node.filePath && (
                      <text
                        x={node.width - 10}
                        y="19.5"
                        textAnchor="end"
                        fill="#38bdf8"
                        fillOpacity="0.85"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        fontSize="8.5"
                      >
                        PEEK
                      </text>
                    )}
                    <text
                      x="10"
                      y="40"
                      fill="#f8fafc"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fontSize="11.5"
                      fontWeight="600"
                    >
                      {truncate(node.label, 24)}
                    </text>
                    {node.subtitle && (
                      <text
                        x="10"
                        y="55"
                        fill="#94a3b8"
                        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
                        fontSize="10"
                      >
                        {truncate(node.subtitle, 28)}
                      </text>
                    )}
                  </g>
                );
              })}
              </g>
            </svg>

            <div className="pointer-events-none absolute bottom-2.5 right-3 px-2.5 py-1 rounded-md bg-slate-950/85 border border-slate-800/80 text-[10px] font-mono text-slate-400 backdrop-blur-sm">
              Drag to pan • Scroll or pinch to zoom
            </div>
          </div>
        </Card>

        {/* Node Inspector Panel */}
        <Card variant="default" className="w-full lg:w-80 shrink-0 flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="text-xs uppercase tracking-wider text-slate-300">
              <GitBranch size={14} className="text-cyan-400" />
              <span>Node Inspector</span>
            </CardTitle>
          </CardHeader>

          <CardContent className="pt-3 space-y-4 flex-1 flex flex-col justify-between text-xs">
            {activeNode ? (
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="cyan" size="xs" mono>
                      {NODE_COLORS[activeNode.kind].badge}
                    </Badge>
                    <span className="text-[10px] font-mono text-slate-500">
                      Layer {activeNode.layer}
                    </span>
                  </div>
                  <div className="font-mono text-sm font-semibold text-white break-all">
                    {activeNode.label}
                  </div>
                  {activeNode.subtitle && (
                    <div className="text-[11px] text-slate-400">{activeNode.subtitle}</div>
                  )}
                </div>

                {activeNode.filePath && (
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                      Repository Path
                    </div>
                    <div className="font-mono text-[11px] text-cyan-300 break-all">
                      {activeNode.filePath}
                    </div>
                  </div>
                )}

                {(activeNode.inboundImports !== undefined ||
                  activeNode.outboundImports !== undefined) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="success" size="xs" mono>
                      {activeNode.inboundImports ?? 0} inbound imports
                    </Badge>
                    <Badge variant="primary" size="xs" mono>
                      {activeNode.outboundImports ?? 0} outbound imports
                    </Badge>
                  </div>
                )}

                {activeNode.rationale && (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                      Architectural Role
                    </div>
                    <p className="text-slate-300 leading-relaxed">{activeNode.rationale}</p>
                  </div>
                )}

                {activeNode.evidence && (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                      {activeNode.evidenceSource || 'Evidence'}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 bg-slate-950/70 px-2.5 py-1.5 rounded border border-slate-800/80 break-all">
                      {activeNode.evidence}
                    </div>
                  </div>
                )}

                {connectedNodes.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                      Connected Nodes ({connectedNodes.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {connectedNodes.map((cn) => {
                        const isImportNeighbor = visibleEdges.some(
                          (e) =>
                            e.relation === 'imports' &&
                            ((e.from === activeNode.id && e.to === cn.id) ||
                              (e.to === activeNode.id && e.from === cn.id))
                        );
                        return (
                          <button
                            key={cn.id}
                            type="button"
                            onClick={() => setSelectedNodeId(cn.id)}
                            className={`font-mono text-[11px] px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border transition cursor-pointer truncate max-w-full inline-flex items-center gap-1.5 ${
                              isImportNeighbor
                                ? 'text-emerald-300 border-emerald-500/40 hover:text-emerald-200'
                                : 'text-slate-300 border-slate-800 hover:text-cyan-300'
                            }`}
                            title={
                              isImportNeighbor
                                ? `Inspect ${cn.label} (static import link)`
                                : `Inspect ${cn.label}`
                            }
                          >
                            <span>{truncate(cn.label, 22)}</span>
                            {isImportNeighbor && (
                              <span className="text-[9px] uppercase text-emerald-400">imports</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-slate-500 italic">Select a node on the canvas to inspect.</p>
            )}

            {activeNode?.filePath && onSelectLandmark && (
              <div className="pt-3 border-t border-slate-800/80">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleOpenPeek(activeNode)}
                  icon={<FileCode2 size={14} />}
                  className="w-full"
                >
                  Open Code Peek
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

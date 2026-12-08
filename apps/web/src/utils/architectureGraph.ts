import type {
  AnalysisResult,
  LandmarkInfo,
  ReadingGuidanceEvidenceSource,
  ReadingGuidanceItem,
  TechCategory,
  TechStackDetection,
} from '@archlens/shared';

export type GraphNodeKind =
  | 'repo'
  | 'manifest'
  | 'workspace'
  | 'entrypoint'
  | 'landmark'
  | 'tech';

export type GraphEdgeRelation = 'declares' | 'contains' | 'routes-to' | 'uses';

export interface ArchitectureGraphNode {
  id: string;
  layer: 0 | 1 | 2 | 3;
  kind: GraphNodeKind;
  label: string;
  subtitle?: string;
  filePath?: string;
  landmarkType?: LandmarkInfo['type'];
  rationale?: string;
  evidence?: string;
  evidenceSource?: ReadingGuidanceEvidenceSource;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArchitectureGraphEdge {
  id: string;
  from: string;
  to: string;
  relation: GraphEdgeRelation;
  path: string;
}

export interface ArchitectureGraphOverflow {
  workspaces: number;
  entrypoints: number;
  landmarks: number;
  tech: number;
}

export interface ArchitectureGraph {
  repoFullName: string;
  commitSha: string | null;
  isMonorepo: boolean;
  monorepoTool: string | null;
  nodes: ArchitectureGraphNode[];
  edges: ArchitectureGraphEdge[];
  width: number;
  height: number;
  overflow: ArchitectureGraphOverflow;
}

const NODE_WIDTH = 212;
const NODE_HEIGHT = 64;
const H_GAP = 26;
const ROW_GAP = 66;
const ROOT_SUBROW_GAP = 48;
const PADDING_X = 48;
const PADDING_Y = 44;

const MAX_MANIFESTS = 2;
const MAX_WORKSPACES = 5;
const MAX_ENTRYPOINTS = 5;
const MAX_LANDMARKS = 3;
const MAX_TECH = 4;

const TECH_CATEGORY_PRIORITY: Record<TechCategory, number> = {
  framework: 0,
  runtime: 1,
  database: 2,
  language: 3,
  build: 4,
  testing: 5,
  styling: 6,
  ci: 7,
};

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

function normalizeWorkspacePrefix(workspace: string): string {
  return workspace.replace(/\/\*+$/, '').replace(/\/+$/, '');
}

function findOwningWorkspace(
  filePath: string,
  workspaceNodes: ArchitectureGraphNode[]
): ArchitectureGraphNode | undefined {
  let best: ArchitectureGraphNode | undefined;
  let bestLen = -1;

  for (const ws of workspaceNodes) {
    const prefix = normalizeWorkspacePrefix(ws.label);
    if (!prefix) continue;
    if (filePath === prefix || filePath.startsWith(`${prefix}/`)) {
      if (prefix.length > bestLen) {
        best = ws;
        bestLen = prefix.length;
      }
    }
  }

  return best;
}

function resolveWorkspaceManifest(
  workspace: string,
  treePaths: Set<string>
): string | undefined {
  const prefix = normalizeWorkspacePrefix(workspace);
  if (!prefix || workspace.includes('*')) return undefined;
  for (const candidate of ['package.json', 'Cargo.toml', 'pyproject.toml', 'go.mod']) {
    const full = `${prefix}/${candidate}`;
    if (treePaths.has(full)) return full;
  }
  return undefined;
}

function selectRootManifests(
  analysis: AnalysisResult,
  guidanceByPath: Map<string, ReadingGuidanceItem>
): LandmarkInfo[] {
  const manifestLandmarks = analysis.architecture.keyLandmarks.filter(
    (lm) => lm.type === 'manifest'
  );
  const sorted = [...manifestLandmarks].sort((a, b) => {
    const aDepth = a.path.split('/').length;
    const bDepth = b.path.split('/').length;
    if (aDepth !== bDepth) return aDepth - bDepth;
    return a.path.localeCompare(b.path);
  });

  const selected: LandmarkInfo[] = [];
  const seen = new Set<string>();

  for (const item of sorted) {
    if (!seen.has(item.path)) {
      seen.add(item.path);
      selected.push(item);
    }
    if (selected.length >= MAX_MANIFESTS) break;
  }

  // Include root-manifest from readingGuidance if none was in keyLandmarks
  if (selected.length === 0) {
    for (const guide of guidanceByPath.values()) {
      if (guide.role === 'root-manifest' && !seen.has(guide.path)) {
        seen.add(guide.path);
        selected.push({
          path: guide.path,
          name: guide.name,
          type: 'manifest',
          description: guide.rationale,
        });
        if (selected.length >= MAX_MANIFESTS) break;
      }
    }
  }

  return selected;
}

function selectCoreTech(techStack: TechStackDetection[]): {
  selected: TechStackDetection[];
  overflow: number;
} {
  const sorted = [...techStack].sort((a, b) => {
    if (a.confidence !== b.confidence) {
      return a.confidence === 'high' ? -1 : 1;
    }
    const prioDiff =
      (TECH_CATEGORY_PRIORITY[a.category] ?? 99) -
      (TECH_CATEGORY_PRIORITY[b.category] ?? 99);
    if (prioDiff !== 0) return prioDiff;
    return a.name.localeCompare(b.name);
  });

  const deduped: TechStackDetection[] = [];
  const seenNames = new Set<string>();
  for (const item of sorted) {
    const key = item.name.toLowerCase();
    if (!seenNames.has(key)) {
      seenNames.add(key);
      deduped.push(item);
    }
  }

  return {
    selected: deduped.slice(0, MAX_TECH),
    overflow: Math.max(0, deduped.length - MAX_TECH),
  };
}

function buildCubicEdgePath(from: ArchitectureGraphNode, to: ArchitectureGraphNode): string {
  const sx = Math.round(from.x + from.width / 2);
  const sy = Math.round(from.y + from.height);
  const tx = Math.round(to.x + to.width / 2);
  const ty = Math.round(to.y);
  const midY = Math.round(sy + (ty - sy) / 2);
  return `M ${sx} ${sy} C ${sx} ${midY}, ${tx} ${midY}, ${tx} ${ty}`;
}

export function buildArchitectureGraph(analysis: AnalysisResult): ArchitectureGraph {
  const repoFullName = `${analysis.repository.owner}/${analysis.repository.name}`;
  const treePaths = new Set(analysis.tree.map((item) => item.path));
  const guidanceByPath = new Map<string, ReadingGuidanceItem>();
  for (const item of analysis.architecture.readingGuidance ?? []) {
    guidanceByPath.set(item.path, item);
  }
  const landmarkByPath = new Map<string, LandmarkInfo>();
  for (const lm of analysis.architecture.keyLandmarks) {
    landmarkByPath.set(lm.path, lm);
  }

  const rootNode: ArchitectureGraphNode = {
    id: 'node_repo_root',
    layer: 0,
    kind: 'repo',
    label: repoFullName,
    subtitle: analysis.architecture.isMonorepo
      ? analysis.architecture.monorepoTool || 'Monorepo'
      : analysis.repository.primaryLanguage || 'Repository',
    rationale: analysis.repository.description ?? undefined,
    x: 0,
    y: 0,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  };

  // Layer 0b: Root Manifests
  const manifestInfos = selectRootManifests(analysis, guidanceByPath);
  const manifestNodes: ArchitectureGraphNode[] = manifestInfos.map((lm, idx) => {
    const guide = guidanceByPath.get(lm.path);
    return {
      id: `node_manifest_${idx}`,
      layer: 0,
      kind: 'manifest',
      label: lm.path,
      subtitle: 'Root Manifest',
      filePath: lm.path,
      landmarkType: 'manifest',
      rationale: guide?.rationale || lm.description,
      evidence: guide?.evidence,
      evidenceSource: guide?.evidenceSource,
      x: 0,
      y: 0,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
  });

  // Layer 1: Workspaces (omitted on single-repo projects)
  const uniqueWorkspaces = Array.from(new Set(analysis.architecture.workspaces));
  const workspaceSlice = uniqueWorkspaces.slice(0, MAX_WORKSPACES);
  const workspaceOverflow = Math.max(0, uniqueWorkspaces.length - workspaceSlice.length);
  const workspaceNodes: ArchitectureGraphNode[] = workspaceSlice.map((ws, idx) => {
    const manifestPath = resolveWorkspaceManifest(ws, treePaths);
    return {
      id: `node_workspace_${idx}`,
      layer: 1,
      kind: 'workspace',
      label: ws,
      subtitle: analysis.architecture.monorepoTool
        ? `${analysis.architecture.monorepoTool} package`
        : 'Workspace package',
      filePath: manifestPath,
      landmarkType: manifestPath ? 'manifest' : undefined,
      rationale: manifestPath
        ? `Workspace package manifest at ${manifestPath}`
        : `Declared workspace target "${ws}"`,
      x: 0,
      y: 0,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
  });

  // Layer 2: Primary Runtime Entrypoints
  const uniqueEntrypoints = Array.from(new Set(analysis.architecture.primaryEntrypoints));
  const entrypointSlice = uniqueEntrypoints.slice(0, MAX_ENTRYPOINTS);
  const entrypointOverflow = Math.max(0, uniqueEntrypoints.length - entrypointSlice.length);
  const entrypointNodes: ArchitectureGraphNode[] = entrypointSlice.map((entryPath, idx) => {
    const guide = guidanceByPath.get(entryPath);
    const lm = landmarkByPath.get(entryPath);
    return {
      id: `node_entrypoint_${idx}`,
      layer: 2,
      kind: 'entrypoint',
      label: entryPath,
      subtitle: 'Primary Entrypoint',
      filePath: entryPath,
      landmarkType: 'entry',
      rationale: guide?.rationale || lm?.description || 'Primary runtime entrypoint',
      evidence: guide?.evidence,
      evidenceSource: guide?.evidenceSource,
      x: 0,
      y: 0,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
  });

  // Layer 3: Key Landmarks (non-duplicate) + Core Tech Stack
  const usedPaths = new Set<string>([
    ...manifestNodes.map((n) => n.filePath!).filter(Boolean),
    ...entrypointNodes.map((n) => n.filePath!).filter(Boolean),
  ]);

  const remainingLandmarks = analysis.architecture.keyLandmarks.filter(
    (lm) => !usedPaths.has(lm.path)
  );
  const landmarkSlice = remainingLandmarks.slice(0, MAX_LANDMARKS);
  const landmarkOverflow = Math.max(0, remainingLandmarks.length - landmarkSlice.length);
  const landmarkNodes: ArchitectureGraphNode[] = landmarkSlice.map((lm, idx) => {
    const guide = guidanceByPath.get(lm.path);
    return {
      id: `node_landmark_${idx}`,
      layer: 3,
      kind: 'landmark',
      label: lm.path,
      subtitle: lm.type.toUpperCase(),
      filePath: lm.path,
      landmarkType: lm.type,
      rationale: guide?.rationale || lm.description,
      evidence: guide?.evidence,
      evidenceSource: guide?.evidenceSource,
      x: 0,
      y: 0,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
  });

  const { selected: coreTech, overflow: techOverflow } = selectCoreTech(analysis.techStack);
  const techNodes: ArchitectureGraphNode[] = coreTech.map((tech, idx) => ({
    id: `node_tech_${idx}`,
    layer: 3,
    kind: 'tech',
    label: tech.version ? `${tech.name} v${tech.version}` : tech.name,
    subtitle: tech.category,
    evidence: tech.evidence,
    evidenceSource: 'manifest',
    x: 0,
    y: 0,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  }));

  const detailRowNodes = [...landmarkNodes, ...techNodes];

  // Assemble sequential non-empty visual rows so no empty gaps appear
  const rows: Array<{ nodes: ArchitectureGraphNode[]; gapAbove: number }> = [
    { nodes: [rootNode], gapAbove: 0 },
  ];
  if (manifestNodes.length > 0) {
    rows.push({ nodes: manifestNodes, gapAbove: ROOT_SUBROW_GAP });
  }
  if (workspaceNodes.length > 0) {
    rows.push({ nodes: workspaceNodes, gapAbove: ROW_GAP });
  }
  if (entrypointNodes.length > 0) {
    rows.push({ nodes: entrypointNodes, gapAbove: ROW_GAP });
  }
  if (detailRowNodes.length > 0) {
    rows.push({ nodes: detailRowNodes, gapAbove: ROW_GAP });
  }

  const maxCols = rows.reduce((max, row) => Math.max(max, row.nodes.length), 1);
  const maxRowWidth = maxCols * NODE_WIDTH + Math.max(0, maxCols - 1) * H_GAP;
  const width = Math.max(760, maxRowWidth + PADDING_X * 2);

  let currentY = PADDING_Y;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (r > 0) {
      currentY += NODE_HEIGHT + row.gapAbove;
    }
    const rowWidth = row.nodes.length * NODE_WIDTH + Math.max(0, row.nodes.length - 1) * H_GAP;
    const startX = (width - rowWidth) / 2;
    for (let c = 0; c < row.nodes.length; c++) {
      row.nodes[c].x = Math.round(startX + c * (NODE_WIDTH + H_GAP));
      row.nodes[c].y = Math.round(currentY);
    }
  }

  const height = Math.round(currentY + NODE_HEIGHT + PADDING_Y);
  const allNodes = rows.flatMap((r) => r.nodes);

  // Build deterministic directed edges
  const edges: ArchitectureGraphEdge[] = [];
  const primaryAnchor = manifestNodes[0] ?? rootNode;

  for (const manifest of manifestNodes) {
    edges.push({
      id: `edge_${rootNode.id}_${manifest.id}`,
      from: rootNode.id,
      to: manifest.id,
      relation: 'declares',
      path: buildCubicEdgePath(rootNode, manifest),
    });
  }

  for (const ws of workspaceNodes) {
    edges.push({
      id: `edge_${primaryAnchor.id}_${ws.id}`,
      from: primaryAnchor.id,
      to: ws.id,
      relation: 'contains',
      path: buildCubicEdgePath(primaryAnchor, ws),
    });
  }

  for (const entry of entrypointNodes) {
    const ownerWs = entry.filePath
      ? findOwningWorkspace(entry.filePath, workspaceNodes)
      : undefined;
    const source = ownerWs ?? primaryAnchor;
    edges.push({
      id: `edge_${source.id}_${entry.id}`,
      from: source.id,
      to: entry.id,
      relation: 'routes-to',
      path: buildCubicEdgePath(source, entry),
    });
  }

  for (const lm of landmarkNodes) {
    const ownerWs = lm.filePath ? findOwningWorkspace(lm.filePath, workspaceNodes) : undefined;
    const source = ownerWs ?? primaryAnchor;
    edges.push({
      id: `edge_${source.id}_${lm.id}`,
      from: source.id,
      to: lm.id,
      relation: 'contains',
      path: buildCubicEdgePath(source, lm),
    });
  }

  for (const tech of techNodes) {
    const matchingManifest = manifestNodes.find(
      (m) => m.filePath && tech.evidence?.includes(m.filePath)
    );
    const matchingWs = tech.evidence
      ? findOwningWorkspace(tech.evidence.split(/\s+/)[0] || '', workspaceNodes)
      : undefined;
    const source = matchingWs ?? matchingManifest ?? entrypointNodes[0] ?? primaryAnchor;
    edges.push({
      id: `edge_${source.id}_${tech.id}`,
      from: source.id,
      to: tech.id,
      relation: 'uses',
      path: buildCubicEdgePath(source, tech),
    });
  }

  return {
    repoFullName,
    commitSha: analysis.commitSha,
    isMonorepo: analysis.architecture.isMonorepo,
    monorepoTool: analysis.architecture.monorepoTool,
    nodes: allNodes,
    edges,
    width,
    height,
    overflow: {
      workspaces: workspaceOverflow,
      entrypoints: entrypointOverflow,
      landmarks: landmarkOverflow,
      tech: techOverflow,
    },
  };
}

export function sanitizeMermaidId(rawId: string, usedIds?: Set<string>): string {
  const base = rawId
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const safeStart = !base || /^[0-9]/.test(base) ? `n_${base || 'node'}` : base;

  if (!usedIds) return safeStart;

  let candidate = safeStart;
  let counter = 2;
  while (usedIds.has(candidate)) {
    candidate = `${safeStart}_${counter}`;
    counter++;
  }
  usedIds.add(candidate);
  return candidate;
}

export function escapeMermaidLabel(rawLabel: string): string {
  return rawLabel
    .replace(/\r?\n/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '#quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\[/g, '#91;')
    .replace(/\]/g, '#93;')
    .replace(/\{/g, '#123;')
    .replace(/\}/g, '#125;')
    .replace(/\|/g, '#124;')
    .replace(/`/g, "'");
}

export function serializeGraphToMermaid(graph: ArchitectureGraph): string {
  const usedIds = new Set<string>();
  const idMap = new Map<string, string>();
  for (const node of graph.nodes) {
    idMap.set(node.id, sanitizeMermaidId(node.id, usedIds));
  }

  const lines: string[] = ['flowchart TD'];

  const sections: Array<{ id: string; title: string; nodes: ArchitectureGraphNode[] }> = [
    {
      id: 'layer_root',
      title: 'Repository & Manifests',
      nodes: graph.nodes.filter((n) => n.layer === 0),
    },
    {
      id: 'layer_workspaces',
      title: 'Workspaces',
      nodes: graph.nodes.filter((n) => n.layer === 1),
    },
    {
      id: 'layer_entrypoints',
      title: 'Primary Entrypoints',
      nodes: graph.nodes.filter((n) => n.layer === 2),
    },
    {
      id: 'layer_details',
      title: 'Landmarks & Core Stack',
      nodes: graph.nodes.filter((n) => n.layer === 3),
    },
  ];

  for (const section of sections) {
    if (section.nodes.length === 0) continue;
    lines.push(`  subgraph ${section.id}["${escapeMermaidLabel(section.title)}"]`);
    for (const node of section.nodes) {
      const mId = idMap.get(node.id)!;
      const text = node.subtitle ? `${node.label} (${node.subtitle})` : node.label;
      lines.push(`    ${mId}["${escapeMermaidLabel(text)}"]`);
    }
    lines.push('  end');
  }

  for (const edge of graph.edges) {
    const fromId = idMap.get(edge.from);
    const toId = idMap.get(edge.to);
    if (!fromId || !toId) continue;
    lines.push(`  ${fromId} -->|${edge.relation}| ${toId}`);
  }

  return lines.join('\n');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SVG_NODE_STYLES: Record<
  GraphNodeKind,
  { fill: string; stroke: string; badgeFill: string; badgeText: string; badgeLabel: string }
> = {
  repo: {
    fill: '#0f172a',
    stroke: '#38bdf8',
    badgeFill: '#0c4a6e',
    badgeText: '#7dd3fc',
    badgeLabel: 'REPO',
  },
  manifest: {
    fill: '#131126',
    stroke: '#a855f7',
    badgeFill: '#3b0764',
    badgeText: '#d8b4fe',
    badgeLabel: 'MANIFEST',
  },
  workspace: {
    fill: '#111936',
    stroke: '#6366f1',
    badgeFill: '#1e1b4b',
    badgeText: '#a5b4fc',
    badgeLabel: 'WORKSPACE',
  },
  entrypoint: {
    fill: '#0c1b33',
    stroke: '#3b82f6',
    badgeFill: '#172554',
    badgeText: '#93c5fd',
    badgeLabel: 'ENTRYPOINT',
  },
  landmark: {
    fill: '#1a150b',
    stroke: '#f59e0b',
    badgeFill: '#451a03',
    badgeText: '#fcd34d',
    badgeLabel: 'LANDMARK',
  },
  tech: {
    fill: '#071d24',
    stroke: '#06b6d4',
    badgeFill: '#083344',
    badgeText: '#67e8f9',
    badgeLabel: 'STACK',
  },
};

export function serializeGraphToSvg(graph: ArchitectureGraph): string {
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${graph.width} ${graph.height}" width="${graph.width}" height="${graph.height}">`
  );
  parts.push('  <defs>');
  parts.push(
    '    <pattern id="bp-grid" width="28" height="28" patternUnits="userSpaceOnUse">' +
      '<path d="M 28 0 L 0 0 0 28" fill="none" stroke="#22d3ee" stroke-opacity="0.06" stroke-width="1" />' +
      '</pattern>'
  );
  parts.push(
    '    <marker id="bp-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
      '<path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#38bdf8" fill-opacity="0.7" />' +
      '</marker>'
  );
  parts.push('  </defs>');
  parts.push(`  <rect width="${graph.width}" height="${graph.height}" fill="#020617" />`);
  parts.push(`  <rect width="${graph.width}" height="${graph.height}" fill="url(#bp-grid)" />`);

  for (const edge of graph.edges) {
    parts.push(
      `  <path d="${edge.path}" fill="none" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.6" marker-end="url(#bp-arrow)" />`
    );
  }

  for (const node of graph.nodes) {
    const style = SVG_NODE_STYLES[node.kind];
    const displayLabel = truncateText(node.label, 24);
    const displaySub = node.subtitle ? truncateText(node.subtitle, 28) : '';

    parts.push(`  <g transform="translate(${node.x}, ${node.y})">`);
    parts.push(
      `    <rect width="${node.width}" height="${node.height}" rx="10" fill="${style.fill}" stroke="${style.stroke}" stroke-width="1.5" />`
    );
    parts.push(
      `    <rect x="10" y="9" width="70" height="15" rx="4" fill="${style.badgeFill}" />`
    );
    parts.push(
      `    <text x="15" y="19.5" fill="${style.badgeText}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9" font-weight="600">${escapeXml(
        style.badgeLabel
      )}</text>`
    );
    parts.push(
      `    <text x="10" y="40" fill="#f8fafc" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="600">${escapeXml(
        displayLabel
      )}</text>`
    );
    if (displaySub) {
      parts.push(
        `    <text x="10" y="55" fill="#94a3b8" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="10">${escapeXml(
          displaySub
        )}</text>`
      );
    }
    parts.push('  </g>');
  }

  parts.push('</svg>');
  return parts.join('\n');
}

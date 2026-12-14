import type { ArchitectureGraph, GraphNodeKind } from '@archlens/shared';

export type {
  GraphNodeKind,
  GraphEdgeRelation,
  ArchitectureGraphNode,
  ArchitectureGraphEdge,
  ArchitectureGraphOverflow,
  ArchitectureGraph,
} from '@archlens/shared';

export {
  buildArchitectureGraph,
  sanitizeMermaidId,
  escapeMermaidLabel,
  serializeGraphToMermaid,
} from '@archlens/shared';

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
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

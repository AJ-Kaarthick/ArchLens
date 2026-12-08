import { describe, it, expect } from 'vitest';
import type { AnalysisResult } from '@archlens/shared';
import {
  buildArchitectureGraph,
  sanitizeMermaidId,
  escapeMermaidLabel,
  serializeGraphToMermaid,
  serializeGraphToSvg,
} from './architectureGraph.ts';

function makeBaseAnalysis(overrides: Partial<AnalysisResult> = {}): AnalysisResult {
  return {
    repository: {
      id: '1',
      owner: 'acme',
      name: 'platform',
      url: 'https://github.com/acme/platform',
      defaultBranch: 'main',
      description: 'Modular monorepo platform',
      stars: 1200,
      forks: 150,
      primaryLanguage: 'TypeScript',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    commitSha: 'a'.repeat(40),
    techStack: [
      {
        category: 'framework',
        name: 'Fastify',
        version: '4.26.0',
        confidence: 'high',
        evidence: 'apps/api/package.json -> fastify',
      },
      {
        category: 'runtime',
        name: 'Node.js',
        version: '>=20',
        confidence: 'high',
        evidence: 'package.json -> engines.node',
      },
      {
        category: 'database',
        name: 'PostgreSQL',
        version: null,
        confidence: 'high',
        evidence: 'docker-compose.yml',
      },
    ],
    architecture: {
      isMonorepo: true,
      monorepoTool: 'pnpm workspaces',
      workspaces: ['apps/api', 'apps/web', 'packages/shared'],
      detectedPatterns: ['Monorepo Architecture', 'Layered Architecture'],
      primaryEntrypoints: ['apps/api/src/server.ts', 'apps/web/src/main.tsx'],
      keyLandmarks: [
        {
          path: 'package.json',
          name: 'package.json',
          type: 'manifest',
          description: 'Root workspace manifest',
        },
        {
          path: 'README.md',
          name: 'README.md',
          type: 'doc',
          description: 'Repository overview',
        },
        {
          path: 'docker-compose.yml',
          name: 'docker-compose.yml',
          type: 'config',
          description: 'Local container stack',
        },
      ],
      readingGuidance: [
        {
          step: 1,
          path: 'README.md',
          name: 'README.md',
          role: 'overview',
          rationale: 'Project overview documentation',
          evidence: 'README.md',
          evidenceSource: 'convention',
        },
        {
          step: 2,
          path: 'apps/api/src/server.ts',
          name: 'server.ts',
          role: 'entrypoint',
          rationale: 'Fastify server bootstrap',
          evidence: 'apps/api/package.json -> main',
          evidenceSource: 'manifest',
        },
      ],
    },
    metrics: {
      totalFiles: 50,
      totalBytes: 120000,
      languages: {
        TypeScript: { bytes: 100000, percentage: 83.3, fileCount: 40 },
      },
      categories: {
        source: { bytes: 100000, percentage: 83.3, fileCount: 40 },
      },
      largestFiles: [{ path: 'apps/api/src/server.ts', size: 12000 }],
    },
    tree: [
      {
        path: 'package.json',
        name: 'package.json',
        type: 'file',
        size: 1200,
        extension: '.json',
        category: 'config',
        isLandmark: true,
      },
      {
        path: 'apps/api/package.json',
        name: 'package.json',
        type: 'file',
        size: 900,
        extension: '.json',
        category: 'config',
        isLandmark: true,
      },
      {
        path: 'apps/api/src/server.ts',
        name: 'server.ts',
        type: 'file',
        size: 12000,
        extension: '.ts',
        category: 'source',
        isLandmark: true,
      },
    ],
    analyzedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('architectureGraph utilities', () => {
  it('builds a monorepo graph linking workspaces to matching entrypoints and preserving guidance', () => {
    const graph = buildArchitectureGraph(makeBaseAnalysis());

    const apiWs = graph.nodes.find((n) => n.kind === 'workspace' && n.label === 'apps/api');
    const webWs = graph.nodes.find((n) => n.kind === 'workspace' && n.label === 'apps/web');
    const apiEntry = graph.nodes.find(
      (n) => n.kind === 'entrypoint' && n.filePath === 'apps/api/src/server.ts'
    );
    const webEntry = graph.nodes.find(
      (n) => n.kind === 'entrypoint' && n.filePath === 'apps/web/src/main.tsx'
    );

    expect(apiWs).toBeDefined();
    expect(apiWs?.filePath).toBe('apps/api/package.json');
    expect(webWs).toBeDefined();
    expect(apiEntry).toBeDefined();
    expect(apiEntry?.evidence).toBe('apps/api/package.json -> main');
    expect(webEntry).toBeDefined();

    expect(
      graph.edges.some(
        (e) => e.from === apiWs!.id && e.to === apiEntry!.id && e.relation === 'routes-to'
      )
    ).toBe(true);
    expect(
      graph.edges.some(
        (e) => e.from === webWs!.id && e.to === webEntry!.id && e.relation === 'routes-to'
      )
    ).toBe(true);
    expect(graph.width).toBeGreaterThanOrEqual(760);
    expect(graph.height).toBeGreaterThan(200);
  });

  it('omits the workspace layer cleanly on single-package repositories without empty vertical gaps', () => {
    const singleRepo = makeBaseAnalysis({
      architecture: {
        isMonorepo: false,
        monorepoTool: null,
        workspaces: [],
        detectedPatterns: ['Layered Architecture'],
        primaryEntrypoints: ['src/index.ts'],
        keyLandmarks: [
          {
            path: 'package.json',
            name: 'package.json',
            type: 'manifest',
            description: 'Root manifest',
          },
          {
            path: 'README.md',
            name: 'README.md',
            type: 'doc',
            description: 'Overview',
          },
        ],
      },
    });

    const graph = buildArchitectureGraph(singleRepo);

    expect(graph.nodes.some((n) => n.layer === 1)).toBe(false);
    const manifestNode = graph.nodes.find((n) => n.kind === 'manifest')!;
    const entryNode = graph.nodes.find((n) => n.kind === 'entrypoint')!;
    expect(entryNode.y - (manifestNode.y + manifestNode.height)).toBeLessThanOrEqual(70);
    expect(
      graph.edges.some(
        (e) => e.from === manifestNode.id && e.to === entryNode.id && e.relation === 'routes-to'
      )
    ).toBe(true);
  });

  it('caps large repositories cleanly and reports overflow counts', () => {
    const largeRepo = makeBaseAnalysis({
      architecture: {
        isMonorepo: true,
        monorepoTool: 'pnpm workspaces',
        workspaces: Array.from({ length: 12 }, (_, i) => `packages/pkg-${i}`),
        detectedPatterns: ['Monorepo Architecture'],
        primaryEntrypoints: Array.from({ length: 10 }, (_, i) => `packages/pkg-${i}/index.ts`),
        keyLandmarks: [
          { path: 'package.json', name: 'package.json', type: 'manifest' },
          ...Array.from({ length: 9 }, (_, i) => ({
            path: `docs/guide-${i}.md`,
            name: `guide-${i}.md`,
            type: 'doc' as const,
          })),
        ],
      },
      techStack: Array.from({ length: 10 }, (_, i) => ({
        category: 'framework' as const,
        name: `Lib${i}`,
        version: '1.0.0',
        confidence: 'high' as const,
        evidence: 'package.json',
      })),
    });

    const graph = buildArchitectureGraph(largeRepo);

    expect(graph.nodes.length).toBeLessThanOrEqual(20);
    expect(graph.overflow).toEqual({
      workspaces: 7,
      entrypoints: 5,
      landmarks: 6,
      tech: 6,
    });
  });

  it('sanitizes Mermaid node IDs/labels with special characters and emits valid flowchart TD', () => {
    const used = new Set<string>();
    expect(sanitizeMermaidId('123-@scope/pkg.name', used)).toBe('n_123_scope_pkg_name');
    expect(sanitizeMermaidId('123-@scope/pkg.name', used)).toBe('n_123_scope_pkg_name_2');

    const escaped = escapeMermaidLabel('"@scope/pkg" [v1] {core} | <tag>\nline2');
    expect(escaped).not.toContain('"');
    expect(escaped).not.toContain('[');
    expect(escaped).not.toContain(']');
    expect(escaped).not.toContain('<');
    expect(escaped).not.toContain('|');
    expect(escaped).not.toContain('\n');

    const graph = buildArchitectureGraph(
      makeBaseAnalysis({
        architecture: {
          isMonorepo: true,
          monorepoTool: 'pnpm',
          workspaces: ['@acme/core-[v1]'],
          detectedPatterns: [],
          primaryEntrypoints: ['src/app.ts'],
          keyLandmarks: [{ path: 'package.json', name: 'package.json', type: 'manifest' }],
        },
      })
    );
    const mermaid = serializeGraphToMermaid(graph);

    expect(mermaid.startsWith('flowchart TD')).toBe(true);
    expect(mermaid).toContain('subgraph layer_root["Repository &amp; Manifests"]');
    expect(mermaid).toContain('subgraph layer_workspaces["Workspaces"]');
    expect(mermaid).toContain('-->|routes-to|');
  });

  it('exports a self-contained SVG with xmlns, viewBox, and #020617 dark blueprint background', () => {
    const graph = buildArchitectureGraph(makeBaseAnalysis());
    const svg = serializeGraphToSvg(graph);

    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain(`viewBox="0 0 ${graph.width} ${graph.height}"`);
    expect(svg).toContain('fill="#020617"');
    expect(svg).toContain('acme/platform');
    expect(svg.trim().endsWith('</svg>')).toBe(true);
  });
});

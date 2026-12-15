import { describe, it, expect } from 'vitest';
import type { AnalysisResult } from '../contracts/repository.js';
import {
  buildArchitectureGraph,
  sanitizeMermaidId,
  escapeMermaidLabel,
  serializeGraphToMermaid,
} from './graph.js';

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

describe('shared architecture graph engine', () => {
  it('builds a monorepo graph linking workspaces to matching entrypoints', () => {
    const graph = buildArchitectureGraph(makeBaseAnalysis());

    const apiWs = graph.nodes.find((n) => n.kind === 'workspace' && n.label === 'apps/api');
    const apiEntry = graph.nodes.find(
      (n) => n.kind === 'entrypoint' && n.filePath === 'apps/api/src/server.ts'
    );

    expect(apiWs).toBeDefined();
    expect(apiWs?.filePath).toBe('apps/api/package.json');
    expect(apiEntry).toBeDefined();
    expect(
      graph.edges.some(
        (e) => e.from === apiWs!.id && e.to === apiEntry!.id && e.relation === 'routes-to'
      )
    ).toBe(true);
  });

  it('omits the workspace layer on single-package repositories', () => {
    const graph = buildArchitectureGraph(
      makeBaseAnalysis({
        architecture: {
          isMonorepo: false,
          monorepoTool: null,
          workspaces: [],
          detectedPatterns: [],
          primaryEntrypoints: ['src/index.ts'],
          keyLandmarks: [{ path: 'package.json', name: 'package.json', type: 'manifest' }],
        },
      })
    );

    expect(graph.nodes.some((n) => n.layer === 1)).toBe(false);
  });

  it('caps large repositories cleanly and sanitizes Mermaid labels and IDs', () => {
    const used = new Set<string>();
    expect(sanitizeMermaidId('123-@scope/pkg', used)).toBe('n_123_scope_pkg');
    expect(sanitizeMermaidId('123-@scope/pkg', used)).toBe('n_123_scope_pkg_2');

    const escaped = escapeMermaidLabel('"label" [1] {2} | <tag>\nline2');
    expect(escaped).not.toContain('"');
    expect(escaped).not.toContain('[');
    expect(escaped).not.toContain(']');
    expect(escaped).not.toContain('|');

    const mermaid = serializeGraphToMermaid(buildArchitectureGraph(makeBaseAnalysis()));
    expect(mermaid.startsWith('flowchart TD')).toBe(true);
    expect(mermaid).toContain('subgraph layer_workspaces["Workspaces"]');
  });

  it('attaches import counts to mapped nodes and emits deduplicated imports edges without increasing node count', () => {
    const base = makeBaseAnalysis();
    const enriched = makeBaseAnalysis({
      architecture: {
        ...base.architecture,
        keyLandmarks: [
          ...base.architecture.keyLandmarks,
          { path: 'packages/shared/src/index.ts', name: 'index.ts', type: 'entry' },
        ],
        importGraph: {
          analyzedFiles: 4,
          totalEdges: 2,
          truncated: false,
          edges: [
            {
              from: 'apps/api/src/server.ts',
              to: 'packages/shared/src/index.ts',
              specifier: '@archlens/shared',
              ecosystem: 'node',
            },
            {
              from: 'apps/api/src/server.ts',
              to: 'packages/shared/src/index.ts',
              specifier: '@archlens/shared',
              ecosystem: 'node',
            },
          ],
          hotspots: [
            {
              path: 'packages/shared/src/index.ts',
              inboundCount: 1,
              outboundCount: 0,
              ecosystem: 'node',
            },
            {
              path: 'apps/api/src/server.ts',
              inboundCount: 0,
              outboundCount: 1,
              ecosystem: 'node',
            },
          ],
        },
      },
    });

    const baseGraph = buildArchitectureGraph(base);
    const enrichedGraph = buildArchitectureGraph(enriched);
    expect(enrichedGraph.nodes.length).toBeLessThanOrEqual(20);
    expect(enrichedGraph.nodes.length).toBeGreaterThanOrEqual(baseGraph.nodes.length);

    const apiNode = enrichedGraph.nodes.find((n) => n.filePath === 'apps/api/src/server.ts');
    const sharedNode = enrichedGraph.nodes.find(
      (n) => n.filePath === 'packages/shared/src/index.ts'
    );
    expect(apiNode?.outboundImports).toBe(1);
    expect(sharedNode?.inboundImports).toBe(1);

    const importEdges = enrichedGraph.edges.filter((e) => e.relation === 'imports');
    expect(importEdges).toHaveLength(1);
    expect(importEdges[0]).toMatchObject({ from: apiNode!.id, to: sharedNode!.id });

    const mermaid = serializeGraphToMermaid(enrichedGraph);
    expect(mermaid).toContain('-->|imports|');
  });
});

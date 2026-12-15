import { describe, expect, it } from 'vitest';
import type { AnalysisResult } from '../contracts/repository.js';
import { diffAnalyses } from './diff.js';

function makeAnalysis(overrides: Partial<AnalysisResult> = {}): AnalysisResult {
  return {
    repository: {
      id: '1',
      owner: 'acme',
      name: 'platform',
      url: 'https://github.com/acme/platform',
      defaultBranch: 'main',
      description: 'Platform repo',
      stars: 100,
      forks: 10,
      primaryLanguage: 'TypeScript',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    commitSha: 'a'.repeat(40),
    techStack: [
      { category: 'framework', name: 'Fastify', version: '4.26.0', confidence: 'high', evidence: 'package.json' },
      { category: 'database', name: 'Redis', version: '4.0.0', confidence: 'high', evidence: 'package.json' },
    ],
    architecture: {
      isMonorepo: true,
      monorepoTool: 'pnpm workspaces',
      workspaces: ['apps/api', 'packages/shared'],
      detectedPatterns: ['Monorepo Architecture'],
      primaryEntrypoints: ['apps/api/src/server.ts'],
      keyLandmarks: [
        { path: 'README.md', name: 'README.md', type: 'doc' },
        { path: 'package.json', name: 'package.json', type: 'manifest' },
      ],
    },
    metrics: {
      totalFiles: 10,
      totalBytes: 10000,
      languages: {
        TypeScript: { bytes: 8000, percentage: 80, fileCount: 8 },
        JSON: { bytes: 2000, percentage: 20, fileCount: 2 },
      },
      categories: {
        source: { bytes: 8000, percentage: 80, fileCount: 8 },
      },
      largestFiles: [],
    },
    tree: [
      { path: 'README.md', name: 'README.md', type: 'file', size: 500, extension: '.md', category: 'doc', isLandmark: true },
      { path: 'apps/api/src/server.ts', name: 'server.ts', type: 'file', size: 1200, extension: '.ts', category: 'source', isLandmark: true },
    ],
    analyzedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('diffAnalyses', () => {
  it('computes tech stack, topology, import hotspot, metric, and capped file tree deltas cleanly', () => {
    const base = makeAnalysis({
      architecture: {
        isMonorepo: true,
        monorepoTool: 'pnpm workspaces',
        workspaces: ['apps/api', 'packages/legacy'],
        detectedPatterns: ['Monorepo Architecture'],
        primaryEntrypoints: ['apps/api/src/server.ts'],
        keyLandmarks: [
          { path: 'README.md', name: 'README.md', type: 'doc' },
          { path: 'packages/legacy/index.ts', name: 'index.ts', type: 'entry' },
        ],
        importGraph: {
          analyzedFiles: 2,
          totalEdges: 1,
          truncated: false,
          edges: [
            {
              from: 'apps/api/src/server.ts',
              to: 'packages/legacy/index.ts',
              specifier: '@acme/legacy',
              ecosystem: 'node',
            },
          ],
          hotspots: [
            { path: 'packages/legacy/index.ts', inboundCount: 1, outboundCount: 0, ecosystem: 'node' },
          ],
        },
      },
    });

    const addedTreeFiles = Array.from({ length: 28 }, (_, i) => ({
      path: `apps/web/src/f-${String(i).padStart(2, '0')}.ts`,
      name: `f-${i}.ts`,
      type: 'file' as const,
      size: 200,
      extension: '.ts',
      category: 'source' as const,
      isLandmark: false,
    }));

    const head = makeAnalysis({
      commitSha: 'b'.repeat(40),
      analyzedAt: '2026-02-01T00:00:00Z',
      techStack: [
        { category: 'framework', name: 'Fastify', version: '5.0.0', confidence: 'high', evidence: 'package.json' },
        { category: 'database', name: 'Drizzle ORM', version: '0.30.10', confidence: 'high', evidence: 'package.json' },
      ],
      architecture: {
        isMonorepo: true,
        monorepoTool: 'pnpm workspaces',
        workspaces: ['apps/api', 'apps/web', 'packages/shared'],
        detectedPatterns: ['Monorepo Architecture', 'Component-Driven UI'],
        primaryEntrypoints: ['apps/api/src/server.ts', 'apps/web/src/main.tsx'],
        keyLandmarks: [
          { path: 'README.md', name: 'README.md', type: 'doc' },
          { path: 'apps/web/src/main.tsx', name: 'main.tsx', type: 'entry' },
        ],
        importGraph: {
          analyzedFiles: 4,
          totalEdges: 2,
          truncated: false,
          edges: [
            {
              from: 'apps/api/src/server.ts',
              to: 'packages/shared/src/index.ts',
              specifier: '@acme/shared',
              ecosystem: 'node',
            },
            {
              from: 'apps/web/src/main.tsx',
              to: 'packages/shared/src/index.ts',
              specifier: '@acme/shared',
              ecosystem: 'node',
            },
          ],
          hotspots: [
            { path: 'packages/shared/src/index.ts', inboundCount: 2, outboundCount: 0, ecosystem: 'node' },
          ],
        },
      },
      metrics: {
        totalFiles: 38,
        totalBytes: 24000,
        languages: {
          TypeScript: { bytes: 22000, percentage: 91.7, fileCount: 36 },
          JSON: { bytes: 2000, percentage: 8.3, fileCount: 2 },
        },
        categories: {
          source: { bytes: 22000, percentage: 91.7, fileCount: 36 },
        },
        largestFiles: [],
      },
      tree: [
        { path: 'apps/api/src/server.ts', name: 'server.ts', type: 'file', size: 1200, extension: '.ts', category: 'source', isLandmark: true },
        ...addedTreeFiles,
      ],
    });

    const diff = diffAnalyses(base, head);
    expect(diff.isSameCommit).toBe(false);
    expect(diff.techStack.added.map((t) => t.name)).toEqual(['Drizzle ORM']);
    expect(diff.techStack.removed.map((t) => t.name)).toEqual(['Redis']);
    expect(diff.techStack.versionChanged).toEqual([
      { name: 'Fastify', category: 'framework', fromVersion: '4.26.0', toVersion: '5.0.0' },
    ]);

    expect(diff.architecture.workspacesAdded).toEqual(['apps/web', 'packages/shared']);
    expect(diff.architecture.workspacesRemoved).toEqual(['packages/legacy']);
    expect(diff.architecture.patternsAdded).toEqual(['Component-Driven UI']);
    expect(diff.architecture.entrypointsAdded).toEqual(['apps/web/src/main.tsx']);
    expect(diff.architecture.landmarksAdded).toEqual(['apps/web/src/main.tsx']);
    expect(diff.architecture.landmarksRemoved).toEqual(['packages/legacy/index.ts']);

    expect(diff.architecture.importGraph.available).toBe(true);
    expect(diff.architecture.importGraph.edgeCountDelta).toBe(1);
    expect(diff.architecture.importGraph.addedEdges).toHaveLength(2);
    expect(diff.architecture.importGraph.removedEdges).toHaveLength(1);
    expect(diff.architecture.importGraph.hotspotDeltas[0]).toMatchObject({
      path: 'packages/shared/src/index.ts',
      inboundDelta: 2,
    });

    expect(diff.metrics.totalFilesDelta).toBe(28);
    expect(diff.metrics.totalBytesDelta).toBe(14000);
    expect(diff.metrics.languageDeltas).toEqual([
      {
        language: 'TypeScript',
        baseFiles: 8,
        headFiles: 36,
        fileDelta: 28,
        baseBytes: 8000,
        headBytes: 22000,
        byteDelta: 14000,
      },
    ]);

    expect(diff.files.addedCount).toBe(28);
    expect(diff.files.removedCount).toBe(1);
    expect(diff.files.addedSample).toHaveLength(25);
    expect(diff.files.removedSample).toEqual(['README.md']);
    expect(diff.files.truncated).toBe(true);
  });

  it('gracefully handles missing importGraph on legacy snapshots and identical commit comparisons', () => {
    const legacy = makeAnalysis();
    const same = makeAnalysis();
    const diff = diffAnalyses(legacy, same);

    expect(diff.isSameCommit).toBe(true);
    expect(diff.architecture.importGraph).toEqual({
      available: false,
      edgeCountDelta: 0,
      addedEdges: [],
      removedEdges: [],
      hotspotDeltas: [],
    });
    expect(diff.techStack).toEqual({ added: [], removed: [], versionChanged: [] });
    expect(diff.metrics).toEqual({ totalFilesDelta: 0, totalBytesDelta: 0, languageDeltas: [] });
    expect(diff.files).toEqual({
      addedCount: 0,
      removedCount: 0,
      addedSample: [],
      removedSample: [],
      truncated: false,
    });
  });
});

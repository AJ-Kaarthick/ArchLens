import { describe, it, expect } from 'vitest';
import type { AnalysisResult } from '../contracts/repository.js';
import { buildOnboardingBrief } from './onboarding-brief.js';

function makeAnalysis(overrides: Partial<AnalysisResult> = {}): AnalysisResult {
  return {
    repository: {
      id: '1',
      owner: 'acme',
      name: 'platform',
      url: 'https://github.com/acme/platform',
      defaultBranch: 'main',
      description: 'Deterministic architecture platform',
      stars: 100,
      forks: 20,
      primaryLanguage: 'TypeScript',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    commitSha: 'b'.repeat(40),
    techStack: [
      {
        category: 'framework',
        name: 'Fastify',
        version: '4.26.0',
        confidence: 'high',
        evidence: 'apps/api/package.json | fastify',
      },
    ],
    architecture: {
      isMonorepo: true,
      monorepoTool: 'pnpm',
      workspaces: ['apps/api', 'packages/shared'],
      detectedPatterns: ['Monorepo Architecture'],
      primaryEntrypoints: ['apps/api/src/server.ts'],
      keyLandmarks: [
        {
          path: 'package.json',
          name: 'package.json',
          type: 'manifest',
          description: 'Root manifest',
        },
      ],
      readingGuidance: [
        {
          step: 2,
          path: 'apps/api/src/server.ts',
          name: 'server.ts',
          role: 'entrypoint',
          rationale: 'Starts HTTP API',
          evidence: 'apps/api/package.json',
          evidenceSource: 'manifest',
        },
        {
          step: 1,
          path: 'README.md',
          name: 'README.md',
          role: 'overview',
          rationale: 'Project overview',
          evidence: 'README.md',
          evidenceSource: 'convention',
        },
      ],
    },
    metrics: {
      totalFiles: 25,
      totalBytes: 51200,
      languages: {
        TypeScript: { bytes: 45000, percentage: 87.9, fileCount: 20 },
      },
      categories: {
        source: { bytes: 45000, percentage: 87.9, fileCount: 20 },
      },
      largestFiles: [{ path: 'apps/api/src/server.ts', size: 12000 }],
    },
    tree: [],
    analyzedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('buildOnboardingBrief', () => {
  it('generates deterministic ARCHITECTURE.md sections with sorted reading order and Mermaid fence', () => {
    const md = buildOnboardingBrief(makeAnalysis());

    expect(md).toContain('# Architecture Brief: acme/platform');
    expect(md).toContain(`\`${'b'.repeat(40)}\``);
    expect(md).toContain('## Workspaces / Packages');
    expect(md).toContain('- `apps/api`');
    expect(md).toContain('## Start Here: Recommended Reading Order');
    expect(md.indexOf('1. `README.md`')).toBeLessThan(md.indexOf('2. `apps/api/src/server.ts`'));
    expect(md).toContain('## Primary Runtime Entrypoints');
    expect(md).toContain('## Key Landmarks');
    expect(md).toContain('| Technology | Category | Confidence | Evidence |');
    expect(md).toContain('apps/api/package.json \\| fastify');
    expect(md).toContain('## Structural Metrics');
    expect(md).toContain('50.0 KB');
    expect(md).toContain('```mermaid\nflowchart TD');
    expect(md.trim().endsWith('```')).toBe(true);
    expect(buildOnboardingBrief(makeAnalysis())).toBe(md);
  });

  it('omits workspaces section on single-repo projects and handles empty arrays gracefully', () => {
    const md = buildOnboardingBrief(
      makeAnalysis({
        commitSha: null,
        techStack: [],
        architecture: {
          isMonorepo: false,
          monorepoTool: null,
          workspaces: [],
          detectedPatterns: [],
          primaryEntrypoints: [],
          keyLandmarks: [],
          readingGuidance: [],
        },
        metrics: {
          totalFiles: 0,
          totalBytes: 0,
          languages: {},
          categories: {},
          largestFiles: [],
        },
      })
    );

    expect(md).not.toContain('## Workspaces / Packages');
    expect(md).toContain('_No reading guidance steps detected for this repository._');
    expect(md).toContain('_No primary runtime entrypoints detected._');
    expect(md).toContain('_No key landmarks detected._');
    expect(md).toContain('_No frameworks, runtimes, or build tools detected from manifests._');
    expect(md).toContain('0 B');
    expect(md).toContain('```mermaid\nflowchart TD');
  });

  it('uses singular 1 file grammar and renders Module Hotspots & Static Imports when present', () => {
    const base = makeAnalysis();
    const md = buildOnboardingBrief(
      makeAnalysis({
        architecture: {
          ...base.architecture,
          importGraph: {
            analyzedFiles: 3,
            totalEdges: 2,
            truncated: false,
            edges: [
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
                inboundCount: 2,
                outboundCount: 0,
                ecosystem: 'node',
              },
            ],
          },
        },
        metrics: {
          ...base.metrics,
          languages: {
            TypeScript: { bytes: 1000, percentage: 100, fileCount: 1 },
          },
        },
      })
    );

    expect(md).toContain('(100.0%, 1 file)');
    expect(md).not.toContain('1 files');
    expect(md).toContain('## Module Hotspots & Static Imports');
    expect(md).toContain('| `packages/shared/src/index.ts` | 2 | 0 | node |');
    expect(md).toContain('`apps/api/src/server.ts` -> `packages/shared/src/index.ts`');
  });
});

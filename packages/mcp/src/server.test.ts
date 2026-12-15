import { describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { AnalysisResult, LandmarkContent, SearchResponse } from '@archlens/shared';
import { ArchLensApiClient } from './client.js';
import { createArchLensMcpServer } from './server.js';

const MOCK_SHA = 'c'.repeat(40);

function makeAnalysis(): AnalysisResult {
  return {
    repository: {
      id: 'repo-1',
      owner: 'acme',
      name: 'platform',
      url: 'https://github.com/acme/platform',
      defaultBranch: 'main',
      description: 'Deterministic platform repo',
      stars: 250,
      forks: 40,
      primaryLanguage: 'TypeScript',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    commitSha: MOCK_SHA,
    techStack: [
      {
        category: 'framework',
        name: 'Fastify',
        version: '4.26.0',
        confidence: 'high',
        evidence: 'apps/api/package.json',
      },
    ],
    architecture: {
      isMonorepo: true,
      monorepoTool: 'pnpm',
      workspaces: ['apps/api', 'packages/shared'],
      detectedPatterns: ['Monorepo Architecture'],
      primaryEntrypoints: ['apps/api/src/server.ts'],
      keyLandmarks: [
        { path: 'package.json', name: 'package.json', type: 'manifest', description: 'Root manifest' },
      ],
      readingGuidance: [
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
      totalFiles: 20,
      totalBytes: 40960,
      languages: {
        TypeScript: { bytes: 38000, percentage: 92.8, fileCount: 18 },
      },
      categories: {
        source: { bytes: 38000, percentage: 92.8, fileCount: 18 },
      },
      largestFiles: [{ path: 'apps/api/src/server.ts', size: 8000 }],
    },
    tree: [],
    analyzedAt: '2026-01-01T00:00:00Z',
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function setupMcpPair(fetchFn: typeof fetch) {
  const client = new ArchLensApiClient({
    baseUrl: 'http://localhost:3000/',
    fetchFn,
  });
  const server = createArchLensMcpServer(client);
  const mcpClient = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)]);

  return {
    apiClient: client,
    mcpClient,
    close: async () => {
      await mcpClient.close();
      await server.close();
    },
  };
}

describe('ArchLens MCP Server', () => {
  it('registers all 10 deterministic tools', async () => {
    const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>();
    const { mcpClient, close } = await setupMcpPair(fetchMock);

    try {
      const { tools } = await mcpClient.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([
        'analyze_repository',
        'diff_architecture',
        'generate_onboarding_brief',
        'get_architecture_map',
        'get_capabilities',
        'get_import_hotspots',
        'get_latest_analysis',
        'list_recent_repositories',
        'peek_code',
        'search_repository',
      ]);
    } finally {
      await close();
    }
  });

  it('executes analyze_repository, get_latest_analysis, get_architecture_map, and generate_onboarding_brief', async () => {
    const analysis = makeAnalysis();
    const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(
      async (input, init) => {
      const url = String(input);
      if (url === 'http://localhost:3000/api/analyze' && init?.method === 'POST') {
        return jsonResponse(analysis);
      }
      if (url === 'http://localhost:3000/api/repositories/acme/platform/latest') {
        return jsonResponse(analysis);
      }
      return jsonResponse({ error: 'NotFound', message: 'Unexpected URL' }, 404);
    });

    const { mcpClient, close } = await setupMcpPair(fetchMock);

    try {
      const analyzeRes = await mcpClient.callTool({
        name: 'analyze_repository',
        arguments: { url: 'acme/platform' },
      });
      expect(analyzeRes.isError).not.toBe(true);
      const analyzeText = (analyzeRes.content as Array<{ text: string }>)[0].text;
      expect(analyzeText).toContain('Analyzed acme/platform');

      const latestRes = await mcpClient.callTool({
        name: 'get_latest_analysis',
        arguments: { owner: 'acme', repo: 'platform' },
      });
      expect(latestRes.isError).not.toBe(true);
      expect((latestRes.content as Array<{ text: string }>)[0].text).toContain(MOCK_SHA);

      const mermaidRes = await mcpClient.callTool({
        name: 'get_architecture_map',
        arguments: { owner: 'acme', repo: 'platform' },
      });
      expect((mermaidRes.content as Array<{ text: string }>)[0].text.startsWith('flowchart TD')).toBe(
        true
      );

      const jsonMapRes = await mcpClient.callTool({
        name: 'get_architecture_map',
        arguments: { owner: 'acme', repo: 'platform', format: 'json' },
      });
      const parsedGraph = JSON.parse((jsonMapRes.content as Array<{ text: string }>)[0].text);
      expect(parsedGraph.repoFullName).toBe('acme/platform');

      const briefRes = await mcpClient.callTool({
        name: 'generate_onboarding_brief',
        arguments: { owner: 'acme', repo: 'platform' },
      });
      const briefText = (briefRes.content as Array<{ text: string }>)[0].text;
      expect(briefText).toContain('# Architecture Brief: acme/platform');
      expect(briefText).toContain('```mermaid');
    } finally {
      await close();
    }
  });

  it('pins peek_code to latest commitSha when ref is omitted and preserves explicit ref', async () => {
    const analysis = makeAnalysis();
    const landmark: LandmarkContent = {
      path: 'apps/api/src/server.ts',
      name: 'server.ts',
      size: 120,
      content: 'export const start = () => {};',
      encoding: 'utf-8',
      isTruncated: false,
      ref: MOCK_SHA,
    };

    const requestedUrls: string[] = [];
    const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('/latest')) {
        return jsonResponse(analysis);
      }
      if (url.includes('/landmark-content')) {
        return jsonResponse(landmark);
      }
      return jsonResponse({ error: 'NotFound', message: 'Not found' }, 404);
    });

    const { mcpClient, close } = await setupMcpPair(fetchMock);

    try {
      const autoPinned = await mcpClient.callTool({
        name: 'peek_code',
        arguments: {
          owner: 'acme',
          repo: 'platform',
          path: 'apps/api/src/server.ts',
          mode: 'excerpt',
          startLine: 1,
          maxLines: 50,
        },
      });
      expect(autoPinned.isError).not.toBe(true);
      expect(requestedUrls[0]).toBe('http://localhost:3000/api/repositories/acme/platform/latest');
      expect(requestedUrls[1]).toContain(`ref=${MOCK_SHA}`);
      expect(requestedUrls[1]).toContain('mode=excerpt');
      expect(requestedUrls[1]).toContain('startLine=1');
      expect(requestedUrls[1]).toContain('maxLines=50');

      requestedUrls.length = 0;
      await mcpClient.callTool({
        name: 'peek_code',
        arguments: {
          owner: 'acme',
          repo: 'platform',
          path: 'README.md',
          ref: 'main',
        },
      });
      expect(requestedUrls).toEqual([
        'http://localhost:3000/api/repositories/acme/platform/landmark-content?path=README.md&ref=main',
      ]);
    } finally {
      await close();
    }
  });

  it('executes search_repository, list_recent_repositories, and get_capabilities', async () => {
    const searchResp: SearchResponse = {
      query: 'fastify server',
      results: [],
      totalMatches: 0,
      durationMs: 12,
      fallback: false,
      engine: 'chunk_lexical',
      mode: 'lexical',
    };

    const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(
      async (input, init) => {
      const url = String(input);
      if (url === 'http://localhost:3000/api/repositories/acme/platform/search' && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({
          query: 'fastify server',
          limit: 5,
          pathPrefix: 'apps/api',
          category: 'source',
          mode: 'lexical',
        });
        return jsonResponse(searchResp);
      }
      if (url === 'http://localhost:3000/api/repositories/recent?limit=3') {
        return jsonResponse([
          { owner: 'acme', name: 'platform', language: 'TypeScript', analyzedAt: '2026-01-01', stars: 250 },
        ]);
      }
      if (url === 'http://localhost:3000/api/capabilities') {
        return jsonResponse({ ai: false, execution: false, semanticIndex: false });
      }
      return jsonResponse({ error: 'NotFound', message: 'Not found' }, 404);
    });

    const { mcpClient, close } = await setupMcpPair(fetchMock);

    try {
      const searchRes = await mcpClient.callTool({
        name: 'search_repository',
        arguments: {
          owner: 'acme',
          repo: 'platform',
          query: 'fastify server',
          limit: 5,
          pathPrefix: 'apps/api',
          category: 'source',
          mode: 'lexical',
        },
      });
      expect(searchRes.isError).not.toBe(true);
      expect((searchRes.content as Array<{ text: string }>)[0].text).toContain('chunk_lexical');

      const recentRes = await mcpClient.callTool({
        name: 'list_recent_repositories',
        arguments: { limit: 3 },
      });
      expect((recentRes.content as Array<{ text: string }>)[0].text).toContain('acme');

      const capRes = await mcpClient.callTool({
        name: 'get_capabilities',
        arguments: {},
      });
      expect((capRes.content as Array<{ text: string }>)[0].text).toContain('"ai": false');
    } finally {
      await close();
    }
  });

  it('returns static import hotspots via get_import_hotspots and degrades cleanly on legacy snapshots', async () => {
    const legacyAnalysis = makeAnalysis();
    const enrichedAnalysis = makeAnalysis();
    enrichedAnalysis.architecture.importGraph = {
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
      ],
      hotspots: [
        {
          path: 'packages/shared/src/index.ts',
          inboundCount: 2,
          outboundCount: 0,
          ecosystem: 'node',
        },
      ],
    };

    const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(async (input) => {
      const url = String(input);
      if (url.includes('/acme/legacy/latest')) {
        return jsonResponse(legacyAnalysis);
      }
      return jsonResponse(enrichedAnalysis);
    });

    const { mcpClient, close } = await setupMcpPair(fetchMock);
    try {
      const enrichedRes = await mcpClient.callTool({
        name: 'get_import_hotspots',
        arguments: { owner: 'acme', repo: 'platform', limit: 5 },
      });
      const parsedEnriched = JSON.parse((enrichedRes.content as Array<{ text: string }>)[0].text);
      expect(parsedEnriched.totalEdges).toBe(2);
      expect(parsedEnriched.hotspots[0].path).toBe('packages/shared/src/index.ts');

      const legacyRes = await mcpClient.callTool({
        name: 'get_import_hotspots',
        arguments: { owner: 'acme', repo: 'legacy' },
      });
      const parsedLegacy = JSON.parse((legacyRes.content as Array<{ text: string }>)[0].text);
      expect(parsedLegacy.hotspots).toEqual([]);
      expect(parsedLegacy.note).toContain('predate v1.3');
    } finally {
      await close();
    }
  });

  it('returns structured isError tool results on 404 API errors and unreachable server', async () => {
    const notFoundFetch = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(async () =>
      jsonResponse(
        {
          error: 'NotFound',
          message: 'No analysis found.',
          isRateLimit: false,
          suggestedAction: 'Run POST /api/analyze first.',
        },
        404
      )
    );
    const { mcpClient: client404, close: close404 } = await setupMcpPair(notFoundFetch);

    try {
      const res = await client404.callTool({
        name: 'get_latest_analysis',
        arguments: { owner: 'acme', repo: 'missing' },
      });
      expect(res.isError).toBe(true);
      const text = (res.content as Array<{ text: string }>)[0].text;
      expect(text).toContain('NotFound');
      expect(text).toContain('HTTP 404');
      expect(text).toContain('Run POST /api/analyze first.');
    } finally {
      await close404();
    }

    const networkErrorFetch = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:3000');
    });
    const { mcpClient: clientDown, close: closeDown } = await setupMcpPair(networkErrorFetch);

    try {
      const res = await clientDown.callTool({
        name: 'get_capabilities',
        arguments: {},
      });
      expect(res.isError).toBe(true);
      const text = (res.content as Array<{ text: string }>)[0].text;
      expect(text).toContain('ApiUnreachable');
      expect(text).toContain('Unable to reach ArchLens API');
    } finally {
      await closeDown();
    }
  });

  it('supports ref on analyze_repository, diff_architecture tool, and listSnapshots/listJobs client methods', async () => {
    const analysis = makeAnalysis();
    const mockDiff = {
      repository: { owner: 'acme', name: 'platform' },
      base: { commitSha: 'a'.repeat(40), analyzedAt: '2026-01-01T00:00:00Z' },
      head: { commitSha: 'b'.repeat(40), analyzedAt: '2026-01-02T00:00:00Z' },
      isSameCommit: false,
      techStack: { added: [], removed: [], versionChanged: [] },
      architecture: {
        workspacesAdded: ['packages/mcp'],
        workspacesRemoved: [],
        patternsAdded: [],
        patternsRemoved: [],
        entrypointsAdded: [],
        entrypointsRemoved: [],
        landmarksAdded: [],
        landmarksRemoved: [],
        importGraph: {
          available: true,
          edgeCountDelta: 3,
          addedEdges: [],
          removedEdges: [],
          hotspotDeltas: [],
        },
      },
      metrics: { totalFilesDelta: 5, totalBytesDelta: 1024, languageDeltas: [] },
      files: {
        addedCount: 5,
        removedCount: 0,
        addedSample: ['packages/mcp/src/index.ts'],
        removedSample: [],
        truncated: false,
      },
    };

    const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(async (input, init) => {
      const url = String(input);
      if (url === 'http://localhost:3000/api/analyze' && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ owner: 'acme', repo: 'platform', ref: 'v1.2.0' });
        return jsonResponse(analysis);
      }
      if (url === 'http://localhost:3000/api/repositories/acme/platform/diff?base=aaaaaaa&head=bbbbbbb') {
        return jsonResponse(mockDiff);
      }
      if (url === 'http://localhost:3000/api/repositories/acme/platform/snapshots?limit=5') {
        return jsonResponse({
          snapshots: [
            {
              id: 1,
              commitSha: 'b'.repeat(40),
              analyzedAt: '2026-01-02T00:00:00Z',
              totalFiles: 25,
              totalBytes: 50000,
              primaryLanguage: 'TypeScript',
              techStackCount: 2,
              hasImportGraph: true,
            },
          ],
        });
      }
      if (url === 'http://localhost:3000/api/jobs?owner=acme&repo=platform&limit=5') {
        return jsonResponse({ jobs: [] });
      }
      return jsonResponse({ error: 'NotFound', message: 'Unexpected URL' }, 404);
    });

    const { apiClient, mcpClient, close } = await setupMcpPair(fetchMock);

    try {
      const analyzeRes = await mcpClient.callTool({
        name: 'analyze_repository',
        arguments: { owner: 'acme', repo: 'platform', ref: 'v1.2.0' },
      });
      expect(analyzeRes.isError).toBeFalsy();

      const diffRes = await mcpClient.callTool({
        name: 'diff_architecture',
        arguments: { owner: 'acme', repo: 'platform', base: 'aaaaaaa', head: 'bbbbbbb' },
      });
      expect(diffRes.isError).toBeFalsy();
      const diffText = (diffRes.content as Array<{ text: string }>)[0].text;
      expect(diffText).toContain('aaaaaaa -> bbbbbbb');
      expect(diffText).toContain('packages/mcp');

      const snapshots = await apiClient.listSnapshots('acme', 'platform', 5);
      expect(snapshots).toHaveLength(1);

      const jobs = await apiClient.listJobs({ owner: 'acme', repo: 'platform', limit: 5 });
      expect(jobs).toEqual([]);
    } finally {
      await close();
    }
  });

  it('forwards X-GitHub-Token header when githubToken is configured and omits it when unset', async () => {
    const analysis = makeAnalysis();
    const fetchWithToken = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(
      async () => jsonResponse(analysis)
    );
    const clientWithToken = new ArchLensApiClient({
      baseUrl: 'http://localhost:3000',
      githubToken: '  github_pat_mcp_session_token  ',
      fetchFn: fetchWithToken,
    });
    await clientWithToken.getLatestAnalysis('acme', 'private-repo');
    const sentInit = fetchWithToken.mock.calls[0][1];
    expect((sentInit?.headers as Record<string, string>)['X-GitHub-Token']).toBe(
      'github_pat_mcp_session_token'
    );

    const fetchWithoutToken = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>(
      async () => jsonResponse(analysis)
    );
    const clientWithoutToken = new ArchLensApiClient({
      baseUrl: 'http://localhost:3000',
      githubToken: '',
      fetchFn: fetchWithoutToken,
    });
    await clientWithoutToken.getLatestAnalysis('acme', 'public-repo');
    const publicInit = fetchWithoutToken.mock.calls[0][1];
    expect((publicInit?.headers as Record<string, string>)['X-GitHub-Token']).toBeUndefined();
  });
});

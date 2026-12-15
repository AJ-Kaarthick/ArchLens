import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ARCHLENS_VERSION,
  FileCategorySchema,
  buildArchitectureGraph,
  buildOnboardingBrief,
  serializeGraphToMermaid,
} from '@archlens/shared';
import { z } from 'zod';
import { ArchLensApiClient, ArchLensClientError } from './client.js';

function formatToolError(err: unknown): {
  isError: true;
  content: Array<{ type: 'text'; text: string }>;
} {
  if (err instanceof ArchLensClientError) {
    const parts = [
      `ArchLens API Error (${err.code}${err.status ? `, HTTP ${err.status}` : ''}): ${err.message}`,
    ];
    if (err.suggestedAction) {
      parts.push(`Suggested action: ${err.suggestedAction}`);
    }
    return {
      isError: true,
      content: [{ type: 'text', text: parts.join('\n') }],
    };
  }

  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text', text: `Error: ${message}` }],
  };
}

function textResult(text: string): { content: Array<{ type: 'text'; text: string }> } {
  return {
    content: [{ type: 'text', text }],
  };
}

export function createArchLensMcpServer(client: ArchLensApiClient): McpServer {
  const server = new McpServer({
    name: 'archlens-mcp',
    version: ARCHLENS_VERSION,
  });

  server.registerTool(
    'analyze_repository',
    {
      description:
        'Ingests and deterministically analyzes a public GitHub repository by URL or owner/repo (optionally targeting a specific branch, tag, or commit SHA via ref), returning tech stack, architecture landmarks, reading guidance, metrics, and file tree.',
      inputSchema: {
        url: z.string().min(1).optional().describe('GitHub repository URL or owner/repo string.'),
        owner: z.string().min(1).optional().describe('GitHub repository owner.'),
        repo: z.string().min(1).optional().describe('GitHub repository name.'),
        ref: z
          .string()
          .min(1)
          .optional()
          .describe('Optional git branch, tag, or commit SHA to analyze instead of HEAD.'),
      },
      annotations: { title: 'Analyze GitHub Repository' },
    },
    async ({ url, owner, repo, ref }) => {
      try {
        if (!url && !(owner && repo)) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: "ValidationError: Provide either 'url' or both 'owner' and 'repo'.",
              },
            ],
          };
        }

        const analysis = await client.analyzeRepository({ url, owner, repo, ref });
        const summary = [
          `Analyzed ${analysis.repository.owner}/${analysis.repository.name} (commit ${
            analysis.commitSha ?? 'unknown'
          })`,
          `Files: ${analysis.metrics.totalFiles}, Workspaces: ${analysis.architecture.workspaces.length}, Entrypoints: ${analysis.architecture.primaryEntrypoints.length}`,
          '',
          JSON.stringify(analysis, null, 2),
        ].join('\n');

        return textResult(summary);
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'get_latest_analysis',
    {
      description:
        'Fetches the latest stored deterministic AnalysisResult snapshot for a previously analyzed GitHub repository.',
      inputSchema: {
        owner: z.string().min(1).describe('GitHub repository owner.'),
        repo: z.string().min(1).describe('GitHub repository name.'),
      },
      annotations: { title: 'Get Latest Repository Analysis', readOnlyHint: true },
    },
    async ({ owner, repo }) => {
      try {
        const analysis = await client.getLatestAnalysis(owner, repo);
        return textResult(JSON.stringify(analysis, null, 2));
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'get_architecture_map',
    {
      description:
        'Builds a layered deterministic architecture diagram (Mermaid flowchart TD by default, or structured graph JSON) from the repository analysis.',
      inputSchema: {
        owner: z.string().min(1).describe('GitHub repository owner.'),
        repo: z.string().min(1).describe('GitHub repository name.'),
        format: z
          .enum(['mermaid', 'json'])
          .optional()
          .default('mermaid')
          .describe("Output format: 'mermaid' (default) or 'json'."),
      },
      annotations: { title: 'Get Deterministic Architecture Map', readOnlyHint: true },
    },
    async ({ owner, repo, format }) => {
      try {
        const analysis = await client.getLatestAnalysis(owner, repo);
        const graph = buildArchitectureGraph(analysis);
        if (format === 'json') {
          return textResult(JSON.stringify(graph, null, 2));
        }
        return textResult(serializeGraphToMermaid(graph));
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'generate_onboarding_brief',
    {
      description:
        'Generates a deterministic, copy-paste-ready ARCHITECTURE.md onboarding document from verified repository facts and Mermaid diagram serialization.',
      inputSchema: {
        owner: z.string().min(1).describe('GitHub repository owner.'),
        repo: z.string().min(1).describe('GitHub repository name.'),
      },
      annotations: { title: 'Generate ARCHITECTURE.md Onboarding Brief', readOnlyHint: true },
    },
    async ({ owner, repo }) => {
      try {
        const analysis = await client.getLatestAnalysis(owner, repo);
        return textResult(buildOnboardingBrief(analysis));
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'peek_code',
    {
      description:
        'Reads bounded full or line-excerpt file content from an analyzed repository. Automatically pins to the analyzed commitSha when ref is omitted.',
      inputSchema: {
        owner: z.string().min(1).describe('GitHub repository owner.'),
        repo: z.string().min(1).describe('GitHub repository name.'),
        path: z.string().min(1).describe('Repository-relative file path.'),
        ref: z.string().min(1).optional().describe('Optional branch, tag, or 40-char commit SHA.'),
        mode: z
          .enum(['excerpt', 'full'])
          .optional()
          .describe("Retrieval mode: 'excerpt' (bounded lines) or 'full'."),
        startLine: z.number().int().positive().optional().describe('1-based starting line.'),
        maxLines: z.number().int().positive().optional().describe('Maximum lines to return.'),
      },
      annotations: { title: 'Peek Commit-Pinned Repository File', readOnlyHint: true },
    },
    async ({ owner, repo, path, ref, mode, startLine, maxLines }) => {
      try {
        let resolvedRef = ref?.trim() || undefined;
        if (!resolvedRef) {
          const analysis = await client.getLatestAnalysis(owner, repo);
          resolvedRef = analysis.commitSha ?? undefined;
        }

        const content = await client.getLandmarkContent(owner, repo, {
          path,
          ref: resolvedRef,
          mode,
          startLine,
          maxLines,
        });
        return textResult(JSON.stringify(content, null, 2));
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'search_repository',
    {
      description:
        'Searches repository code chunks using lexical, semantic, or hybrid retrieval with optional category and pathPrefix filters.',
      inputSchema: {
        owner: z.string().min(1).describe('GitHub repository owner.'),
        repo: z.string().min(1).describe('GitHub repository name.'),
        query: z.string().min(2).max(300).describe('Search query string (2-300 characters).'),
        limit: z.number().int().min(1).max(20).optional().describe('Maximum results (1-20).'),
        pathPrefix: z.string().max(200).optional().describe('Filter matches by path prefix.'),
        category: FileCategorySchema.optional().describe('Filter matches by file category.'),
        mode: z
          .enum(['lexical', 'semantic', 'hybrid'])
          .optional()
          .describe("Search mode: 'lexical', 'semantic', or 'hybrid'."),
      },
      annotations: { title: 'Search Indexed Repository Code', readOnlyHint: true },
    },
    async ({ owner, repo, query, limit, pathPrefix, category, mode }) => {
      try {
        const result = await client.searchRepository(owner, repo, {
          query,
          limit,
          pathPrefix,
          category,
          mode,
        });
        return textResult(JSON.stringify(result, null, 2));
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'list_recent_repositories',
    {
      description: 'Lists repositories recently analyzed by the connected ArchLens API instance.',
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional().describe('Maximum entries to list.'),
      },
      annotations: { title: 'List Recently Analyzed Repositories', readOnlyHint: true },
    },
    async ({ limit }) => {
      try {
        const recents = await client.getRecentRepositories(limit);
        return textResult(JSON.stringify(recents, null, 2));
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'get_capabilities',
    {
      description:
        'Reports enabled optional capabilities (ai, execution, semanticIndex) on the connected ArchLens API instance.',
      annotations: { title: 'Get ArchLens Server Capabilities', readOnlyHint: true },
    },
    async () => {
      try {
        const capabilities = await client.getCapabilities();
        return textResult(JSON.stringify(capabilities, null, 2));
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'get_import_hotspots',
    {
      description:
        'Returns resolved static module import edges and hub hotspot rankings (inbound/outbound counts) from the repository analysis.',
      inputSchema: {
        owner: z.string().min(1).describe('GitHub repository owner.'),
        repo: z.string().min(1).describe('GitHub repository name.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Maximum hotspots to return (1-20, default 10).'),
      },
      annotations: { title: 'Get Module Import Hotspots', readOnlyHint: true },
    },
    async ({ owner, repo, limit }) => {
      try {
        const analysis = await client.getLatestAnalysis(owner, repo);
        const importGraph = analysis.architecture.importGraph;
        if (!importGraph) {
          return textResult(
            JSON.stringify(
              {
                repository: `${analysis.repository.owner}/${analysis.repository.name}`,
                commitSha: analysis.commitSha,
                analyzedFiles: 0,
                totalEdges: 0,
                truncated: false,
                hotspots: [],
                edges: [],
                note: 'No static import graph present on this cached snapshot (may predate v1.3 or contain no sampled source files). Run analyze_repository to refresh.',
              },
              null,
              2
            )
          );
        }

        const cap = limit ?? 10;
        return textResult(
          JSON.stringify(
            {
              repository: `${analysis.repository.owner}/${analysis.repository.name}`,
              commitSha: analysis.commitSha,
              analyzedFiles: importGraph.analyzedFiles,
              totalEdges: importGraph.totalEdges,
              truncated: importGraph.truncated,
              hotspots: importGraph.hotspots.slice(0, cap),
              edges: importGraph.edges,
            },
            null,
            2
          )
        );
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'diff_architecture',
    {
      description:
        'Computes a deterministic commit-to-commit architectural diff between two stored snapshots (full 40-char SHAs or unique >=7-char prefixes) including tech stack, workspaces, patterns, hotspots, metrics, and file sample deltas.',
      inputSchema: {
        owner: z.string().min(1).describe('GitHub repository owner.'),
        repo: z.string().min(1).describe('GitHub repository name.'),
        base: z.string().min(7).describe('Base commit SHA or >=7-char unique prefix.'),
        head: z.string().min(7).describe('Head commit SHA or >=7-char unique prefix.'),
      },
      annotations: { title: 'Diff Repository Architecture Snapshots', readOnlyHint: true },
    },
    async ({ owner, repo, base, head }) => {
      try {
        const diff = await client.diffArchitecture(owner, repo, base, head);
        const summary = [
          `Architecture diff for ${diff.repository.owner}/${diff.repository.name}: ${diff.base.commitSha.slice(0, 7)} -> ${diff.head.commitSha.slice(0, 7)}`,
          `Files delta: ${diff.metrics.totalFilesDelta >= 0 ? '+' : ''}${diff.metrics.totalFilesDelta} (+${diff.files.addedCount} / -${diff.files.removedCount})`,
          `Tech stack: +${diff.techStack.added.length} added, -${diff.techStack.removed.length} removed, ${diff.techStack.versionChanged.length} version changed`,
          '',
          JSON.stringify(diff, null, 2),
        ].join('\n');
        return textResult(summary);
      } catch (err: unknown) {
        return formatToolError(err);
      }
    }
  );

  return server;
}

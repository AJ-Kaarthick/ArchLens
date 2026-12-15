import { z } from 'zod';

export const GITHUB_REPO_REGEX =
  /^(?:https?:\/\/github\.com\/)?([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)(?:\.git)?(?:\/.*)?$/;

export function parseGitHubRepo(input: string): { owner: string; repo: string } | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  const sshMatch = trimmed.match(
    /^git@github\.com:([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git)?$/
  );
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const urlMatch = trimmed.match(
      /^https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/
    );
    if (urlMatch) {
      return { owner: urlMatch[1], repo: urlMatch[2] };
    }
    return null;
  }
  const clean = trimmed.replace(/^(?:www\.)?github\.com\//, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/, '');
    if (/^[a-zA-Z0-9_.-]+$/.test(owner) && /^[a-zA-Z0-9_.-]+$/.test(repo)) {
      return { owner, repo };
    }
  }
  return null;
}

export const RepoInputSchema = z
  .object({
    url: z.string().min(1, 'Repository identifier is required').optional(),
    owner: z.string().min(1).optional(),
    repo: z.string().min(1).optional(),
    ref: z.string().trim().min(1).max(200).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.owner && data.repo) {
      return;
    }
    if (data.url) {
      const parsed = parseGitHubRepo(data.url);
      if (parsed) return;
    }
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "Invalid GitHub repository URL or format. Use 'owner/repo' or 'https://github.com/owner/repo'",
    });
  })
  .transform((data): { owner: string; repo: string; ref?: string } => {
    const base =
      data.owner && data.repo
        ? { owner: data.owner, repo: data.repo }
        : (() => {
            const parsed = parseGitHubRepo(data.url!)!;
            return { owner: parsed.owner, repo: parsed.repo };
          })();
    return data.ref ? { ...base, ref: data.ref } : base;
  });

export type RepoInput = z.infer<typeof RepoInputSchema>;

export const RepositoryMetadataSchema = z.object({
  id: z.string(),
  owner: z.string(),
  name: z.string(),
  url: z.string().url(),
  defaultBranch: z.string(),
  description: z.string().nullable(),
  stars: z.number().int().nonnegative(),
  forks: z.number().int().nonnegative(),
  primaryLanguage: z.string().nullable(),
  isPrivate: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type RepositoryMetadata = z.infer<typeof RepositoryMetadataSchema>;

export const FileCategorySchema = z.enum([
  'source',
  'test',
  'config',
  'doc',
  'asset',
  'ci',
  'other',
]);

export type FileCategory = z.infer<typeof FileCategorySchema>;

export const FileTreeItemSchema = z.object({
  path: z.string(),
  name: z.string(),
  type: z.enum(['file', 'dir']),
  size: z.number().int().nonnegative(),
  extension: z.string(),
  category: FileCategorySchema,
  isLandmark: z.boolean(),
});

export type FileTreeItem = z.infer<typeof FileTreeItemSchema>;

export const TechCategorySchema = z.enum([
  'framework',
  'runtime',
  'build',
  'testing',
  'styling',
  'database',
  'ci',
  'language',
]);

export type TechCategory = z.infer<typeof TechCategorySchema>;

export const TechStackDetectionSchema = z.object({
  category: TechCategorySchema,
  name: z.string(),
  version: z.string().nullable(),
  confidence: z.enum(['high', 'medium']),
  evidence: z.string(),
});

export type TechStackDetection = z.infer<typeof TechStackDetectionSchema>;

export const LandmarkInfoSchema = z.object({
  path: z.string(),
  name: z.string(),
  type: z.enum(['doc', 'config', 'entry', 'manifest']),
  description: z.string().optional(),
});

export type LandmarkInfo = z.infer<typeof LandmarkInfoSchema>;

export const ReadingGuidanceRoleSchema = z.enum([
  'overview',
  'root-manifest',
  'entrypoint',
  'configuration',
  'key-package',
]);

export type ReadingGuidanceRole = z.infer<typeof ReadingGuidanceRoleSchema>;

export const ReadingGuidanceEvidenceSourceSchema = z.enum([
  'manifest',
  'structure',
  'convention',
]);

export type ReadingGuidanceEvidenceSource = z.infer<typeof ReadingGuidanceEvidenceSourceSchema>;

export const ReadingGuidanceItemSchema = z.object({
  step: z.number(),
  path: z.string(),
  name: z.string(),
  role: ReadingGuidanceRoleSchema,
  rationale: z.string(),
  evidence: z.string().optional(),
  evidenceSource: ReadingGuidanceEvidenceSourceSchema.optional(),
});

export type ReadingGuidanceItem = z.infer<typeof ReadingGuidanceItemSchema>;

export const LandmarkSelectionSchema = z.object({
  path: z.string(),
  name: z.string().optional(),
  type: z.enum(['doc', 'config', 'entry', 'manifest']).optional(),
  description: z.string().optional(),
  step: z.number().int().positive().optional(),
  role: z.string().optional(),
  rationale: z.string().optional(),
  evidence: z.string().optional(),
  evidenceSource: ReadingGuidanceEvidenceSourceSchema.optional(),
  highlightStartLine: z.number().int().positive().optional(),
  highlightEndLine: z.number().int().positive().optional(),
});

export type LandmarkSelection = z.infer<typeof LandmarkSelectionSchema>;

export const EcosystemIdSchema = z.enum(['node', 'python', 'go', 'rust']);
export type EcosystemId = z.infer<typeof EcosystemIdSchema>;

export const ModuleImportEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  specifier: z.string(),
  ecosystem: EcosystemIdSchema,
});

export type ModuleImportEdge = z.infer<typeof ModuleImportEdgeSchema>;

export const ModuleHotspotSchema = z.object({
  path: z.string(),
  inboundCount: z.number().int().nonnegative(),
  outboundCount: z.number().int().nonnegative(),
  ecosystem: EcosystemIdSchema,
});

export type ModuleHotspot = z.infer<typeof ModuleHotspotSchema>;

export const ImportGraphSummarySchema = z.object({
  analyzedFiles: z.number().int().nonnegative(),
  totalEdges: z.number().int().nonnegative(),
  truncated: z.boolean().default(false),
  edges: z.array(ModuleImportEdgeSchema),
  hotspots: z.array(ModuleHotspotSchema),
});

export type ImportGraphSummary = z.infer<typeof ImportGraphSummarySchema>;

export const ArchitectureOverviewSchema = z.object({
  isMonorepo: z.boolean(),
  monorepoTool: z.string().nullable(),
  workspaces: z.array(z.string()),
  detectedPatterns: z.array(z.string()),
  primaryEntrypoints: z.array(z.string()),
  keyLandmarks: z.array(LandmarkInfoSchema),
  readingGuidance: z.array(ReadingGuidanceItemSchema).optional(),
  importGraph: ImportGraphSummarySchema.optional(),
});

export type ArchitectureOverview = z.infer<typeof ArchitectureOverviewSchema>;

export const LanguageMetricSchema = z.object({
  bytes: z.number(),
  percentage: z.number(),
  fileCount: z.number(),
});

export const CategoryMetricSchema = z.object({
  bytes: z.number(),
  percentage: z.number(),
  fileCount: z.number(),
});

export const StructuralMetricsSchema = z.object({
  totalFiles: z.number(),
  totalBytes: z.number(),
  languages: z.record(LanguageMetricSchema),
  categories: z.record(CategoryMetricSchema),
  largestFiles: z.array(
    z.object({
      path: z.string(),
      size: z.number(),
    })
  ),
});

export type StructuralMetrics = z.infer<typeof StructuralMetricsSchema>;

export const AnalysisResultSchema = z.object({
  repository: RepositoryMetadataSchema,
  commitSha: z.string().nullable(),
  techStack: z.array(TechStackDetectionSchema),
  architecture: ArchitectureOverviewSchema,
  metrics: StructuralMetricsSchema,
  tree: z.array(FileTreeItemSchema),
  analyzedAt: z.string(),
});

export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;

export const LandmarkContentSchema = z.object({
  path: z.string(),
  name: z.string(),
  size: z.number().int().nonnegative(),
  content: z.string(),
  encoding: z.string().default('utf-8'),
  isTruncated: z.boolean().default(false),
  ref: z.string().optional(),
  startLine: z.number().int().nonnegative().optional(),
  endLine: z.number().int().nonnegative().optional(),
  totalLines: z.number().int().nonnegative().optional(),
  excerptTruncated: z.boolean().optional(),
  isBinary: z.boolean().optional(),
  language: z.string().nullable().optional(),
});

export type LandmarkContent = z.infer<typeof LandmarkContentSchema>;

export const ApiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  isRateLimit: z.boolean().default(false),
  suggestedAction: z.string().nullable().default(null),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;

export const RecentRepositorySchema = z.object({
  owner: z.string(),
  name: z.string(),
  language: z.string().nullable(),
  analyzedAt: z.string(),
  stars: z.number(),
});

export type RecentRepository = z.infer<typeof RecentRepositorySchema>;

export const AnalysisSnapshotSummarySchema = z.object({
  id: z.number().int().positive(),
  commitSha: z.string(),
  refLabel: z.string().nullable().optional(),
  analyzedAt: z.string(),
  totalFiles: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
  primaryLanguage: z.string().nullable(),
  techStackCount: z.number().int().nonnegative(),
  hasImportGraph: z.boolean(),
});

export type AnalysisSnapshotSummary = z.infer<typeof AnalysisSnapshotSummarySchema>;

export const TechStackVersionChangeSchema = z.object({
  name: z.string(),
  category: z.string(),
  fromVersion: z.string().nullable(),
  toVersion: z.string().nullable(),
});

export type TechStackVersionChange = z.infer<typeof TechStackVersionChangeSchema>;

export const HotspotDeltaSchema = z.object({
  path: z.string(),
  ecosystem: EcosystemIdSchema,
  baseInbound: z.number().int().nonnegative(),
  headInbound: z.number().int().nonnegative(),
  inboundDelta: z.number().int(),
  baseOutbound: z.number().int().nonnegative(),
  headOutbound: z.number().int().nonnegative(),
  outboundDelta: z.number().int(),
});

export type HotspotDelta = z.infer<typeof HotspotDeltaSchema>;

export const LanguageDeltaSchema = z.object({
  language: z.string(),
  baseFiles: z.number().int().nonnegative(),
  headFiles: z.number().int().nonnegative(),
  fileDelta: z.number().int(),
  baseBytes: z.number().int().nonnegative(),
  headBytes: z.number().int().nonnegative(),
  byteDelta: z.number().int(),
});

export type LanguageDelta = z.infer<typeof LanguageDeltaSchema>;

export const ArchitectureDiffSchema = z.object({
  repository: z.object({
    owner: z.string(),
    name: z.string(),
  }),
  base: z.object({
    commitSha: z.string(),
    refLabel: z.string().nullable().optional(),
    analyzedAt: z.string(),
  }),
  head: z.object({
    commitSha: z.string(),
    refLabel: z.string().nullable().optional(),
    analyzedAt: z.string(),
  }),
  isSameCommit: z.boolean(),
  techStack: z.object({
    added: z.array(TechStackDetectionSchema),
    removed: z.array(TechStackDetectionSchema),
    versionChanged: z.array(TechStackVersionChangeSchema),
  }),
  architecture: z.object({
    workspacesAdded: z.array(z.string()),
    workspacesRemoved: z.array(z.string()),
    patternsAdded: z.array(z.string()),
    patternsRemoved: z.array(z.string()),
    entrypointsAdded: z.array(z.string()),
    entrypointsRemoved: z.array(z.string()),
    landmarksAdded: z.array(z.string()),
    landmarksRemoved: z.array(z.string()),
    importGraph: z.object({
      available: z.boolean(),
      edgeCountDelta: z.number().int(),
      addedEdges: z.array(ModuleImportEdgeSchema),
      removedEdges: z.array(ModuleImportEdgeSchema),
      hotspotDeltas: z.array(HotspotDeltaSchema),
    }),
  }),
  metrics: z.object({
    totalFilesDelta: z.number().int(),
    totalBytesDelta: z.number().int(),
    languageDeltas: z.array(LanguageDeltaSchema),
  }),
  files: z.object({
    addedCount: z.number().int().nonnegative(),
    removedCount: z.number().int().nonnegative(),
    addedSample: z.array(z.string()),
    removedSample: z.array(z.string()),
    truncated: z.boolean(),
  }),
});

export type ArchitectureDiff = z.infer<typeof ArchitectureDiffSchema>;

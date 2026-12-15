import { z } from 'zod';

export const ServerCapabilitiesSchema = z.object({
  ai: z.boolean(),
  execution: z.boolean(),
  semanticIndex: z.boolean(),
});

export type ServerCapabilities = z.infer<typeof ServerCapabilitiesSchema>;

export const BackgroundJobStatusSchema = z.enum([
  'queued',
  'running',
  'completed',
  'failed',
  'interrupted',
]);

export type BackgroundJobStatus = z.infer<typeof BackgroundJobStatusSchema>;

export const BackgroundJobTypeSchema = z.enum(['semantic_index', 'ai_explanation']);

export type BackgroundJobType = z.infer<typeof BackgroundJobTypeSchema>;

export const BackgroundJobSchema = z.object({
  id: z.number().int().positive(),
  jobType: BackgroundJobTypeSchema,
  jobKey: z.string(),
  repositoryId: z.number().int().positive(),
  repositoryFullName: z.string().optional(),
  commitSha: z.string().nullable(),
  status: BackgroundJobStatusSchema,
  metadata: z.record(z.unknown()).nullable(),
  error: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  updatedAt: z.string(),
});

export type BackgroundJob = z.infer<typeof BackgroundJobSchema>;

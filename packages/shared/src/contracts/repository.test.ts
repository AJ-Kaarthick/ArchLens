import { describe, it, expect } from 'vitest';
import {
  parseGitHubRepo,
  RepoInputSchema,
  AnalysisResultSchema,
  LandmarkContentSchema,
  LandmarkSelectionSchema,
  ApiErrorSchema,
  ReadingGuidanceItemSchema,
} from './repository.js';

describe('Shared Contracts - repository', () => {
  describe('parseGitHubRepo', () => {
    it('parses owner/repo shorthand', () => {
      const res = parseGitHubRepo('facebook/react');
      expect(res).toEqual({ owner: 'facebook', repo: 'react' });
    });

    it('parses https github URLs', () => {
      const res = parseGitHubRepo('https://github.com/facebook/react');
      expect(res).toEqual({ owner: 'facebook', repo: 'react' });
    });

    it('parses https github URLs with .git suffix', () => {
      const res = parseGitHubRepo('https://github.com/facebook/react.git');
      expect(res).toEqual({ owner: 'facebook', repo: 'react' });
    });

    it('parses github.com/owner/repo without protocol', () => {
      const res = parseGitHubRepo('github.com/facebook/react');
      expect(res).toEqual({ owner: 'facebook', repo: 'react' });
    });

    it('parses ssh format', () => {
      const res = parseGitHubRepo('git@github.com:facebook/react.git');
      expect(res).toEqual({ owner: 'facebook', repo: 'react' });
    });

    it('handles trailing slash and subpaths', () => {
      const res = parseGitHubRepo('https://github.com/facebook/react/tree/main');
      expect(res).toEqual({ owner: 'facebook', repo: 'react' });
    });

    it('returns null for invalid inputs', () => {
      expect(parseGitHubRepo('')).toBeNull();
      expect(parseGitHubRepo('just-a-string')).toBeNull();
      expect(parseGitHubRepo('https://gitlab.com/foo/bar')).toBeNull();
    });
  });

  describe('RepoInputSchema', () => {
    it('transforms url input to owner and repo', () => {
      const result = RepoInputSchema.parse({ url: 'https://github.com/facebook/react' });
      expect(result).toEqual({ owner: 'facebook', repo: 'react' });
    });

    it('transforms owner and repo fields', () => {
      const result = RepoInputSchema.parse({ owner: 'facebook', repo: 'react' });
      expect(result).toEqual({ owner: 'facebook', repo: 'react' });
    });

    it('fails on invalid url', () => {
      expect(() => RepoInputSchema.parse({ url: 'invalid' })).toThrow();
    });
  });

  describe('AnalysisResultSchema', () => {
    it('validates valid analysis result object', () => {
      const validData = {
        repository: {
          id: '12345',
          owner: 'test-owner',
          name: 'test-repo',
          url: 'https://github.com/test-owner/test-repo',
          defaultBranch: 'main',
          description: 'A test repo',
          stars: 42,
          forks: 5,
          primaryLanguage: 'TypeScript',
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-02T00:00:00Z',
        },
        commitSha: 'abcdef1234567890',
        techStack: [
          {
            category: 'framework',
            name: 'React',
            version: '^18.2.0',
            confidence: 'high',
            evidence: 'package.json dependencies',
          },
        ],
        architecture: {
          isMonorepo: false,
          monorepoTool: null,
          workspaces: [],
          detectedPatterns: ['Client-Server'],
          primaryEntrypoints: ['src/index.ts'],
          keyLandmarks: [
            {
              path: 'README.md',
              name: 'README.md',
              type: 'doc',
            },
          ],
        },
        metrics: {
          totalFiles: 10,
          totalBytes: 5000,
          languages: {
            TypeScript: {
              bytes: 4000,
              percentage: 80,
              fileCount: 8,
            },
          },
          categories: {
            source: {
              bytes: 4000,
              percentage: 80,
              fileCount: 8,
            },
          },
          largestFiles: [
            {
              path: 'src/index.ts',
              size: 1500,
            },
          ],
        },
        tree: [
          {
            path: 'src/index.ts',
            name: 'index.ts',
            type: 'file',
            size: 1500,
            extension: '.ts',
            category: 'source',
            isLandmark: false,
          },
        ],
        analyzedAt: '2024-01-02T12:00:00Z',
      };

      const parsed = AnalysisResultSchema.parse(validData);
      expect(parsed.repository.name).toBe('test-repo');
      expect(parsed.techStack).toHaveLength(1);
    });
  });

  describe('LandmarkContentSchema', () => {
    it('validates legacy landmark content payload without optional excerpt fields', () => {
      const data = {
        path: 'README.md',
        name: 'README.md',
        size: 120,
        content: '# Test Project\n\nHello world',
        encoding: 'utf-8',
        isTruncated: false,
      };
      const parsed = LandmarkContentSchema.parse(data);
      expect(parsed.path).toBe('README.md');
      expect(parsed.content).toContain('# Test Project');
      expect(parsed.startLine).toBeUndefined();
      expect(parsed.excerptTruncated).toBeUndefined();
    });

    it('validates extended Code Peek landmark content payload with line bounds and ref', () => {
      const data = {
        path: 'apps/api/src/server.ts',
        name: 'server.ts',
        size: 8420,
        content: 'import Fastify from "fastify";',
        encoding: 'utf-8',
        isTruncated: false,
        ref: '237629f83e92b8e889dcd0ffd6be7c96966eb1a1',
        startLine: 1,
        endLine: 200,
        totalLines: 365,
        excerptTruncated: true,
        isBinary: false,
        language: 'typescript',
      };
      const parsed = LandmarkContentSchema.parse(data);
      expect(parsed.ref).toBe('237629f83e92b8e889dcd0ffd6be7c96966eb1a1');
      expect(parsed.startLine).toBe(1);
      expect(parsed.endLine).toBe(200);
      expect(parsed.totalLines).toBe(365);
      expect(parsed.excerptTruncated).toBe(true);
      expect(parsed.isBinary).toBe(false);
      expect(parsed.language).toBe('typescript');
    });
  });

  describe('LandmarkSelectionSchema', () => {
    it('validates selection context from Start Here and Semantic Search', () => {
      const startHereSelection = LandmarkSelectionSchema.parse({
        path: 'apps/api/src/server.ts',
        name: 'server.ts',
        type: 'entry',
        step: 3,
        role: 'entrypoint',
        rationale: 'Backend service bootstrapper.',
        evidence: 'Discovered in apps/api',
        evidenceSource: 'structure',
      });
      expect(startHereSelection.step).toBe(3);
      expect(startHereSelection.evidenceSource).toBe('structure');

      const searchSelection = LandmarkSelectionSchema.parse({
        path: 'apps/api/src/db/index.ts',
        highlightStartLine: 15,
        highlightEndLine: 45,
      });
      expect(searchSelection.highlightStartLine).toBe(15);
      expect(searchSelection.highlightEndLine).toBe(45);
    });
  });

  describe('ApiErrorSchema', () => {
    it('validates api error payload with default fields', () => {
      const parsed = ApiErrorSchema.parse({
        error: 'RateLimitExceeded',
        message: 'API rate limit reached',
      });
      expect(parsed.isRateLimit).toBe(false);
      expect(parsed.suggestedAction).toBeNull();
    });
  });

  describe('ReadingGuidanceItemSchema', () => {
    it('validates legacy reading guidance item without optional evidence fields', () => {
      const item = {
        step: 1,
        path: 'README.md',
        name: 'README.md',
        role: 'overview',
        rationale: 'Start here for repository intent.',
      };
      const parsed = ReadingGuidanceItemSchema.parse(item);
      expect(parsed.step).toBe(1);
      expect(parsed.role).toBe('overview');
      expect(parsed.evidence).toBeUndefined();
      expect(parsed.evidenceSource).toBeUndefined();
    });

    it('validates evidence-grounded reading guidance item with manifest evidence', () => {
      const item = {
        step: 2,
        path: 'package.json',
        name: 'package.json',
        role: 'root-manifest',
        rationale: 'Root package manifest declaring dependencies and scripts.',
        evidence: 'package.json declares name: archlens, 12 dependencies, and build script.',
        evidenceSource: 'manifest',
      };
      const parsed = ReadingGuidanceItemSchema.parse(item);
      expect(parsed.step).toBe(2);
      expect(parsed.evidence).toContain('package.json declares');
      expect(parsed.evidenceSource).toBe('manifest');
    });

    it('validates evidence-grounded item with structural or conventional evidence', () => {
      const structureItem = {
        step: 3,
        path: 'apps/api/src/server.ts',
        name: 'server.ts',
        role: 'entrypoint',
        rationale: 'Backend HTTP service bootstrapper.',
        evidence: 'Discovered in workspace apps/api as runtime bootstrapper.',
        evidenceSource: 'structure',
      };
      expect(ReadingGuidanceItemSchema.parse(structureItem).evidenceSource).toBe('structure');

      const conventionItem = {
        step: 4,
        path: 'cmd/server/main.go',
        name: 'main.go',
        role: 'entrypoint',
        rationale: 'Canonical Go service entrypoint.',
        evidence: 'Standard Go multi-application entrypoint convention.',
        evidenceSource: 'convention',
      };
      expect(ReadingGuidanceItemSchema.parse(conventionItem).evidenceSource).toBe('convention');
    });
  });
});

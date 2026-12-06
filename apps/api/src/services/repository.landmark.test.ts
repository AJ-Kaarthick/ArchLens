import { describe, it, expect, vi } from 'vitest';
import { RepositoryService } from './repository.service.js';
import type { GitHubService } from './github.service.js';
import {
  LandmarkValidationError,
  MAX_EXCERPT_BYTES,
  MAX_EXCERPT_LINES,
  parseExcerptParams,
  sliceLandmarkContent,
  validateGitRef,
  validateLandmarkPath,
  validateOwnerRepo,
} from './landmark-content.js';

describe('Landmark Content Validation, Commit Pinning & Bounded Slicing', () => {
  describe('validateOwnerRepo', () => {
    it('accepts valid GitHub owner and repo slugs', () => {
      expect(validateOwnerRepo('AJ-Kaarthick', 'ArchLens')).toEqual({
        owner: 'AJ-Kaarthick',
        repo: 'ArchLens',
      });
      expect(validateOwnerRepo('tiangolo', 'fastapi.git')).toEqual({
        owner: 'tiangolo',
        repo: 'fastapi',
      });
    });

    it('rejects invalid owner and repo slugs', () => {
      expect(() => validateOwnerRepo('../evil', 'repo')).toThrow(LandmarkValidationError);
      expect(() => validateOwnerRepo('owner', 'a/b')).toThrow(LandmarkValidationError);
      expect(() => validateOwnerRepo('', 'repo')).toThrow(LandmarkValidationError);
      expect(() => validateOwnerRepo('owner', '..')).toThrow(LandmarkValidationError);
    });
  });

  describe('validateLandmarkPath', () => {
    it('accepts valid relative paths including filenames containing ".."', () => {
      expect(validateLandmarkPath('README.md')).toBe('README.md');
      expect(validateLandmarkPath('apps/api/src/server.ts')).toBe('apps/api/src/server.ts');
      expect(validateLandmarkPath('src/a..b.ts')).toBe('src/a..b.ts');
    });

    it('rejects traversal, encoded traversal, backslashes, absolute paths, and null bytes', () => {
      const invalidPaths = [
        '../secret',
        'apps/../../secret',
        '%2e%2e/secret',
        '%252e%252e/secret',
        '/etc/passwd',
        'apps\\api\\server.ts',
        'apps//server.ts',
        './README.md',
        'file\0.ts',
        '',
      ];
      for (const p of invalidPaths) {
        expect(() => validateLandmarkPath(p)).toThrow(LandmarkValidationError);
      }
    });
  });

  describe('validateGitRef', () => {
    it('accepts valid commit SHAs and branch names', () => {
      expect(validateGitRef('237629f83e92b8e889dcd0ffd6be7c96966eb1a1')).toBe(
        '237629f83e92b8e889dcd0ffd6be7c96966eb1a1'
      );
      expect(validateGitRef('feat/code-peek')).toBe('feat/code-peek');
    });

    it('rejects unsafe git ref characters', () => {
      expect(() => validateGitRef('main..other')).toThrow(LandmarkValidationError);
      expect(() => validateGitRef('main@{0}')).toThrow(LandmarkValidationError);
      expect(() => validateGitRef('-flag')).toThrow(LandmarkValidationError);
      expect(() => validateGitRef('branch with space')).toThrow(LandmarkValidationError);
    });
  });

  describe('parseExcerptParams', () => {
    it('defaults to excerpt mode, startLine=1, maxLines=200 and caps excerpt maxLines at 400', () => {
      expect(parseExcerptParams({})).toEqual({ mode: 'excerpt', startLine: 1, maxLines: 200 });
      expect(parseExcerptParams({ mode: 'excerpt', startLine: '10', maxLines: '999' })).toEqual({
        mode: 'excerpt',
        startLine: 10,
        maxLines: MAX_EXCERPT_LINES,
      });
      expect(parseExcerptParams({ mode: 'full' })).toEqual({
        mode: 'full',
        startLine: 1,
        maxLines: 200,
      });
    });

    it('rejects invalid mode, startLine, or maxLines', () => {
      expect(() => parseExcerptParams({ mode: 'invalid' })).toThrow(LandmarkValidationError);
      expect(() => parseExcerptParams({ startLine: '0' })).toThrow(LandmarkValidationError);
      expect(() => parseExcerptParams({ startLine: '-5' })).toThrow(LandmarkValidationError);
      expect(() => parseExcerptParams({ maxLines: 'abc' })).toThrow(LandmarkValidationError);
    });
  });

  describe('sliceLandmarkContent', () => {
    it('slices default 200 lines and supports full mode', () => {
      const content = Array.from({ length: 450 }, (_, i) => `const line${i + 1} = ${i + 1};`).join(
        '\n'
      );
      const raw = {
        path: 'src/index.ts',
        name: 'index.ts',
        size: Buffer.byteLength(content, 'utf8'),
        content,
        encoding: 'utf-8',
        isTruncated: false,
      };

      const excerpt = sliceLandmarkContent(raw, {
        mode: 'excerpt',
        startLine: 1,
        maxLines: 200,
        ref: 'abc1234',
      });
      expect(excerpt.startLine).toBe(1);
      expect(excerpt.endLine).toBe(200);
      expect(excerpt.totalLines).toBe(450);
      expect(excerpt.excerptTruncated).toBe(true);
      expect(excerpt.ref).toBe('abc1234');
      expect(excerpt.language).toBe('typescript');
      expect(excerpt.content.split('\n')).toHaveLength(200);

      const full = sliceLandmarkContent(raw, {
        mode: 'full',
        startLine: 1,
        maxLines: 200,
        ref: 'abc1234',
      });
      expect(full.startLine).toBe(1);
      expect(full.endLine).toBe(450);
      expect(full.totalLines).toBe(450);
      expect(full.excerptTruncated).toBe(false);
    });

    it('enforces 32 KB character cap on minified single-line files', () => {
      const minified = 'x'.repeat(60 * 1024);
      const raw = {
        path: 'dist/bundle.js',
        name: 'bundle.js',
        size: minified.length,
        content: minified,
        encoding: 'utf-8',
        isTruncated: false,
      };

      const sliced = sliceLandmarkContent(raw, {
        mode: 'excerpt',
        startLine: 1,
        maxLines: 200,
      });

      expect(Buffer.byteLength(sliced.content, 'utf8')).toBeLessThanOrEqual(MAX_EXCERPT_BYTES);
      expect(sliced.startLine).toBe(1);
      expect(sliced.endLine).toBe(1);
      expect(sliced.totalLines).toBe(1);
      expect(sliced.excerptTruncated).toBe(true);
    });
  });

  describe('RepositoryService.getLandmarkContent', () => {
    it('pins to analyzed commitSha when ref is omitted and forwards explicit ref when provided', async () => {
      const getFileContentSpy = vi.fn().mockResolvedValue({
        path: 'apps/api/src/server.ts',
        name: 'server.ts',
        size: 100,
        content: 'const app = true;\nexport default app;',
        encoding: 'utf-8',
        isTruncated: false,
      });

      const mockGh = {
        getFileContent: getFileContentSpy,
        getRepositoryMetadata: vi.fn(),
      } as unknown as GitHubService;

      const service = new RepositoryService(mockGh);
      vi.spyOn(service, 'getLatestAnalysisWithRecord').mockResolvedValue({
        analysisId: 1,
        repositoryId: 1,
        analysis: {
          commitSha: 'deadbeef1234567890',
        } as any,
      });

      // 1. Omitted ref -> resolves analyzed commitSha
      const resPinned = await service.getLandmarkContent(
        'AJ-Kaarthick',
        'ArchLens',
        'apps/api/src/server.ts'
      );
      expect(getFileContentSpy).toHaveBeenCalledWith(
        'AJ-Kaarthick',
        'ArchLens',
        'apps/api/src/server.ts',
        'deadbeef1234567890'
      );
      expect(resPinned.ref).toBe('deadbeef1234567890');
      expect(resPinned.language).toBe('typescript');
      expect(resPinned.totalLines).toBe(2);
      expect(resPinned.excerptTruncated).toBe(false);

      // 2. Explicit ref -> preserves explicit ref
      getFileContentSpy.mockClear();
      const resExplicit = await service.getLandmarkContent(
        'AJ-Kaarthick',
        'ArchLens',
        'apps/api/src/server.ts',
        'cafebabe9999999999'
      );
      expect(getFileContentSpy).toHaveBeenCalledWith(
        'AJ-Kaarthick',
        'ArchLens',
        'apps/api/src/server.ts',
        'cafebabe9999999999'
      );
      expect(resExplicit.ref).toBe('cafebabe9999999999');
    });
  });
});

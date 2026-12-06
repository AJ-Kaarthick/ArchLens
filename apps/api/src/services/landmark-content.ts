import path from 'node:path';
import type { LandmarkContent } from '@archlens/shared';

export const MAX_EXCERPT_LINES = 400;
export const DEFAULT_EXCERPT_LINES = 200;
export const MAX_EXCERPT_BYTES = 32 * 1024; // 32 KB

export type LandmarkMode = 'excerpt' | 'full';

export interface ExcerptOptions {
  mode: LandmarkMode;
  startLine: number;
  maxLines: number;
  ref?: string;
}

export class LandmarkValidationError extends Error {
  readonly statusCode = 400;
  readonly suggestedAction: string | null;

  constructor(message: string, suggestedAction: string | null = null) {
    super(message);
    this.name = 'LandmarkValidationError';
    this.suggestedAction = suggestedAction;
  }
}

const SLUG_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/;
const GIT_REF_REGEX = /^[a-zA-Z0-9._/-]{1,256}$/;

/**
 * Validates GitHub repository owner and name path parameters.
 */
export function validateOwnerRepo(
  rawOwner: string,
  rawRepo: string
): { owner: string; repo: string } {
  const owner = typeof rawOwner === 'string' ? rawOwner.trim() : '';
  const repo = typeof rawRepo === 'string' ? rawRepo.trim().replace(/\.git$/, '') : '';

  if (
    !owner ||
    owner === '.' ||
    owner === '..' ||
    owner.includes('..') ||
    !SLUG_REGEX.test(owner)
  ) {
    throw new LandmarkValidationError(
      'Invalid repository owner identifier.',
      "Provide a valid GitHub owner name (e.g. 'facebook')."
    );
  }

  if (
    !repo ||
    repo === '.' ||
    repo === '..' ||
    repo.includes('..') ||
    !SLUG_REGEX.test(repo)
  ) {
    throw new LandmarkValidationError(
      'Invalid repository name identifier.',
      "Provide a valid GitHub repository name (e.g. 'react')."
    );
  }

  return { owner, repo };
}

function checkRawAndDecodedPath(candidate: string): void {
  if (!candidate || candidate.includes('\0')) {
    throw new LandmarkValidationError(
      'Invalid path: null bytes and empty paths are not allowed.'
    );
  }
  if (candidate.includes('\\')) {
    throw new LandmarkValidationError(
      'Invalid path: backslashes are not allowed.'
    );
  }
  if (candidate.startsWith('/')) {
    throw new LandmarkValidationError(
      'Invalid path: absolute paths are not allowed.'
    );
  }
  const segments = candidate.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') {
      throw new LandmarkValidationError(
        'Invalid path: directory traversal and empty path segments are not allowed.'
      );
    }
  }
}

/**
 * Validates and normalizes a repository file path on decoded segments.
 * Rejects null bytes, backslashes, absolute paths, empty segments, '.' and '..' (including URI-encoded).
 * Allows legitimate filenames containing '..' inside a filename (e.g., 'a..b.ts').
 */
export function validateLandmarkPath(rawPath: string): string {
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    throw new LandmarkValidationError(
      "Query parameter 'path' is required.",
      'Provide a valid relative file path within the repository.'
    );
  }

  checkRawAndDecodedPath(rawPath);

  if (rawPath.includes('%')) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      throw new LandmarkValidationError('Invalid path: malformed URI encoding.');
    }
    checkRawAndDecodedPath(decoded);
    if (decoded.includes('%')) {
      let doubleDecoded: string | null = null;
      try {
        doubleDecoded = decodeURIComponent(decoded);
      } catch {
        // Ignore literal '%' that is not valid percent-encoding
      }
      if (doubleDecoded !== null) {
        checkRawAndDecodedPath(doubleDecoded);
      }
    }
  }

  return rawPath;
}

/**
 * Validates an optional Git commit SHA or branch/tag ref.
 */
export function validateGitRef(rawRef: string): string {
  if (typeof rawRef !== 'string') {
    throw new LandmarkValidationError('Invalid ref parameter.');
  }
  const ref = rawRef.trim();
  if (
    !ref ||
    ref.length > 256 ||
    !GIT_REF_REGEX.test(ref) ||
    ref.includes('..') ||
    ref.includes('@{') ||
    ref.startsWith('/') ||
    ref.endsWith('/') ||
    ref.startsWith('-') ||
    ref.endsWith('.lock') ||
    ref.includes('//')
  ) {
    throw new LandmarkValidationError(
      'Invalid git ref format.',
      'Provide a valid commit SHA or branch reference.'
    );
  }
  return ref;
}

function parsePositiveIntStrict(raw: string, fieldName: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new LandmarkValidationError(
      `Invalid '${fieldName}' parameter: expected a positive integer.`
    );
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new LandmarkValidationError(
      `Invalid '${fieldName}' parameter: must be >= 1.`
    );
  }
  return parsed;
}

/**
 * Parses and validates bounded excerpt query parameters.
 */
export function parseExcerptParams(query: {
  mode?: string;
  startLine?: string;
  maxLines?: string;
}): { mode: LandmarkMode; startLine: number; maxLines: number } {
  let mode: LandmarkMode = 'excerpt';
  if (query.mode !== undefined && query.mode !== '') {
    if (query.mode !== 'excerpt' && query.mode !== 'full') {
      throw new LandmarkValidationError(
        "Invalid 'mode' parameter: expected 'excerpt' or 'full'."
      );
    }
    mode = query.mode;
  }

  const startLine =
    query.startLine !== undefined && query.startLine !== ''
      ? parsePositiveIntStrict(query.startLine, 'startLine')
      : 1;

  let maxLines = DEFAULT_EXCERPT_LINES;
  if (query.maxLines !== undefined && query.maxLines !== '') {
    maxLines = parsePositiveIntStrict(query.maxLines, 'maxLines');
  }
  if (mode === 'excerpt') {
    maxLines = Math.min(maxLines, MAX_EXCERPT_LINES);
  }

  return { mode, startLine, maxLines };
}

/**
 * Detects normalized language identifier from a repository file path.
 */
export function detectLanguageFromPath(filePath: string): string | null {
  const base = path.posix.basename(filePath).toLowerCase();
  if (base === 'dockerfile' || base.startsWith('dockerfile.') || base.endsWith('.dockerfile')) {
    return 'dockerfile';
  }

  const dotIdx = base.lastIndexOf('.');
  if (dotIdx === -1) return null;
  const ext = base.slice(dotIdx + 1);

  switch (ext) {
    case 'ts':
    case 'tsx':
    case 'mts':
    case 'cts':
      return 'typescript';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'json':
    case 'jsonc':
      return 'json';
    case 'yml':
    case 'yaml':
      return 'yaml';
    case 'toml':
      return 'toml';
    case 'py':
    case 'pyw':
      return 'python';
    case 'go':
      return 'go';
    case 'rs':
      return 'rust';
    case 'sql':
      return 'sql';
    case 'css':
    case 'scss':
    case 'less':
      return 'css';
    case 'html':
    case 'htm':
      return 'html';
    case 'md':
    case 'markdown':
    case 'mdx':
      return 'markdown';
    default:
      return null;
  }
}

/**
 * Truncates a single string safely to at most maxBytes UTF-8 bytes without splitting surrogate pairs.
 */
function truncateUtf8ToBytes(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
    return text;
  }
  let end = Math.min(text.length, maxBytes);
  while (end > 0 && Buffer.byteLength(text.slice(0, end), 'utf8') > maxBytes) {
    end = Math.floor(end * 0.9);
  }
  // Step forward cleanly up to limit
  while (end < text.length && Buffer.byteLength(text.slice(0, end + 1), 'utf8') <= maxBytes) {
    end++;
  }
  // Avoid trailing lone high surrogate
  if (end > 0) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end--;
    }
  }
  return text.slice(0, end);
}

/**
 * Applies bounded line/character slicing and metadata enrichment to fetched LandmarkContent.
 */
export function sliceLandmarkContent(
  raw: LandmarkContent,
  options: ExcerptOptions
): LandmarkContent {
  const language = raw.language !== undefined ? raw.language : detectLanguageFromPath(raw.path);
  const resolvedRef = options.ref ?? raw.ref;

  if (raw.isTruncated) {
    return {
      ...raw,
      ...(resolvedRef ? { ref: resolvedRef } : {}),
      isBinary: raw.isBinary ?? false,
      language,
      excerptTruncated: false,
    };
  }

  if (raw.content.length === 0) {
    return {
      ...raw,
      ...(resolvedRef ? { ref: resolvedRef } : {}),
      startLine: 1,
      endLine: 0,
      totalLines: 0,
      excerptTruncated: false,
      isBinary: false,
      language,
    };
  }

  const lines = raw.content.split('\n');
  const totalLines = lines.length;

  if (options.mode === 'full') {
    return {
      ...raw,
      ...(resolvedRef ? { ref: resolvedRef } : {}),
      startLine: 1,
      endLine: totalLines,
      totalLines,
      excerptTruncated: false,
      isBinary: false,
      language,
    };
  }

  const startLine = Math.max(1, Math.min(options.startLine, totalLines));
  const effectiveMaxLines = Math.min(Math.max(1, options.maxLines), MAX_EXCERPT_LINES);
  const maxEndLine = Math.min(totalLines, startLine + effectiveMaxLines - 1);

  const selectedLines: string[] = [];
  let accumulatedBytes = 0;
  let actualEndLine = startLine;
  let hitByteCap = false;

  for (let lineNum = startLine; lineNum <= maxEndLine; lineNum++) {
    const lineText = lines[lineNum - 1];
    const separatorBytes = selectedLines.length > 0 ? 1 : 0; // '\n'
    const lineBytes = Buffer.byteLength(lineText, 'utf8');

    if (selectedLines.length === 0 && lineBytes > MAX_EXCERPT_BYTES) {
      selectedLines.push(truncateUtf8ToBytes(lineText, MAX_EXCERPT_BYTES));
      actualEndLine = lineNum;
      hitByteCap = true;
      break;
    }

    if (accumulatedBytes + separatorBytes + lineBytes > MAX_EXCERPT_BYTES) {
      hitByteCap = true;
      break;
    }

    selectedLines.push(lineText);
    accumulatedBytes += separatorBytes + lineBytes;
    actualEndLine = lineNum;
  }

  const excerptTruncated = hitByteCap || startLine > 1 || actualEndLine < totalLines;

  return {
    ...raw,
    content: selectedLines.join('\n'),
    ...(resolvedRef ? { ref: resolvedRef } : {}),
    startLine,
    endLine: actualEndLine,
    totalLines,
    excerptTruncated,
    isBinary: false,
    language,
  };
}

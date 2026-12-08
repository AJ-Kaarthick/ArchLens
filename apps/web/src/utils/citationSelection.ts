import type { EvidenceCitation, LandmarkSelection } from '@archlens/shared';

const LINE_SUFFIX_RE = /^(.*?)(?::(\d+)(?:-(\d+))?|#L(\d+)(?:-L?(\d+))?)$/i;

/**
 * Parses a citation reference such as `src/app.ts:42`, `src/app.ts:42-68`,
 * `src/app.ts#L42`, or `src/app.ts#L42-L68` into a clean repo path and optional
 * 1-based inclusive line highlight bounds.
 */
export function parseCitationReference(reference: string): {
  path: string;
  highlightStartLine?: number;
  highlightEndLine?: number;
} {
  const trimmed = reference.trim();
  const match = LINE_SUFFIX_RE.exec(trimmed);
  if (!match) {
    return { path: trimmed };
  }

  const basePath = (match[1] ?? '').trim();
  if (!basePath) {
    return { path: trimmed };
  }

  const rawStart = match[2] ?? match[4];
  const rawEnd = match[3] ?? match[5];
  if (!rawStart) {
    return { path: basePath };
  }

  let start = Number.parseInt(rawStart, 10);
  let end = rawEnd ? Number.parseInt(rawEnd, 10) : start;

  if (!Number.isFinite(start) || start < 1) {
    return { path: basePath };
  }
  if (!Number.isFinite(end) || end < 1) {
    end = start;
  }
  if (start > end) {
    [start, end] = [end, start];
  }

  return {
    path: basePath,
    highlightStartLine: start,
    highlightEndLine: end,
  };
}

function mapCitationType(
  citationType: EvidenceCitation['type'],
  path: string
): LandmarkSelection['type'] {
  if (citationType === 'manifest') {
    return 'manifest';
  }
  if (citationType === 'entrypoint') {
    return 'entry';
  }
  if (citationType === 'file') {
    const lower = path.toLowerCase();
    if (lower.endsWith('.md') || lower.endsWith('.mdx')) {
      return 'doc';
    }
    if (
      lower.endsWith('.json') ||
      lower.endsWith('.yaml') ||
      lower.endsWith('.yml') ||
      lower.endsWith('.toml')
    ) {
      return 'config';
    }
  }
  return undefined;
}

/**
 * Converts an AI evidence citation into a rich `LandmarkSelection` so
 * in-app Code Peek preserves context, line highlights, and citation metadata.
 */
export function buildSelectionFromCitation(citation: EvidenceCitation): LandmarkSelection {
  const parsed = parseCitationReference(citation.reference);
  const landmarkType = mapCitationType(citation.type, parsed.path);

  return {
    path: parsed.path,
    name: citation.label,
    ...(landmarkType ? { type: landmarkType } : {}),
    description: citation.description?.trim() || citation.label,
    evidence: citation.reference,
    ...(parsed.highlightStartLine !== undefined
      ? { highlightStartLine: parsed.highlightStartLine }
      : {}),
    ...(parsed.highlightEndLine !== undefined
      ? { highlightEndLine: parsed.highlightEndLine }
      : {}),
  };
}

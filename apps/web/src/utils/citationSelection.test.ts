import { describe, expect, it } from 'vitest';
import type { EvidenceCitation } from '@archlens/shared';
import { buildSelectionFromCitation, parseCitationReference } from './citationSelection.ts';

describe('parseCitationReference', () => {
  it('parses colon single line and range suffixes', () => {
    expect(parseCitationReference('src/server.ts:42')).toEqual({
      path: 'src/server.ts',
      highlightStartLine: 42,
      highlightEndLine: 42,
    });
    expect(parseCitationReference('src/server.ts:10-25')).toEqual({
      path: 'src/server.ts',
      highlightStartLine: 10,
      highlightEndLine: 25,
    });
  });

  it('parses GitHub-style #L and #L-L suffixes', () => {
    expect(parseCitationReference('apps/api/src/index.ts#L18')).toEqual({
      path: 'apps/api/src/index.ts',
      highlightStartLine: 18,
      highlightEndLine: 18,
    });
    expect(parseCitationReference('apps/api/src/index.ts#L18-L32')).toEqual({
      path: 'apps/api/src/index.ts',
      highlightStartLine: 18,
      highlightEndLine: 32,
    });
  });

  it('swaps reversed bounds and guards zero line numbers', () => {
    expect(parseCitationReference('src/app.ts:90-45')).toEqual({
      path: 'src/app.ts',
      highlightStartLine: 45,
      highlightEndLine: 90,
    });
    expect(parseCitationReference('src/app.ts:0')).toEqual({
      path: 'src/app.ts',
    });
  });

  it('returns trimmed path when no line suffix is present', () => {
    expect(parseCitationReference('  package.json  ')).toEqual({
      path: 'package.json',
    });
  });
});

describe('buildSelectionFromCitation', () => {
  it('maps manifest and entrypoint citations with description and evidence', () => {
    const manifestCitation: EvidenceCitation = {
      type: 'manifest',
      label: 'Root Manifest',
      reference: 'package.json:1-20',
      description: 'Defines workspace scripts and dependencies.',
    };
    expect(buildSelectionFromCitation(manifestCitation)).toEqual({
      path: 'package.json',
      name: 'Root Manifest',
      type: 'manifest',
      description: 'Defines workspace scripts and dependencies.',
      evidence: 'package.json:1-20',
      highlightStartLine: 1,
      highlightEndLine: 20,
    });

    const entryCitation: EvidenceCitation = {
      type: 'entrypoint',
      label: 'API Entry',
      reference: 'apps/api/src/index.ts#L12-L40',
    };
    expect(buildSelectionFromCitation(entryCitation)).toEqual({
      path: 'apps/api/src/index.ts',
      name: 'API Entry',
      type: 'entry',
      description: 'API Entry',
      evidence: 'apps/api/src/index.ts#L12-L40',
      highlightStartLine: 12,
      highlightEndLine: 40,
    });
  });

  it('maps doc and config file citations appropriately', () => {
    expect(
      buildSelectionFromCitation({
        type: 'file',
        label: 'README',
        reference: 'README.md',
      })
    ).toEqual({
      path: 'README.md',
      name: 'README',
      type: 'doc',
      description: 'README',
      evidence: 'README.md',
    });

    expect(
      buildSelectionFromCitation({
        type: 'file',
        label: 'TSConfig',
        reference: 'tsconfig.json:5',
      })
    ).toEqual({
      path: 'tsconfig.json',
      name: 'TSConfig',
      type: 'config',
      description: 'TSConfig',
      evidence: 'tsconfig.json:5',
      highlightStartLine: 5,
      highlightEndLine: 5,
    });
  });
});

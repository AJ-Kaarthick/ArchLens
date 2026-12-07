import { describe, it, expect } from 'vitest';
import { formatSearchScoreMeta } from './searchScore.ts';

describe('formatSearchScoreMeta', () => {
  it('formats vector/hybrid engines as cosine similarity with non-probability qualification', () => {
    const pgv = formatSearchScoreMeta(0.8421, 'pgvector_hnsw');
    expect(pgv.percentage).toBe(84);
    expect(pgv.label).toBe('84% similarity');
    expect(pgv.kindLabel).toBe('Cosine similarity');
    expect(pgv.variant).toBe('success');
    expect(pgv.tooltip).toContain('cosine similarity');
    expect(pgv.tooltip).toContain('not a calibrated relevance probability');

    const fallback = formatSearchScoreMeta(0.62, 'relational_cosine');
    expect(fallback.label).toBe('62% similarity');
    expect(fallback.variant).toBe('primary');
  });

  it('formats lexical and unindexed tree engines as match score with qualification', () => {
    const lexical = formatSearchScoreMeta(0.56, 'chunk_lexical');
    expect(lexical.percentage).toBe(56);
    expect(lexical.label).toBe('56% match');
    expect(lexical.kindLabel).toBe('Lexical match');
    expect(lexical.variant).toBe('warning');
    expect(lexical.tooltip).toContain('Lexical/structural');
    expect(lexical.tooltip).toContain('not a calibrated relevance probability');

    const tree = formatSearchScoreMeta(0.28, 'unindexed_tree');
    expect(tree.label).toBe('28% match');
    expect(tree.kindLabel).toBe('Tree match');
    expect(tree.variant).toBe('neutral');
  });

  it('clamps out-of-range or NaN scores safely', () => {
    expect(formatSearchScoreMeta(1.4).percentage).toBe(100);
    expect(formatSearchScoreMeta(-0.2).percentage).toBe(0);
    expect(formatSearchScoreMeta(Number.NaN).percentage).toBe(0);
  });
});

import type { RetrievalEngine } from '@archlens/shared';

export type ScoreBadgeVariant = 'success' | 'primary' | 'warning' | 'neutral';

export interface SearchScoreMeta {
  percentage: number;
  label: string;
  kindLabel: string;
  tooltip: string;
  variant: ScoreBadgeVariant;
}

export function formatSearchScoreMeta(score: number, engine?: RetrievalEngine): SearchScoreMeta {
  const normalized = Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : 0;
  const percentage = Math.round(normalized * 100);

  let variant: ScoreBadgeVariant = 'neutral';
  if (normalized >= 0.8) {
    variant = 'success';
  } else if (normalized >= 0.6) {
    variant = 'primary';
  } else if (normalized >= 0.4) {
    variant = 'warning';
  }

  if (engine === 'chunk_lexical' || engine === 'unindexed_tree') {
    const kindLabel = engine === 'unindexed_tree' ? 'Tree match' : 'Lexical match';
    return {
      percentage,
      label: `${percentage}% match`,
      kindLabel,
      tooltip:
        'Lexical/structural keyword match score (0–100%), not a calibrated relevance probability.',
      variant,
    };
  }

  return {
    percentage,
    label: `${percentage}% similarity`,
    kindLabel: 'Cosine similarity',
    tooltip: 'Raw vector cosine similarity score (0–100%), not a calibrated relevance probability.',
    variant,
  };
}

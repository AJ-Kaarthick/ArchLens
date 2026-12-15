export const ARCHLENS_VERSION = '1.3.0';

export * from './contracts/repository.js';
export * from './contracts/ai.js';
export * from './contracts/search.js';
export * from './contracts/execution.js';
export * from './contracts/system.js';
export * from './architecture/graph.js';
export * from './architecture/onboarding-brief.js';
export * from './architecture/diff.js';

// Legacy placeholder interface maintained for backwards compatibility
export interface RepositoryOverview {
  id: string;
  name: string;
  description?: string;
  defaultBranch: string;
}

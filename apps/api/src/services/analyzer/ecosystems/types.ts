import type { EcosystemId, TechStackDetection } from '@archlens/shared';

export interface EcosystemWorkspaceDetection {
  isMonorepo?: boolean;
  monorepoTool?: string;
  declaredWorkspaces: string[];
}

export interface EcosystemEntrypointContext {
  paths: string[];
  pathsSet: Set<string>;
  manifestContents: Record<string, string>;
  addEntrypoint: (candidate: string, allowHeuristicDirs?: boolean) => void;
  recordDeclaredTarget: (path: string, evidence: string) => void;
  isConfigOnlyPackage: (pkgDirOrName: string) => boolean;
  isHardExcluded: (filePath: string) => boolean;
}

export interface EcosystemPlugin {
  readonly id: EcosystemId;
  detectTechStack(
    filePath: string,
    content: string,
    addDetection: (det: TechStackDetection) => void
  ): void;
  detectWorkspaces?(
    paths: string[],
    manifestContents: Record<string, string>
  ): EcosystemWorkspaceDetection | null;
  collectDeclaredEntrypoints?(ctx: EcosystemEntrypointContext): void;
  getWorkspaceEntrypointCandidates?(wsPrefix: string): string[];
  getIdiomaticEntrypoints?(): string[];
  getDynamicEntrypointPatterns?(): RegExp[];
}

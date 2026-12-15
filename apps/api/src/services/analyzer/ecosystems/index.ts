import type { EcosystemPlugin } from './types.js';
import { nodeEcosystem } from './node.js';
import { pythonEcosystem } from './python.js';
import { goEcosystem } from './go.js';
import { rustEcosystem } from './rust.js';

export type {
  EcosystemEntrypointContext,
  EcosystemPlugin,
  EcosystemWorkspaceDetection,
} from './types.js';
export { nodeEcosystem, parsePackageJsonMetadata, type PackageJsonMetadata } from './node.js';
export { pythonEcosystem, parsePyprojectScripts } from './python.js';
export { goEcosystem, parseGoModMetadata } from './go.js';
export { rustEcosystem, parseCargoTomlMetadata } from './rust.js';

/**
 * Ordered registry of deterministic ecosystem plugins.
 * Order mirrors workspace precedence (`node` -> `rust` -> `go` -> `python`).
 */
export const ECOSYSTEM_PLUGINS: readonly EcosystemPlugin[] = [
  nodeEcosystem,
  rustEcosystem,
  goEcosystem,
  pythonEcosystem,
];

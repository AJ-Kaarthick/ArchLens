import type { TechStackDetection } from '@archlens/shared';
import type { EcosystemPlugin } from './types.js';

const RUST_CRATES: Record<string, { name: string; category: TechStackDetection['category'] }> = {
  'actix-web': { name: 'Actix Web', category: 'framework' },
  axum: { name: 'Axum', category: 'framework' },
  rocket: { name: 'Rocket', category: 'framework' },
  tokio: { name: 'Tokio', category: 'runtime' },
  'async-std': { name: 'async-std', category: 'runtime' },
  diesel: { name: 'Diesel', category: 'database' },
  sqlx: { name: 'SQLx', category: 'database' },
  serde: { name: 'Serde', category: 'build' },
  clap: { name: 'Clap', category: 'build' },
};

export function parseCargoTomlMetadata(
  content: string,
  manifestPath = 'Cargo.toml',
  pathsSet?: Set<string>
): {
  name?: string;
  isWorkspace?: boolean;
  declaredTargets: Array<{ path: string; section: '[[bin]]' | '[lib]' }>;
} {
  const lines = content.split('\n');
  const manifestDir = manifestPath.includes('/')
    ? `${manifestPath.substring(0, manifestPath.lastIndexOf('/'))}/`
    : '';

  let packageName: string | undefined;
  let workspacePackageName: string | undefined;
  const isWorkspace = /^\[workspace\]/m.test(content);
  const declaredTargets: Array<{ path: string; section: '[[bin]]' | '[lib]' }> = [];

  let currentSection = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('[')) {
      currentSection = trimmed;
      continue;
    }

    if (currentSection === '[package]') {
      const match = trimmed.match(/^name\s*=\s*["']([^"']+)["']/);
      if (match && !packageName) {
        packageName = match[1];
      }
    } else if (currentSection === '[workspace.package]') {
      const match = trimmed.match(/^name\s*=\s*["']([^"']+)["']/);
      if (match && !workspacePackageName) {
        workspacePackageName = match[1];
      }
    } else if ((currentSection === '[[bin]]' || currentSection === '[lib]') && pathsSet) {
      const pathMatch = trimmed.match(/^path\s*=\s*["']([^"']+)["']/);
      if (pathMatch) {
        const clean = pathMatch[1].replace(/^\.\//, '');
        const resolved = `${manifestDir}${clean}`;
        if (pathsSet.has(resolved)) {
          declaredTargets.push({
            path: resolved,
            section: currentSection as '[[bin]]' | '[lib]',
          });
        }
      }
    }
  }

  return {
    name: packageName ?? workspacePackageName,
    isWorkspace,
    declaredTargets,
  };
}

export const rustEcosystem: EcosystemPlugin = {
  id: 'rust',

  detectTechStack(filePath, content, addDetection) {
    if (!filePath.endsWith('Cargo.toml')) return;

    addDetection({
      category: 'language',
      name: 'Rust',
      version: null,
      confidence: 'high',
      evidence: filePath,
    });

    const lines = content.split('\n');
    let inDeps = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (
        trimmed.startsWith('[dependencies]') ||
        trimmed.startsWith('[workspace.dependencies]') ||
        trimmed.startsWith('[dev-dependencies]')
      ) {
        inDeps = true;
        continue;
      } else if (trimmed.startsWith('[') && inDeps) {
        inDeps = false;
      }

      if (inDeps && trimmed.length > 0 && !trimmed.startsWith('#')) {
        const match = trimmed.match(/^([a-zA-Z0-9_-]+)\s*=\s*(.*)$/);
        if (match) {
          const crate = match[1].toLowerCase();
          const val = match[2];
          let version: string | null = null;
          const versionMatch = val.match(/["']([0-9a-zA-Z._-]+)["']/);
          if (versionMatch) {
            version = versionMatch[1];
          }

          if (crate in RUST_CRATES) {
            const def = RUST_CRATES[crate];
            addDetection({
              category: def.category,
              name: def.name,
              version,
              confidence: 'high',
              evidence: `${filePath} -> ${crate} (${version || 'unspecified'})`,
            });
          }
        }
      }
    }
  },

  detectWorkspaces(_paths, manifestContents) {
    if (!manifestContents['Cargo.toml'] || !manifestContents['Cargo.toml'].includes('[workspace]')) {
      return null;
    }

    const declaredWorkspaces: string[] = [];
    const cargoLines = manifestContents['Cargo.toml'].split('\n');
    let inMembers = false;
    for (const line of cargoLines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('members') && trimmed.includes('=')) {
        inMembers = true;
      }
      if (inMembers) {
        const matches = trimmed.matchAll(/["']([^"']+)["']/g);
        for (const match of matches) {
          declaredWorkspaces.push(match[1]);
        }
        if (trimmed.includes(']')) {
          inMembers = false;
        }
      }
    }

    return { isMonorepo: true, monorepoTool: 'Cargo workspace', declaredWorkspaces };
  },

  collectDeclaredEntrypoints(ctx) {
    for (const [manifestPath, content] of Object.entries(ctx.manifestContents)) {
      if (ctx.isHardExcluded(manifestPath) || !manifestPath.endsWith('Cargo.toml')) continue;

      const cargoMeta = parseCargoTomlMetadata(content, manifestPath, ctx.pathsSet);
      for (const target of cargoMeta.declaredTargets) {
        ctx.recordDeclaredTarget(target.path, `Declared in ${manifestPath} ${target.section}`);
        ctx.addEntrypoint(target.path, false);
      }
    }
  },

  getWorkspaceEntrypointCandidates(wsPrefix) {
    return [`${wsPrefix}src/main.rs`, `${wsPrefix}src/lib.rs`];
  },

  getIdiomaticEntrypoints() {
    return ['src/main.rs', 'src/lib.rs'];
  },

  getDynamicEntrypointPatterns() {
    return [/(^|\/)src\/bin\/[^/]+\.rs$/];
  },
};

import type { TechStackDetection } from '@archlens/shared';
import type { EcosystemPlugin } from './types.js';

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

export interface PackageJsonMetadata {
  name?: string;
  version?: string;
  isPrivate?: boolean;
  scripts?: string[];
  dependenciesCount?: number;
  allDependencyNames: Set<string>;
  declaredEntrypoints?: Array<{ path: string; source: 'main' | 'module' | 'bin' | 'exports' }>;
  workspaces?: string[];
  raw?: Record<string, unknown>;
}

const JS_PACKAGES: Array<{
  pkg: string;
  name: string;
  category: TechStackDetection['category'];
}> = [
  // Frameworks
  { pkg: 'react', name: 'React', category: 'framework' },
  { pkg: 'react-dom', name: 'React DOM', category: 'framework' },
  { pkg: 'next', name: 'Next.js', category: 'framework' },
  { pkg: 'vue', name: 'Vue.js', category: 'framework' },
  { pkg: 'nuxt', name: 'Nuxt', category: 'framework' },
  { pkg: 'svelte', name: 'Svelte', category: 'framework' },
  { pkg: '@sveltejs/kit', name: 'SvelteKit', category: 'framework' },
  { pkg: '@angular/core', name: 'Angular', category: 'framework' },
  { pkg: 'express', name: 'Express', category: 'framework' },
  { pkg: 'fastify', name: 'Fastify', category: 'framework' },
  { pkg: '@nestjs/core', name: 'NestJS', category: 'framework' },
  { pkg: '@remix-run/react', name: 'Remix', category: 'framework' },
  { pkg: 'astro', name: 'Astro', category: 'framework' },
  { pkg: 'hono', name: 'Hono', category: 'framework' },
  { pkg: 'koa', name: 'Koa', category: 'framework' },

  // Styling
  { pkg: 'tailwindcss', name: 'Tailwind CSS', category: 'styling' },
  { pkg: 'styled-components', name: 'Styled Components', category: 'styling' },
  { pkg: '@emotion/react', name: 'Emotion', category: 'styling' },
  { pkg: 'sass', name: 'Sass', category: 'styling' },
  { pkg: 'postcss', name: 'PostCSS', category: 'styling' },

  // Testing
  { pkg: 'vitest', name: 'Vitest', category: 'testing' },
  { pkg: 'jest', name: 'Jest', category: 'testing' },
  { pkg: 'cypress', name: 'Cypress', category: 'testing' },
  { pkg: '@playwright/test', name: 'Playwright', category: 'testing' },
  { pkg: 'mocha', name: 'Mocha', category: 'testing' },

  // Build & Tooling
  { pkg: 'vite', name: 'Vite', category: 'build' },
  { pkg: 'webpack', name: 'Webpack', category: 'build' },
  { pkg: 'rollup', name: 'Rollup', category: 'build' },
  { pkg: 'esbuild', name: 'esbuild', category: 'build' },
  { pkg: 'tsup', name: 'tsup', category: 'build' },
  { pkg: 'turbo', name: 'Turborepo', category: 'build' },
  { pkg: 'nx', name: 'Nx', category: 'build' },
  { pkg: 'eslint', name: 'ESLint', category: 'build' },
  { pkg: 'prettier', name: 'Prettier', category: 'build' },

  // Runtime / Languages
  { pkg: 'typescript', name: 'TypeScript', category: 'runtime' },
  { pkg: 'tsx', name: 'TSX', category: 'runtime' },
  { pkg: 'zod', name: 'Zod', category: 'runtime' },

  // Database
  { pkg: 'drizzle-orm', name: 'Drizzle ORM', category: 'database' },
  { pkg: '@prisma/client', name: 'Prisma', category: 'database' },
  { pkg: 'prisma', name: 'Prisma CLI', category: 'database' },
  { pkg: 'typeorm', name: 'TypeORM', category: 'database' },
  { pkg: 'mongoose', name: 'Mongoose', category: 'database' },
  { pkg: 'pg', name: 'node-postgres', category: 'database' },
  { pkg: 'postgres', name: 'postgres.js', category: 'database' },
  { pkg: 'mysql2', name: 'MySQL', category: 'database' },
  { pkg: 'redis', name: 'Redis', category: 'database' },
  { pkg: 'ioredis', name: 'ioRedis', category: 'database' },
];

export function parsePackageJsonMetadata(
  content: string,
  manifestPath: string,
  pathsSet: Set<string>
): PackageJsonMetadata | null {
  try {
    const pkg = JSON.parse(content);
    if (typeof pkg !== 'object' || pkg === null) return null;

    const name = typeof pkg.name === 'string' ? pkg.name : undefined;
    const version = typeof pkg.version === 'string' ? pkg.version : undefined;
    const isPrivate = Boolean(pkg.private);
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? Object.keys(pkg.scripts) : [];
    const dependenciesCount =
      pkg.dependencies && typeof pkg.dependencies === 'object'
        ? Object.keys(pkg.dependencies).length
        : 0;

    const allDependencyNames = new Set<string>();
    for (const depMap of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
      if (depMap && typeof depMap === 'object') {
        for (const depName of Object.keys(depMap)) {
          allDependencyNames.add(depName);
        }
      }
    }

    let workspaces: string[] | undefined;
    if (Array.isArray(pkg.workspaces)) {
      workspaces = pkg.workspaces.filter((w: unknown): w is string => typeof w === 'string');
    } else if (
      pkg.workspaces &&
      typeof pkg.workspaces === 'object' &&
      Array.isArray(pkg.workspaces.packages)
    ) {
      workspaces = pkg.workspaces.packages.filter((w: unknown): w is string => typeof w === 'string');
    }

    const manifestDir = manifestPath.includes('/')
      ? manifestPath.substring(0, manifestPath.lastIndexOf('/'))
      : '';

    const declaredEntrypoints: Array<{ path: string; source: 'main' | 'module' | 'bin' | 'exports' }> = [];

    const resolveCandidate = (cand: unknown, source: 'main' | 'module' | 'bin' | 'exports') => {
      if (typeof cand !== 'string') return;
      const clean = cand.trim().replace(/^\.\//, '');
      if (!clean || clean.includes('*')) return;

      const candidatePath = manifestDir ? `${manifestDir}/${clean}` : clean;
      if (pathsSet.has(candidatePath)) {
        declaredEntrypoints.push({ path: candidatePath, source });
        return;
      }

      if (clean.startsWith('dist/') || clean.startsWith('build/')) {
        const withoutPrefix = clean.replace(/^(dist|build)\//, '');
        const baseNameWithoutExt = withoutPrefix.replace(/\.[a-zA-Z0-9]+$/, '');
        const sourceCandidates = [
          `src/${withoutPrefix}`,
          `src/${baseNameWithoutExt}.ts`,
          `src/${baseNameWithoutExt}.tsx`,
          `src/${baseNameWithoutExt}.js`,
          `lib/${withoutPrefix}`,
          `lib/${baseNameWithoutExt}.js`,
          `${baseNameWithoutExt}.ts`,
          `${baseNameWithoutExt}.js`,
        ];
        for (const sc of sourceCandidates) {
          const resolvedSrc = manifestDir ? `${manifestDir}/${sc}` : sc;
          if (pathsSet.has(resolvedSrc)) {
            declaredEntrypoints.push({ path: resolvedSrc, source });
            return;
          }
        }
      }
    };

    if (pkg.main) resolveCandidate(pkg.main, 'main');
    if (pkg.module) resolveCandidate(pkg.module, 'module');
    if (typeof pkg.bin === 'string') {
      resolveCandidate(pkg.bin, 'bin');
    } else if (pkg.bin && typeof pkg.bin === 'object') {
      for (const val of Object.values(pkg.bin)) {
        resolveCandidate(val, 'bin');
      }
    }

    if (pkg.exports) {
      const extractExports = (obj: unknown) => {
        if (typeof obj === 'string') {
          resolveCandidate(obj, 'exports');
        } else if (obj && typeof obj === 'object') {
          for (const val of Object.values(obj)) {
            extractExports(val);
          }
        }
      };
      extractExports(pkg.exports);
    }

    return {
      name,
      version,
      isPrivate,
      scripts,
      dependenciesCount,
      allDependencyNames,
      declaredEntrypoints,
      workspaces,
      raw: pkg,
    };
  } catch {
    return null;
  }
}

export const nodeEcosystem: EcosystemPlugin = {
  id: 'node',

  detectTechStack(filePath, content, addDetection) {
    if (!filePath.endsWith('package.json')) return;
    try {
      const pkgJson: PackageJson = JSON.parse(content);
      const allDeps = {
        ...pkgJson.dependencies,
        ...pkgJson.devDependencies,
        ...pkgJson.peerDependencies,
      };

      for (const item of JS_PACKAGES) {
        if (item.pkg in allDeps) {
          const rawVersion = allDeps[item.pkg] || null;
          const cleanVersion = rawVersion ? rawVersion.replace(/[\^~>=<]/g, '').trim() : null;

          addDetection({
            category: item.category,
            name: item.name,
            version: cleanVersion,
            confidence: 'high',
            evidence: `${filePath} -> ${item.pkg} (${rawVersion || 'unspecified'})`,
          });
        }
      }
    } catch {
      // invalid JSON ignored
    }
  },

  detectWorkspaces(paths, manifestContents) {
    const declaredWorkspaces: string[] = [];

    if (paths.some((p) => p === 'pnpm-workspace.yaml')) {
      const content = manifestContents['pnpm-workspace.yaml'] || '';
      const lines = content.split('\n');
      let inPackages = false;
      for (const line of lines) {
        if (line.trim().startsWith('packages:')) {
          inPackages = true;
          continue;
        }
        if (inPackages) {
          if (line.trim().startsWith('-')) {
            const match = line.match(/-\s*["']?([^"'\s#]+)["']?/);
            if (match && !match[1].startsWith('!')) {
              declaredWorkspaces.push(match[1].trim());
            }
          } else if (line.trim().length > 0 && !line.startsWith(' ') && !line.startsWith('\t')) {
            break;
          }
        }
      }
      return { isMonorepo: true, monorepoTool: 'pnpm workspaces', declaredWorkspaces };
    }

    if (paths.some((p) => p === 'turbo.json')) {
      return { isMonorepo: true, monorepoTool: 'Turborepo', declaredWorkspaces };
    }
    if (paths.some((p) => p === 'nx.json')) {
      return { isMonorepo: true, monorepoTool: 'Nx', declaredWorkspaces };
    }
    if (paths.some((p) => p === 'lerna.json')) {
      return { isMonorepo: true, monorepoTool: 'Lerna', declaredWorkspaces };
    }
    if (paths.some((p) => p === 'rush.json')) {
      return { isMonorepo: true, monorepoTool: 'Rush', declaredWorkspaces };
    }

    if (manifestContents['package.json']) {
      try {
        const pkg = JSON.parse(manifestContents['package.json']);
        if (pkg.workspaces) {
          if (Array.isArray(pkg.workspaces)) {
            pkg.workspaces.forEach((w: unknown) => {
              if (typeof w === 'string' && !w.startsWith('!')) declaredWorkspaces.push(w);
            });
          } else if (Array.isArray(pkg.workspaces.packages)) {
            pkg.workspaces.packages.forEach((w: unknown) => {
              if (typeof w === 'string' && !w.startsWith('!')) declaredWorkspaces.push(w);
            });
          }
          return { isMonorepo: true, monorepoTool: 'npm/yarn workspaces', declaredWorkspaces };
        }
      } catch {
        // ignore JSON parse error
      }
    }

    return null;
  },

  collectDeclaredEntrypoints(ctx) {
    for (const [manifestPath, content] of Object.entries(ctx.manifestContents)) {
      if (ctx.isHardExcluded(manifestPath) || !manifestPath.endsWith('package.json')) continue;

      const meta = parsePackageJsonMetadata(content, manifestPath, ctx.pathsSet);
      if (!meta?.declaredEntrypoints) continue;

      const manifestDir = manifestPath.includes('/')
        ? manifestPath.substring(0, manifestPath.lastIndexOf('/'))
        : '';
      const configPkg = ctx.isConfigOnlyPackage(meta.name || manifestDir);

      for (const ep of meta.declaredEntrypoints) {
        if (ep.source === 'bin') {
          ctx.recordDeclaredTarget(ep.path, `Declared as package bin in ${manifestPath}`);
          ctx.addEntrypoint(ep.path, true);
        } else if (!configPkg) {
          ctx.recordDeclaredTarget(ep.path, `Declared as package ${ep.source} in ${manifestPath}`);
          ctx.addEntrypoint(ep.path, false);
        }
      }
    }
  },

  getWorkspaceEntrypointCandidates(wsPrefix) {
    return [
      `${wsPrefix}src/server.ts`,
      `${wsPrefix}src/main.ts`,
      `${wsPrefix}src/main.tsx`,
      `${wsPrefix}src/App.tsx`,
      `${wsPrefix}src/index.ts`,
      `${wsPrefix}src/index.tsx`,
      `${wsPrefix}index.ts`,
      `${wsPrefix}index.js`,
      `${wsPrefix}src/app.ts`,
      `${wsPrefix}server.ts`,
      `${wsPrefix}index.html`,
    ];
  },

  getIdiomaticEntrypoints() {
    return [
      'src/index.ts',
      'src/main.ts',
      'src/index.js',
      'src/main.tsx',
      'src/App.tsx',
      'src/server.ts',
      'apps/api/src/server.ts',
      'apps/web/src/main.tsx',
      'apps/web/src/App.tsx',
      'lib/index.js',
      'index.js',
      'index.html',
    ];
  },
};

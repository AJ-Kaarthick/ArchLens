import { describe, it, expect } from 'vitest';
import {
  categorizePath,
  detectLandmark,
  buildFileTreeItems,
  detectTechStack,
  detectArchitecture,
  calculateMetrics,
  analyzeRepositoryData,
} from './index.js';
import type { RawGitTreeItem } from '../github.service.js';
import type { RepositoryMetadata } from '@archlens/shared';

describe('Deterministic Analyzer', () => {
  describe('categorizer', () => {
    it('categorizes test files accurately', () => {
      expect(categorizePath('src/utils.test.ts')).toBe('test');
      expect(categorizePath('tests/integration/api.spec.js')).toBe('test');
      expect(categorizePath('__tests__/index.tsx')).toBe('test');
      expect(categorizePath('pkg/server_test.go')).toBe('test');
      expect(categorizePath('tests/test_auth.py')).toBe('test');
      expect(categorizePath('fixtures/attribute-behavior/src/index.js')).toBe('test');
      expect(categorizePath('fixtures/dom/src/index.js')).toBe('test');
      expect(categorizePath('__fixtures__/sample.js')).toBe('test');
      expect(categorizePath('__mocks__/axios.ts')).toBe('test');
    });

    it('categorizes CI workflows', () => {
      expect(categorizePath('.github/workflows/ci.yml')).toBe('ci');
      expect(categorizePath('.gitlab-ci.yml')).toBe('ci');
      expect(categorizePath('Jenkinsfile')).toBe('ci');
    });

    it('categorizes documentation', () => {
      expect(categorizePath('README.md')).toBe('doc');
      expect(categorizePath('docs/architecture.md')).toBe('doc');
      expect(categorizePath('LICENSE')).toBe('doc');
      expect(categorizePath('CONTRIBUTING.rst')).toBe('doc');
    });

    it('categorizes config and manifests', () => {
      expect(categorizePath('package.json')).toBe('config');
      expect(categorizePath('tsconfig.json')).toBe('config');
      expect(categorizePath('Dockerfile')).toBe('config');
      expect(categorizePath('docker-compose.yml')).toBe('config');
      expect(categorizePath('pnpm-workspace.yaml')).toBe('config');
      expect(categorizePath('Cargo.toml')).toBe('config');
    });

    it('categorizes assets', () => {
      expect(categorizePath('public/logo.png')).toBe('asset');
      expect(categorizePath('assets/font.woff2')).toBe('asset');
      expect(categorizePath('icons/favicon.ico')).toBe('asset');
    });

    it('categorizes source code', () => {
      expect(categorizePath('src/index.ts')).toBe('source');
      expect(categorizePath('src/App.tsx')).toBe('source');
      expect(categorizePath('backend/main.go')).toBe('source');
      expect(categorizePath('lib/core.py')).toBe('source');
      expect(categorizePath('main.rs')).toBe('source');
    });
  });

  describe('detectLandmark', () => {
    it('detects documentation landmarks', () => {
      const readme = detectLandmark('README.md');
      expect(readme).not.toBeNull();
      expect(readme?.type).toBe('doc');

      const license = detectLandmark('LICENSE');
      expect(license).not.toBeNull();
      expect(license?.type).toBe('doc');
    });

    it('detects manifest landmarks', () => {
      const pkg = detectLandmark('package.json');
      expect(pkg).not.toBeNull();
      expect(pkg?.type).toBe('manifest');

      const cargo = detectLandmark('Cargo.toml');
      expect(cargo).not.toBeNull();
      expect(cargo?.type).toBe('manifest');
    });

    it('detects entrypoint landmarks', () => {
      const main = detectLandmark('src/main.tsx');
      expect(main).not.toBeNull();
      expect(main?.type).toBe('entry');

      const server = detectLandmark('src/server.ts');
      expect(server).not.toBeNull();
      expect(server?.type).toBe('entry');
    });

    it('rejects test, fixture, and mock files as landmarks', () => {
      expect(detectLandmark('fixtures/attribute-behavior/src/index.js')).toBeNull();
      expect(detectLandmark('fixtures/dom/src/index.js')).toBeNull();
      expect(detectLandmark('tests/index.ts')).toBeNull();
      expect(detectLandmark('__tests__/server.ts')).toBeNull();
      expect(detectLandmark('__mocks__/index.js')).toBeNull();
      expect(detectLandmark('packages/react/index.js')?.type).toBe('entry');
    });

    it('builds file tree items with landmark flag and categories', () => {
      const items = buildFileTreeItems([
        { path: 'README.md', mode: '100644', type: 'blob', sha: '1', size: 100 },
        { path: 'src', mode: '040000', type: 'tree', sha: '2' },
      ]);
      expect(items).toHaveLength(2);
      expect(items[0].isLandmark).toBe(true);
      expect(items[0].category).toBe('doc');
      expect(items[1].type).toBe('dir');
    });
  });

  describe('detectTechStack', () => {
    const rawTree: RawGitTreeItem[] = [
      { path: 'package.json', mode: '100644', type: 'blob', sha: '1', size: 500 },
      { path: 'Dockerfile', mode: '100644', type: 'blob', sha: '2', size: 200 },
      { path: '.github/workflows/build.yml', mode: '100644', type: 'blob', sha: '3', size: 300 },
      { path: 'src/index.ts', mode: '100644', type: 'blob', sha: '4', size: 1000 },
      { path: 'src/App.tsx', mode: '100644', type: 'blob', sha: '5', size: 800 },
    ];

    const packageJsonContent = JSON.stringify({
      dependencies: {
        react: '^18.2.0',
        'react-dom': '^18.2.0',
        fastify: '^4.26.0',
        tailwindcss: '^3.4.0',
        'drizzle-orm': '^0.30.0',
        postgres: '^3.4.0',
      },
      devDependencies: {
        typescript: '^5.0.0',
        vite: '^5.0.0',
        vitest: '^1.5.0',
      },
    });

    it('detects frameworks, tooling, databases, and languages', () => {
      const tech = detectTechStack(rawTree, { 'package.json': packageJsonContent });

      const names = tech.map((t) => t.name);
      expect(names).toContain('React');
      expect(names).toContain('Fastify');
      expect(names).toContain('Tailwind CSS');
      expect(names).toContain('Drizzle ORM');
      expect(names).toContain('Vite');
      expect(names).toContain('Vitest');
      expect(names).toContain('Docker');
      expect(names).toContain('GitHub Actions');
      expect(names).toContain('TypeScript');

      // Verify versions extracted
      const react = tech.find((t) => t.name === 'React');
      expect(react?.version).toBe('18.2.0');
      expect(react?.confidence).toBe('high');
    });
  });

  describe('detectArchitecture', () => {
    it('detects monorepo with pnpm workspaces and client-server separation', () => {
      const tree: RawGitTreeItem[] = [
        { path: 'pnpm-workspace.yaml', mode: '100644', type: 'blob', sha: '1', size: 50 },
        { path: 'apps/web/src/App.tsx', mode: '100644', type: 'blob', sha: '2', size: 100 },
        { path: 'apps/api/src/server.ts', mode: '100644', type: 'blob', sha: '3', size: 100 },
        { path: 'packages/shared/src/index.ts', mode: '100644', type: 'blob', sha: '4', size: 100 },
        { path: 'Dockerfile', mode: '100644', type: 'blob', sha: '5', size: 50 },
      ];

      const pnpmWorkspaceContent = `packages:
  - "apps/*"
  - "packages/*"`;

      const arch = detectArchitecture(tree, { 'pnpm-workspace.yaml': pnpmWorkspaceContent });

      expect(arch.isMonorepo).toBe(true);
      expect(arch.monorepoTool).toBe('pnpm workspaces');
      expect(arch.workspaces).toEqual(['apps/*', 'packages/*']);
      expect(arch.detectedPatterns).toContain('Monorepo Architecture');
      expect(arch.detectedPatterns).toContain('Client-Server Separation');
      expect(arch.detectedPatterns).toContain('Containerized');
      expect(arch.primaryEntrypoints).toContain('apps/web/src/App.tsx');
      expect(arch.primaryEntrypoints).toContain('apps/api/src/server.ts');
    });

    it('excludes fixture files and discovers package entrypoints in monorepos', () => {
      const tree: RawGitTreeItem[] = [
        { path: 'fixtures/attribute-behavior/src/index.js', mode: '100644', type: 'blob', sha: '1', size: 50 },
        { path: 'fixtures/dom/src/index.js', mode: '100644', type: 'blob', sha: '2', size: 50 },
        { path: 'packages/react/index.js', mode: '100644', type: 'blob', sha: '3', size: 500 },
        { path: 'packages/react-dom/index.js', mode: '100644', type: 'blob', sha: '4', size: 500 },
      ];

      const arch = detectArchitecture(tree, {});
      expect(arch.primaryEntrypoints).not.toContain('fixtures/attribute-behavior/src/index.js');
      expect(arch.primaryEntrypoints).not.toContain('fixtures/dom/src/index.js');
      expect(arch.primaryEntrypoints).toContain('packages/react/index.js');
      expect(arch.primaryEntrypoints).toContain('packages/react-dom/index.js');
    });

    it('constructs deterministic reading guidance for fullstack monorepo', () => {
      const tree: RawGitTreeItem[] = [
        { path: 'README.md', mode: '100644', type: 'blob', sha: '1', size: 100 },
        { path: 'pnpm-workspace.yaml', mode: '100644', type: 'blob', sha: '2', size: 50 },
        { path: 'apps/web/src/App.tsx', mode: '100644', type: 'blob', sha: '3', size: 100 },
        { path: 'apps/api/src/server.ts', mode: '100644', type: 'blob', sha: '4', size: 100 },
        { path: 'packages/shared/src/index.ts', mode: '100644', type: 'blob', sha: '5', size: 100 },
        { path: 'Dockerfile', mode: '100644', type: 'blob', sha: '6', size: 50 },
      ];

      const arch = detectArchitecture(tree, {
        'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n  - "packages/*"',
      });

      expect(arch.readingGuidance).toBeDefined();
      const guidance = arch.readingGuidance!;
      expect(guidance.length).toBeGreaterThanOrEqual(4);

      // Verify sequence and roles with evidence
      expect(guidance[0]).toMatchObject({
        step: 1,
        path: 'README.md',
        name: 'README.md',
        role: 'overview',
        rationale: expect.stringContaining('Start here'),
      });
      expect(guidance[0].evidence).toBeDefined();
      expect(guidance[0].evidenceSource).toBe('structure');

      expect(guidance[1]).toMatchObject({
        step: 2,
        path: 'pnpm-workspace.yaml',
        name: 'pnpm-workspace.yaml',
        role: 'root-manifest',
        rationale: expect.stringContaining('workspace topology'),
      });
      expect(guidance[1].evidence).toContain('pnpm-workspace.yaml declares workspaces');
      expect(guidance[1].evidenceSource).toBe('manifest');

      const paths = guidance.map((g) => g.path);
      expect(paths).toContain('apps/api/src/server.ts');
      expect(paths).toContain('apps/web/src/App.tsx');
      expect(paths).toContain('packages/shared/src/index.ts');
      expect(paths).toContain('Dockerfile');

      const dockerItem = guidance.find((g) => g.path === 'Dockerfile');
      expect(dockerItem?.rationale).toBe('Container image specification defining build stages, environment setup, and runtime execution.');
      expect(dockerItem?.evidence).toBe('Container image build specification (Dockerfile)');

      // Verify no duplicates
      const uniquePaths = new Set(paths);
      expect(uniquePaths.size).toBe(paths.length);
    });

    it('constructs reading guidance for a single-package Go service', () => {
      const tree: RawGitTreeItem[] = [
        { path: 'README.md', mode: '100644', type: 'blob', sha: '1', size: 100 },
        { path: 'go.mod', mode: '100644', type: 'blob', sha: '2', size: 50 },
        { path: 'cmd/main.go', mode: '100644', type: 'blob', sha: '3', size: 100 },
        { path: 'docker-compose.yml', mode: '100644', type: 'blob', sha: '4', size: 100 },
      ];

      const arch = detectArchitecture(tree, {
        'go.mod': 'module github.com/example/service\n\ngo 1.21',
      });

      expect(arch.readingGuidance).toBeDefined();
      const guidance = arch.readingGuidance!;
      expect(guidance).toHaveLength(4);
      expect(guidance.map((g) => g.path)).toEqual([
        'README.md',
        'go.mod',
        'cmd/main.go',
        'docker-compose.yml',
      ]);
      expect(guidance[0].role).toBe('overview');
      expect(guidance[1].role).toBe('root-manifest');
      expect(guidance[1].rationale).toContain('Root Go module definition');
      expect(guidance[2].role).toBe('entrypoint');
      expect(guidance[3].role).toBe('configuration');
      expect(guidance[3].rationale).toBe('Defines multi-service container orchestration, networking, and runtime dependencies.');
      expect(guidance[3].evidence).toBe('Multi-service container orchestration specification (docker-compose.yml)');
    });

    it('constructs reading guidance for a Rust library crate without docker', () => {
      const tree: RawGitTreeItem[] = [
        { path: 'README.md', mode: '100644', type: 'blob', sha: '1', size: 100 },
        { path: 'Cargo.toml', mode: '100644', type: 'blob', sha: '2', size: 50 },
        { path: 'src/lib.rs', mode: '100644', type: 'blob', sha: '3', size: 100 },
      ];

      const arch = detectArchitecture(tree, {
        'Cargo.toml': '[package]\nname = "mycrate"\nversion = "0.1.0"',
      });

      expect(arch.readingGuidance).toBeDefined();
      const guidance = arch.readingGuidance!;
      expect(guidance).toHaveLength(3);
      expect(guidance.map((g) => g.path)).toEqual([
        'README.md',
        'Cargo.toml',
        'src/lib.rs',
      ]);
      expect(guidance[0].role).toBe('overview');
      expect(guidance[1].role).toBe('root-manifest');
      expect(guidance[2].role).toBe('entrypoint');
    });

    it('handles minimal repositories gracefully with zero crashes', () => {
      const tree: RawGitTreeItem[] = [
        { path: 'script.py', mode: '100644', type: 'blob', sha: '1', size: 100 },
      ];

      const arch = detectArchitecture(tree, {});
      expect(Array.isArray(arch.readingGuidance)).toBe(true);
    });
  });

  describe('calculateMetrics', () => {
    it('calculates structural metrics and language breakdown percentages', () => {
      const tree: RawGitTreeItem[] = [
        { path: 'src/a.ts', mode: '100644', type: 'blob', sha: '1', size: 6000 },
        { path: 'src/b.ts', mode: '100644', type: 'blob', sha: '2', size: 2000 },
        { path: 'README.md', mode: '100644', type: 'blob', sha: '3', size: 1000 },
        { path: 'package.json', mode: '100644', type: 'blob', sha: '4', size: 1000 },
        { path: 'src', mode: '040000', type: 'tree', sha: '5' },
      ];

      const metrics = calculateMetrics(tree);

      expect(metrics.totalFiles).toBe(4);
      expect(metrics.totalBytes).toBe(10000);
      expect(metrics.languages['TypeScript'].bytes).toBe(8000);
      expect(metrics.languages['TypeScript'].percentage).toBe(80);
      expect(metrics.languages['Markdown'].percentage).toBe(10);
      expect(metrics.languages['JSON'].percentage).toBe(10);
      expect(metrics.largestFiles[0].path).toBe('src/a.ts');
      expect(metrics.largestFiles[0].size).toBe(6000);
    });
  });

  describe('analyzeRepositoryData pipeline', () => {
    it('produces full AnalysisResult from raw repository data', () => {
      const repository: RepositoryMetadata = {
        id: '1',
        owner: 'archlens',
        name: 'test-repo',
        url: 'https://github.com/archlens/test-repo',
        defaultBranch: 'main',
        description: 'Test Repository',
        stars: 15,
        forks: 3,
        primaryLanguage: 'TypeScript',
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-02T00:00:00Z',
      };

      const rawTree: RawGitTreeItem[] = [
        { path: 'README.md', mode: '100644', type: 'blob', sha: '1', size: 200 },
        { path: 'package.json', mode: '100644', type: 'blob', sha: '2', size: 400 },
        { path: 'src/index.ts', mode: '100644', type: 'blob', sha: '3', size: 800 },
      ];

      const result = analyzeRepositoryData({
        repository,
        commitSha: 'sha-12345',
        rawTree,
        manifestContents: {
          'package.json': JSON.stringify({ dependencies: { react: '^18.0.0' } }),
        },
      });

      expect(result.repository.name).toBe('test-repo');
      expect(result.commitSha).toBe('sha-12345');
      expect(result.tree).toHaveLength(3);
      expect(result.metrics.totalFiles).toBe(3);
      expect(result.techStack.some((t) => t.name === 'React')).toBe(true);
      expect(result.analyzedAt).toBeDefined();
    });
  });

  describe('Workspace-Aware Ecosystem Fixtures', () => {
    const dummyRepoMeta: RepositoryMetadata = {
      id: '1',
      owner: 'test',
      name: 'fixture-repo',
      url: 'https://github.com/test/fixture-repo',
      defaultBranch: 'main',
      description: 'Fixture',
      stars: 1,
      forks: 0,
      primaryLanguage: null,
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    };

    const makeBlob = (path: string, size = 100): RawGitTreeItem => ({
      path,
      mode: '100644',
      type: 'blob',
      sha: 'fake-sha',
      size,
    });

    it('Fixture 1: normal single-package repository', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('package.json'),
        makeBlob('src/server.ts'),
        makeBlob('tests/server.test.ts'),
      ];
      const manifestContents = {
        'package.json': JSON.stringify({
          dependencies: { express: '^4.19.2' },
          devDependencies: { jest: '^29.7.0', typescript: '^5.4.5' },
        }),
      };

      const result = analyzeRepositoryData({
        repository: dummyRepoMeta,
        commitSha: 'sha-single',
        rawTree: tree,
        manifestContents,
      });

      expect(result.architecture.isMonorepo).toBe(false);
      expect(result.architecture.workspaces).toHaveLength(0);
      expect(result.techStack.some((t) => t.name === 'Express')).toBe(true);
      expect(result.techStack.some((t) => t.name === 'Jest')).toBe(true);
      expect(result.architecture.primaryEntrypoints).toContain('src/server.ts');
    });

    it('Fixture 2: pnpm monorepo with multiple apps and shared packages', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('pnpm-workspace.yaml'),
        makeBlob('package.json'),
        makeBlob('apps/api/package.json'),
        makeBlob('apps/api/src/server.ts'),
        makeBlob('apps/web/package.json'),
        makeBlob('apps/web/src/main.tsx'),
        makeBlob('packages/shared/package.json'),
        makeBlob('packages/shared/src/index.ts'),
      ];

      const manifestContents = {
        'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n  - "packages/*"',
        'package.json': JSON.stringify({ devDependencies: { turbo: '^1.13.0' } }),
        'apps/api/package.json': JSON.stringify({
          dependencies: { fastify: '^4.26.2', 'drizzle-orm': '^0.30.7' },
        }),
        'apps/web/package.json': JSON.stringify({
          dependencies: { react: '^18.2.0', tailwindcss: '^3.4.1' },
          devDependencies: { vite: '^5.2.0' },
        }),
        'packages/shared/package.json': JSON.stringify({
          dependencies: { zod: '^3.22.4' },
        }),
      };

      const result = analyzeRepositoryData({
        repository: dummyRepoMeta,
        commitSha: 'sha-pnpm',
        rawTree: tree,
        manifestContents,
      });

      expect(result.architecture.isMonorepo).toBe(true);
      expect(result.architecture.monorepoTool).toBe('pnpm workspaces');
      expect(result.architecture.workspaces).toEqual(
        expect.arrayContaining(['apps/api', 'apps/web', 'packages/shared'])
      );

      // Verify nested manifest dependencies are detected and attributed to their workspace
      const fastify = result.techStack.find((t) => t.name === 'Fastify');
      expect(fastify).toBeDefined();
      expect(fastify?.evidence).toContain('apps/api/package.json');

      const react = result.techStack.find((t) => t.name === 'React');
      expect(react).toBeDefined();
      expect(react?.evidence).toContain('apps/web/package.json');

      const zod = result.techStack.find((t) => t.name === 'Zod');
      expect(zod).toBeDefined();
      expect(zod?.evidence).toContain('packages/shared/package.json');

      expect(result.architecture.primaryEntrypoints).toContain('apps/api/src/server.ts');
      expect(result.architecture.primaryEntrypoints).toContain('apps/web/src/main.tsx');
    });

    it('Fixture 3: Python multi-package repository with requirements and pyproject', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('services/api/requirements.txt'),
        makeBlob('services/api/main.py'),
        makeBlob('services/worker/pyproject.toml'),
        makeBlob('services/worker/app.py'),
      ];

      const manifestContents = {
        'services/api/requirements.txt': `
# Web service dependencies
fastapi>=0.110.0
uvicorn[standard]>=0.29.0
sqlalchemy==2.0.29
pytest>=8.1.1
`,
        'services/worker/pyproject.toml': `
[project]
name = "worker"
dependencies = [
    "celery>=5.3.6",
    "redis>=5.0.3",
]
`,
      };

      const result = analyzeRepositoryData({
        repository: dummyRepoMeta,
        commitSha: 'sha-py',
        rawTree: tree,
        manifestContents,
      });

      expect(result.architecture.isMonorepo).toBe(true);
      expect(result.techStack.some((t) => t.name === 'Python')).toBe(true);
      expect(result.techStack.some((t) => t.name === 'FastAPI')).toBe(true);
      expect(result.techStack.some((t) => t.name === 'SQLAlchemy')).toBe(true);
      expect(result.techStack.some((t) => t.name === 'Celery')).toBe(true);
      expect(result.techStack.some((t) => t.name === 'Redis')).toBe(true);

      const fastapi = result.techStack.find((t) => t.name === 'FastAPI');
      expect(fastapi?.evidence).toContain('services/api/requirements.txt');
    });

    it('Fixture 4: Cargo workspace with member crates', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('Cargo.toml'),
        makeBlob('crates/server/Cargo.toml'),
        makeBlob('crates/server/src/main.rs'),
        makeBlob('crates/core/Cargo.toml'),
        makeBlob('crates/core/src/lib.rs'),
      ];

      const manifestContents = {
        'Cargo.toml': `
[workspace]
members = [
    "crates/server",
    "crates/core",
]
`,
        'crates/server/Cargo.toml': `
[package]
name = "server"
version = "0.1.0"

[dependencies]
axum = "0.7.5"
tokio = { version = "1.38", features = ["full"] }
`,
        'crates/core/Cargo.toml': `
[package]
name = "core"
version = "0.1.0"

[dependencies]
serde = "1.0.203"
`,
      };

      const result = analyzeRepositoryData({
        repository: dummyRepoMeta,
        commitSha: 'sha-cargo',
        rawTree: tree,
        manifestContents,
      });

      expect(result.architecture.isMonorepo).toBe(true);
      expect(result.architecture.monorepoTool).toBe('Cargo workspace');
      expect(result.architecture.workspaces).toContain('crates/server');
      expect(result.architecture.workspaces).toContain('crates/core');

      expect(result.techStack.some((t) => t.name === 'Rust')).toBe(true);
      expect(result.techStack.some((t) => t.name === 'Axum')).toBe(true);
      expect(result.techStack.some((t) => t.name === 'Tokio')).toBe(true);
      expect(result.techStack.some((t) => t.name === 'Serde')).toBe(true);

      const axum = result.techStack.find((t) => t.name === 'Axum');
      expect(axum?.evidence).toContain('crates/server/Cargo.toml');
    });

    it('avoids false positive substring detections', () => {
      // Mentioning "flask" in a random string or comment without dependency declaration
      const manifestContents = {
        'requirements.txt': `
# We used to consider flask-helpers, but now we use something else
requests==2.31.0
`,
      };

      const result = analyzeRepositoryData({
        repository: dummyRepoMeta,
        commitSha: 'sha-clean',
        rawTree: [makeBlob('requirements.txt')],
        manifestContents,
      });

      expect(result.techStack.some((t) => t.name === 'Flask')).toBe(false);
    });
  });

  describe('Evidence-Linked Start Here Reading Guidance & Failure Cases', () => {
    const makeBlob = (path: string, size = 100): RawGitTreeItem => ({
      path,
      mode: '100644',
      type: 'blob',
      sha: 'fake-sha',
      size,
    });

    it('grounds Node library reading guidance in package.json manifest (cors style)', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 500),
        makeBlob('package.json', 300),
        makeBlob('lib/index.js', 1200),
        makeBlob('LICENSE', 200),
        makeBlob('HISTORY.md', 400),
        makeBlob('test/cors.js', 800),
      ];

      const manifestContents = {
        'package.json': JSON.stringify({
          name: 'cors',
          version: '2.8.5',
          main: './lib/index.js',
          scripts: {
            lint: 'eslint lib test',
            test: 'mocha --reporter spec --check-leaks test/',
          },
          dependencies: {
            'object-assign': '^4',
            vary: '^1',
          },
        }),
      };

      const arch = detectArchitecture(tree, manifestContents);

      expect(arch.readingGuidance).toBeDefined();
      const guidance = arch.readingGuidance!;
      expect(guidance).toHaveLength(3);

      // Step 1: README
      expect(guidance[0]).toMatchObject({
        step: 1,
        path: 'README.md',
        role: 'overview',
        rationale: expect.stringContaining('Start here'),
        evidence: expect.stringContaining('Root documentation file'),
        evidenceSource: 'structure',
      });

      // Step 2: package.json
      expect(guidance[1]).toMatchObject({
        step: 2,
        path: 'package.json',
        role: 'root-manifest',
        rationale: expect.stringContaining('Root package manifest'),
        evidence: expect.stringContaining('package.json (cors) declares 2 dependencies'),
        evidenceSource: 'manifest',
      });
      expect(guidance[1].evidence).toContain('scripts: lint, test');

      // Step 3: lib/index.js (manifest-declared entrypoint)
      expect(guidance[2]).toMatchObject({
        step: 3,
        path: 'lib/index.js',
        role: 'entrypoint',
        rationale: expect.stringContaining('Core module entrypoint'),
        evidence: 'Declared as package main in package.json',
        evidenceSource: 'manifest',
      });
    });

    it('never recommends nonexistent or unresolved manifest entrypoint paths', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 200),
        makeBlob('package.json', 200),
        makeBlob('src/fallback.ts', 500),
      ];

      const manifestContents = {
        'package.json': JSON.stringify({
          name: 'broken-pkg',
          main: './dist/nonexistent-bundle.js',
          bin: './bin/phantom-cli.js',
        }),
      };

      const arch = detectArchitecture(tree, manifestContents);
      const paths = arch.readingGuidance!.map((g) => g.path);

      // Must NOT include the nonexistent manifest paths
      expect(paths).not.toContain('dist/nonexistent-bundle.js');
      expect(paths).not.toContain('bin/phantom-cli.js');

      // Every path recommended MUST exist in tree
      for (const item of arch.readingGuidance!) {
        expect(tree.some((t) => t.path === item.path)).toBe(true);
      }
    });

    it('handles repository without README honestly and renumbers steps contiguously', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('package.json', 200),
        makeBlob('src/index.ts', 500),
        makeBlob('tsconfig.json', 100),
      ];

      const manifestContents = {
        'package.json': JSON.stringify({
          name: 'headless-service',
          main: './src/index.ts',
        }),
      };

      const arch = detectArchitecture(tree, manifestContents);
      expect(arch.readingGuidance).toBeDefined();
      const guidance = arch.readingGuidance!;

      // Step 1 must be package.json (no fake README)
      expect(guidance[0].path).toBe('package.json');
      expect(guidance[0].step).toBe(1);
      expect(guidance[0].role).toBe('root-manifest');

      // Step 2 must be src/index.ts
      expect(guidance[1].path).toBe('src/index.ts');
      expect(guidance[1].step).toBe(2);
      expect(guidance[1].role).toBe('entrypoint');

      // Verify strict sequential 1-indexed numbering with no gaps
      guidance.forEach((item, index) => {
        expect(item.step).toBe(index + 1);
      });
      expect(guidance.some((g) => g.path.toLowerCase().includes('readme'))).toBe(false);
    });

    it('resolves Go multi-service cmd/<service>/main.go entrypoints with convention evidence', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('go.mod', 50),
        makeBlob('cmd/server/main.go', 500),
        makeBlob('cmd/cli/main.go', 400),
        makeBlob('pkg/service/service.go', 300),
      ];

      const manifestContents = {
        'go.mod': 'module github.com/acme/platform\n\ngo 1.22.0\n',
      };

      const arch = detectArchitecture(tree, manifestContents);
      expect(arch.primaryEntrypoints).toContain('cmd/server/main.go');

      const guidance = arch.readingGuidance!;
      const goModItem = guidance.find((g) => g.path === 'go.mod');
      expect(goModItem).toBeDefined();
      expect(goModItem?.evidence).toBe('go.mod declares module github.com/acme/platform (go 1.22.0)');
      expect(goModItem?.evidenceSource).toBe('manifest');

      const serverEntry = guidance.find((g) => g.path === 'cmd/server/main.go');
      expect(serverEntry).toBeDefined();
      expect(serverEntry?.role).toBe('entrypoint');
      expect(serverEntry?.evidenceSource).toBe('convention');
    });

    it('resolves Rust workspace member crates and crate entrypoints', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('Cargo.toml', 100),
        makeBlob('crates/server/src/main.rs', 500),
        makeBlob('crates/core/src/lib.rs', 300),
      ];

      const manifestContents = {
        'Cargo.toml': `[workspace]
members = [
    "crates/server",
    "crates/core",
]
`,
      };

      const arch = detectArchitecture(tree, manifestContents);
      expect(arch.isMonorepo).toBe(true);

      const guidance = arch.readingGuidance!;
      expect(guidance[0].path).toBe('README.md');
      expect(guidance[1].path).toBe('Cargo.toml');
      expect(guidance[1].evidence).toContain('Cargo.toml declares');
      expect(guidance[1].evidence).toContain('workspace members');

      const serverEntry = guidance.find((g) => g.path === 'crates/server/src/main.rs');
      expect(serverEntry).toBeDefined();
      expect(serverEntry?.role).toBe('entrypoint');
    });

    it('strictly excludes tests, fixtures, and mocks from entrypoints and guidance', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('package.json', 100),
        makeBlob('src/index.ts', 500),
        makeBlob('test/index.test.ts', 200),
        makeBlob('__tests__/server.spec.ts', 200),
        makeBlob('fixtures/mock-server/src/index.ts', 200),
      ];

      const arch = detectArchitecture(tree, {});
      expect(arch.primaryEntrypoints).not.toContain('test/index.test.ts');
      expect(arch.primaryEntrypoints).not.toContain('__tests__/server.spec.ts');
      expect(arch.primaryEntrypoints).not.toContain('fixtures/mock-server/src/index.ts');

      const guidancePaths = arch.readingGuidance!.map((g) => g.path);
      expect(guidancePaths).not.toContain('test/index.test.ts');
      expect(guidancePaths).not.toContain('fixtures/mock-server/src/index.ts');
    });

    it('qualifies App.tsx as an entrypoint only when supported by frontend structure', () => {
      // 1. App.tsx without frontend structure or manifest: should NOT be an entrypoint
      const backendTree: RawGitTreeItem[] = [
        makeBlob('package.json', 100),
        makeBlob('backend/App.tsx', 200),
        makeBlob('backend/server.ts', 300),
      ];
      const backendArch = detectArchitecture(backendTree, {});
      expect(backendArch.primaryEntrypoints).not.toContain('backend/App.tsx');

      // 2. App.tsx in apps/web: should BE an entrypoint
      const frontendTree: RawGitTreeItem[] = [
        makeBlob('package.json', 100),
        makeBlob('apps/web/src/App.tsx', 200),
      ];
      const frontendArch = detectArchitecture(frontendTree, {});
      expect(frontendArch.primaryEntrypoints).toContain('apps/web/src/App.tsx');
    });

    it('recommends database schema landmarks when present', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('package.json', 100),
        makeBlob('src/server.ts', 500),
        makeBlob('drizzle/schema.ts', 400),
      ];

      const arch = detectArchitecture(tree, {});
      const guidance = arch.readingGuidance!;
      const schemaItem = guidance.find((g) => g.path === 'drizzle/schema.ts');

      expect(schemaItem).toBeDefined();
      expect(schemaItem?.role).toBe('configuration');
      expect(schemaItem?.rationale).toContain('Persistence schema');
      expect(schemaItem?.evidence).toContain('Database persistence schema');
    });

    it('handles minimal repository gracefully without inventing landmarks', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('LICENSE', 100),
        makeBlob('data.csv', 500),
      ];

      const arch = detectArchitecture(tree, {});
      expect(arch.primaryEntrypoints).toEqual([]);
      // Should not throw or invent paths
      for (const item of arch.readingGuidance || []) {
        expect(tree.some((t) => t.path === item.path)).toBe(true);
      }
    });

    it('accurately distinguishes Dockerfile image build from docker-compose multi-service orchestration', () => {
      // 1. Dockerfile alone
      const dockerfileTree: RawGitTreeItem[] = [
        makeBlob('package.json', 100),
        makeBlob('src/index.ts', 200),
        makeBlob('Dockerfile', 100),
      ];
      const dockerfileArch = detectArchitecture(dockerfileTree, {});
      const dockerfileItem = dockerfileArch.readingGuidance!.find((g) => g.path === 'Dockerfile');
      expect(dockerfileItem?.rationale).toBe(
        'Container image specification defining build stages, environment setup, and runtime execution.'
      );
      expect(dockerfileItem?.evidence).toBe('Container image build specification (Dockerfile)');

      // 2. docker-compose.yml alone
      const composeTree: RawGitTreeItem[] = [
        makeBlob('package.json', 100),
        makeBlob('src/index.ts', 200),
        makeBlob('docker-compose.yml', 100),
      ];
      const composeArch = detectArchitecture(composeTree, {});
      const composeItem = composeArch.readingGuidance!.find((g) => g.path === 'docker-compose.yml');
      expect(composeItem?.rationale).toBe(
        'Defines multi-service container orchestration, networking, and runtime dependencies.'
      );
      expect(composeItem?.evidence).toBe('Multi-service container orchestration specification (docker-compose.yml)');
    });
  });

  describe('Phase 2 Multi-Repo Validation & Hardening', () => {
    const makeBlob = (path: string, size = 100): RawGitTreeItem => ({
      path,
      mode: '100644',
      type: 'blob',
      sha: 'fake-sha',
      size,
    });

    it('deduplicates workspaces, filters internal barrels & config packages, ranks main.tsx ahead of index.html, and parses shared deps', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 500),
        makeBlob('pnpm-workspace.yaml', 80),
        makeBlob('package.json', 200),
        makeBlob('apps/api/package.json', 200),
        makeBlob('apps/api/src/server.ts', 500),
        makeBlob('apps/api/src/services/analyzer/index.ts', 300),
        makeBlob('apps/web/package.json', 200),
        makeBlob('apps/web/index.html', 150),
        makeBlob('apps/web/src/main.tsx', 200),
        makeBlob('apps/web/src/App.tsx', 400),
        makeBlob('apps/web/src/components/ui/index.ts', 120),
        makeBlob('packages/shared/package.json', 150),
        makeBlob('packages/shared/src/index.ts', 250),
        makeBlob('packages/eslint-config/package.json', 100),
        makeBlob('packages/eslint-config/index.js', 120),
        makeBlob('infra/Dockerfile', 100),
        makeBlob('Dockerfile', 100),
      ];

      const manifestContents = {
        'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n  - "packages/*"',
        'package.json': JSON.stringify({ name: 'archlens-root', private: true }),
        'apps/api/package.json': JSON.stringify({
          name: '@archlens/api',
          dependencies: { '@archlens/shared': 'workspace:*', fastify: '^4.26.0' },
        }),
        'apps/web/package.json': JSON.stringify({
          name: '@archlens/web',
          dependencies: { '@archlens/shared': 'workspace:*', react: '^18.2.0' },
        }),
        'packages/shared/package.json': JSON.stringify({
          name: '@archlens/shared',
          main: 'dist/index.js',
        }),
        'packages/eslint-config/package.json': JSON.stringify({
          name: '@archlens/eslint-config',
          main: 'index.js',
        }),
        'infra/Dockerfile': 'FROM node:20-alpine',
      };

      const arch = detectArchitecture(tree, manifestContents);

      // 1. Deduplicated workspaces: concrete resolved members, NO duplicate apps/* or packages/*, NO Dockerfile-only infra/
      expect(arch.workspaces).toEqual([
        'apps/api',
        'apps/web',
        'packages/eslint-config',
        'packages/shared',
      ]);
      expect(arch.workspaces).not.toContain('apps/*');
      expect(arch.workspaces).not.toContain('packages/*');
      expect(arch.workspaces).not.toContain('infra');

      // 2. Primary entrypoints exclude internal barrels & config-only packages
      expect(arch.primaryEntrypoints).toContain('apps/api/src/server.ts');
      expect(arch.primaryEntrypoints).toContain('apps/web/src/main.tsx');
      expect(arch.primaryEntrypoints).not.toContain('packages/eslint-config/index.js');
      expect(arch.primaryEntrypoints).not.toContain('apps/web/src/components/ui/index.ts');
      expect(arch.primaryEntrypoints).not.toContain('apps/api/src/services/analyzer/index.ts');

      // Landmarks also exclude internal barrels and eslint-config
      const landmarkPaths = arch.keyLandmarks.map((lm) => lm.path);
      expect(landmarkPaths).not.toContain('apps/web/src/components/ui/index.ts');
      expect(landmarkPaths).not.toContain('apps/api/src/services/analyzer/index.ts');
      expect(landmarkPaths).not.toContain('packages/eslint-config/index.js');

      // 3. Start Here selects apps/web/src/main.tsx ahead of apps/web/index.html & apps/web/src/App.tsx
      const guidancePaths = arch.readingGuidance!.map((g) => g.path);
      expect(guidancePaths).toContain('apps/api/src/server.ts');
      expect(guidancePaths).toContain('apps/web/src/main.tsx');
      expect(guidancePaths).not.toContain('apps/web/index.html');

      // 4. Shared package evidence comes from parsed dependencies (not raw substring match)
      const sharedStep = arch.readingGuidance!.find(
        (g) => g.path === 'packages/shared/src/index.ts'
      );
      expect(sharedStep?.evidenceSource).toBe('manifest');
      expect(sharedStep?.evidence).toContain("'@archlens/shared'");
      expect(sharedStep?.evidence).toContain('dependencies');
    });

    it('does not invent shared-package manifest dependency evidence from incidental substring match', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('pnpm-workspace.yaml', 50),
        makeBlob('apps/api/package.json', 100),
        makeBlob('apps/api/src/server.ts', 200),
        makeBlob('packages/shared/package.json', 100),
        makeBlob('packages/shared/src/index.ts', 200),
      ];
      const manifestContents = {
        'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n  - "packages/*"',
        'apps/api/package.json': JSON.stringify({
          name: 'api',
          description: 'Contains the word shared in prose only',
          dependencies: { fastify: '^4.0.0' },
        }),
        'packages/shared/package.json': JSON.stringify({
          name: '@acme/shared',
        }),
      };

      const arch = detectArchitecture(tree, manifestContents);
      const sharedStep = arch.readingGuidance!.find(
        (g) => g.path === 'packages/shared/src/index.ts'
      );
      expect(sharedStep).toBeDefined();
      expect(sharedStep?.evidenceSource).toBe('structure');
      expect(sharedStep?.evidence).toBe('Discovered workspace library package in packages/shared');
    });

    it('detects Python FastAPI and Django layouts plus pyproject.toml [project.scripts]', () => {
      // FastAPI app/main.py + pyproject.toml [project.scripts]
      const fastapiTree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('pyproject.toml', 200),
        makeBlob('app/main.py', 400),
        makeBlob('app/cli.py', 250),
        makeBlob('.venv/lib/site-packages/fastapi/main.py', 500),
        makeBlob('__pycache__/main.cpython-312.pyc', 100),
      ];
      const fastapiArch = detectArchitecture(fastapiTree, {
        'pyproject.toml': `[project]
name = "fastapi-service"
dependencies = ["fastapi>=0.110.0"]

[project.scripts]
my-cli = "app.cli:run"
`,
      });

      expect(fastapiArch.primaryEntrypoints).toContain('app/main.py');
      expect(fastapiArch.primaryEntrypoints).toContain('app/cli.py');
      expect(fastapiArch.primaryEntrypoints).not.toContain(
        '.venv/lib/site-packages/fastapi/main.py'
      );
      expect(fastapiArch.readingGuidance!.some((g) => g.path === 'app/main.py')).toBe(true);

      // Django manage.py + wsgi.py
      const djangoTree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('requirements.txt', 100),
        makeBlob('manage.py', 200),
        makeBlob('wsgi.py', 150),
      ];
      const djangoArch = detectArchitecture(djangoTree, {
        'requirements.txt': 'django>=5.0\n',
      });
      expect(djangoArch.primaryEntrypoints).toContain('manage.py');
      expect(djangoArch.primaryEntrypoints).toContain('wsgi.py');
      const manageStep = djangoArch.readingGuidance!.find((g) => g.path === 'manage.py');
      expect(manageStep?.role).toBe('entrypoint');
    });

    it('parses single-line go.work directives and excludes vendor/examples from Go entrypoints', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('go.work', 100),
        makeBlob('svc-a/go.mod', 80),
        makeBlob('svc-a/cmd/api/main.go', 300),
        makeBlob('svc-b/go.mod', 80),
        makeBlob('svc-b/main.go', 300),
        makeBlob('vendor/github.com/pkg/cmd/tool/main.go', 300),
        makeBlob('examples/quickstart/main.go', 200),
      ];

      const arch = detectArchitecture(tree, {
        'go.work': 'go 1.22\nuse ./svc-a\nuse ./svc-b\n',
        'svc-a/go.mod': 'module example.com/svc-a\ngo 1.22',
        'svc-b/go.mod': 'module example.com/svc-b\ngo 1.22',
      });

      expect(arch.isMonorepo).toBe(true);
      expect(arch.monorepoTool).toBe('Go workspaces');
      expect(arch.workspaces).toEqual(['svc-a', 'svc-b']);
      expect(arch.primaryEntrypoints).toContain('svc-a/cmd/api/main.go');
      expect(arch.primaryEntrypoints).toContain('svc-b/main.go');
      expect(arch.primaryEntrypoints).not.toContain('vendor/github.com/pkg/cmd/tool/main.go');
      expect(arch.primaryEntrypoints).not.toContain('examples/quickstart/main.go');
    });

    it('parses Rust [package] name without bin overwrite, detects [[bin]] paths and src/bin/*.rs, and excludes target/', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('Cargo.toml', 250),
        makeBlob('src/lib.rs', 300),
        makeBlob('src/bin/worker.rs', 250),
        makeBlob('custom/runner.rs', 200),
        makeBlob('target/debug/main.rs', 500),
      ];

      const cargoToml = `[package]
name = "core-engine"
version = "0.2.0"

[[bin]]
name = "runner-bin"
path = "custom/runner.rs"

[dependencies]
serde = "1.0"
`;

      const arch = detectArchitecture(tree, { 'Cargo.toml': cargoToml });

      const rootStep = arch.readingGuidance!.find((g) => g.path === 'Cargo.toml');
      expect(rootStep?.evidence).toBe('Cargo.toml declares package core-engine');
      expect(rootStep?.evidence).not.toContain('runner-bin');

      expect(arch.primaryEntrypoints).toContain('custom/runner.rs');
      expect(arch.primaryEntrypoints).toContain('src/bin/worker.rs');
      expect(arch.primaryEntrypoints).toContain('src/lib.rs');
      expect(arch.primaryEntrypoints).not.toContain('target/debug/main.rs');
    });

    it('filters noisy directories at root and nested paths without false-positiving on apps/contest or explicit bin scripts', () => {
      const tree: RawGitTreeItem[] = [
        makeBlob('README.md', 100),
        makeBlob('package.json', 200),
        makeBlob('apps/contest/package.json', 100),
        makeBlob('apps/contest/src/index.ts', 400),
        makeBlob('dist/index.js', 500),
        makeBlob('.next/server.js', 500),
        makeBlob('vendor/lib/index.js', 500),
        makeBlob('examples/demo/index.ts', 300),
        makeBlob('scripts/build-helper.js', 200),
        makeBlob('scripts/cli.js', 300),
      ];

      const arch = detectArchitecture(tree, {
        'package.json': JSON.stringify({
          name: 'noisy-repo',
          bin: { 'my-cli': './scripts/cli.js' },
        }),
        'apps/contest/package.json': JSON.stringify({ name: 'contest-app' }),
      });

      // Legitimate apps/contest/src/index.ts must NOT be excluded by '/test' substring!
      expect(arch.primaryEntrypoints).toContain('apps/contest/src/index.ts');
      // Explicit package.json bin targeting committed scripts/cli.js IS allowed
      expect(arch.primaryEntrypoints).toContain('scripts/cli.js');
      // Heuristic noise strictly excluded
      expect(arch.primaryEntrypoints).not.toContain('dist/index.js');
      expect(arch.primaryEntrypoints).not.toContain('.next/server.js');
      expect(arch.primaryEntrypoints).not.toContain('vendor/lib/index.js');
      expect(arch.primaryEntrypoints).not.toContain('examples/demo/index.ts');
      expect(arch.primaryEntrypoints).not.toContain('scripts/build-helper.js');
    });

    it('normalizes Dockerfile FROM evidence without duplicating FROM FROM', () => {
      const tree = [makeBlob('Dockerfile', 120)];
      const detections = detectTechStack(tree, {
        Dockerfile: 'FROM   node:20-alpine\nWORKDIR /app',
      });

      const nodeRuntime = detections.find((d) => d.category === 'runtime' && d.name === 'Node.js');
      expect(nodeRuntime).toBeDefined();
      expect(nodeRuntime?.version).toBe('20-alpine');
      expect(nodeRuntime?.evidence).toBe('Dockerfile -> FROM node:20-alpine');
      expect(nodeRuntime?.evidence).not.toContain('FROM FROM');
    });
  });
});

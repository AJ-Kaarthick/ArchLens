import type { TechStackDetection } from '@archlens/shared';
import type { EcosystemPlugin } from './types.js';

const PYTHON_PACKAGES: Record<string, { name: string; category: TechStackDetection['category'] }> = {
  fastapi: { name: 'FastAPI', category: 'framework' },
  django: { name: 'Django', category: 'framework' },
  flask: { name: 'Flask', category: 'framework' },
  tornado: { name: 'Tornado', category: 'framework' },
  sanic: { name: 'Sanic', category: 'framework' },
  starlette: { name: 'Starlette', category: 'framework' },
  litestar: { name: 'Litestar', category: 'framework' },
  sqlalchemy: { name: 'SQLAlchemy', category: 'database' },
  alembic: { name: 'Alembic', category: 'database' },
  psycopg2: { name: 'psycopg2', category: 'database' },
  asyncpg: { name: 'asyncpg', category: 'database' },
  pytest: { name: 'Pytest', category: 'testing' },
  celery: { name: 'Celery', category: 'runtime' },
  pydantic: { name: 'Pydantic', category: 'runtime' },
  uvicorn: { name: 'Uvicorn', category: 'runtime' },
  gunicorn: { name: 'Gunicorn', category: 'runtime' },
  redis: { name: 'Redis', category: 'database' },
};

export function parsePyprojectScripts(
  content: string,
  manifestPath: string,
  pathsSet: Set<string>
): Array<{ command: string; path: string }> {
  const results: Array<{ command: string; path: string }> = [];
  const manifestDir = manifestPath.includes('/')
    ? `${manifestPath.substring(0, manifestPath.lastIndexOf('/'))}/`
    : '';
  const lines = content.split('\n');
  let inScripts = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('[')) {
      inScripts = trimmed === '[project.scripts]' || trimmed === '[tool.poetry.scripts]';
      continue;
    }
    if (!inScripts) continue;

    const match = trimmed.match(/^([a-zA-Z0-9._-]+)\s*=\s*["']([^"']+)["']/);
    if (!match) continue;
    const command = match[1];
    const targetExpr = match[2].split(':')[0].trim();
    if (!targetExpr) continue;
    const modPath = targetExpr.replace(/\./g, '/');

    const candidates = [
      `${manifestDir}${modPath}.py`,
      `${manifestDir}src/${modPath}.py`,
      `${manifestDir}${modPath}/__init__.py`,
      `${manifestDir}src/${modPath}/__init__.py`,
    ];
    for (const cand of candidates) {
      if (pathsSet.has(cand)) {
        results.push({ command, path: cand });
        break;
      }
    }
  }

  return results;
}

export const pythonEcosystem: EcosystemPlugin = {
  id: 'python',

  detectTechStack(filePath, content, addDetection) {
    if (filePath.endsWith('requirements.txt')) {
      addDetection({
        category: 'language',
        name: 'Python',
        version: null,
        confidence: 'high',
        evidence: filePath,
      });

      const lines = content.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;

        const match = trimmed.match(/^([a-zA-Z0-9_-]+)(?:([=~><!@].*))?$/);
        if (match) {
          const pkg = match[1].toLowerCase();
          const rawVersion = match[2] ? match[2].replace(/^[=~><!@\s]+/, '').trim() : null;

          if (pkg in PYTHON_PACKAGES) {
            const def = PYTHON_PACKAGES[pkg];
            addDetection({
              category: def.category,
              name: def.name,
              version: rawVersion,
              confidence: 'high',
              evidence: `${filePath} -> ${pkg} (${rawVersion || 'unspecified'})`,
            });
          }
        }
      }
    }

    if (filePath.endsWith('pyproject.toml')) {
      addDetection({
        category: 'language',
        name: 'Python',
        version: null,
        confidence: 'high',
        evidence: filePath,
      });

      const lines = content.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;

        for (const [pkg, def] of Object.entries(PYTHON_PACKAGES)) {
          const regex = new RegExp(`(?:^|[\\s"',\\[])${pkg}(?:[=~><!@\\s"',\\]]|$)`, 'i');
          if (regex.test(trimmed)) {
            const versionMatch = trimmed.match(/[=~><^]*\s*([0-9]+\.[0-9]+(?:\.[0-9a-zA-Z]+)?)/);
            const version = versionMatch ? versionMatch[1] : null;

            addDetection({
              category: def.category,
              name: def.name,
              version,
              confidence: 'high',
              evidence: `${filePath} -> ${pkg} (${version || 'unspecified'})`,
            });
          }
        }
      }
    }
  },

  collectDeclaredEntrypoints(ctx) {
    for (const [manifestPath, content] of Object.entries(ctx.manifestContents)) {
      if (ctx.isHardExcluded(manifestPath) || !manifestPath.endsWith('pyproject.toml')) continue;

      const pyScripts = parsePyprojectScripts(content, manifestPath, ctx.pathsSet);
      for (const script of pyScripts) {
        ctx.recordDeclaredTarget(
          script.path,
          `Declared in ${manifestPath} [project.scripts] (${script.command})`
        );
        ctx.addEntrypoint(script.path, true);
      }
    }
  },

  getWorkspaceEntrypointCandidates(wsPrefix) {
    return [
      `${wsPrefix}main.py`,
      `${wsPrefix}app.py`,
      `${wsPrefix}app/main.py`,
      `${wsPrefix}src/main.py`,
      `${wsPrefix}manage.py`,
      `${wsPrefix}wsgi.py`,
      `${wsPrefix}asgi.py`,
    ];
  },

  getIdiomaticEntrypoints() {
    return ['main.py', 'app.py', 'app/main.py', 'src/main.py', 'src/app.py', 'manage.py', 'wsgi.py', 'asgi.py'];
  },

  getDynamicEntrypointPatterns() {
    return [/^src\/[^/]+\/main\.py$/];
  },
};

import { describe, expect, it } from 'vitest';
import type { RawGitTreeItem } from '../github.service.js';
import { extractImportGraph } from './import-graph.js';

function blob(path: string): RawGitTreeItem {
  return { path, mode: '100644', type: 'blob', sha: 'sha', size: 512 };
}

describe('extractImportGraph', () => {
  it('returns undefined when no source files are analyzed', () => {
    expect(extractImportGraph([blob('src/index.ts')], {}, {})).toBeUndefined();
  });

  it('resolves Node/TS relative .js->.ts imports, workspace packages, comment stripping, deduplication, and hotspots', () => {
    const tree: RawGitTreeItem[] = [
      blob('package.json'),
      blob('packages/shared/package.json'),
      blob('packages/shared/src/index.ts'),
      blob('apps/api/package.json'),
      blob('apps/api/src/server.ts'),
      blob('apps/api/src/routes/repos.ts'),
      blob('apps/api/src/services/repo.ts'),
    ];

    const manifests = {
      'packages/shared/package.json': JSON.stringify({
        name: '@acme/shared',
        main: 'dist/index.js',
      }),
    };

    const sources = {
      'apps/api/src/server.ts': `
        // import { fake } from './routes/fake.js';
        /* import { ghost } from './services/ghost.js'; */
        import { registerRepos } from './routes/repos.js';
        import type { Foo } from '@acme/shared';
        import { Foo2 } from '@acme/shared';
        export { helper } from './services/repo.js';
      `,
      'apps/api/src/routes/repos.ts': `
        const shared = require('@acme/shared');
        import { getRepo } from '../services/repo.js';
      `,
      'apps/api/src/services/repo.ts': `
        import '@acme/shared';
        import './repo.js'; // self-import ignored
      `,
    };

    const result = extractImportGraph(tree, manifests, sources, { truncated: false });
    expect(result).toBeDefined();
    expect(result?.analyzedFiles).toBe(3);
    expect(result?.truncated).toBe(false);
    expect(result?.edges).toEqual([
      {
        from: 'apps/api/src/routes/repos.ts',
        to: 'apps/api/src/services/repo.ts',
        specifier: '../services/repo.js',
        ecosystem: 'node',
      },
      {
        from: 'apps/api/src/routes/repos.ts',
        to: 'packages/shared/src/index.ts',
        specifier: '@acme/shared',
        ecosystem: 'node',
      },
      {
        from: 'apps/api/src/server.ts',
        to: 'apps/api/src/routes/repos.ts',
        specifier: './routes/repos.js',
        ecosystem: 'node',
      },
      {
        from: 'apps/api/src/server.ts',
        to: 'apps/api/src/services/repo.ts',
        specifier: './services/repo.js',
        ecosystem: 'node',
      },
      {
        from: 'apps/api/src/server.ts',
        to: 'packages/shared/src/index.ts',
        specifier: '@acme/shared',
        ecosystem: 'node',
      },
      {
        from: 'apps/api/src/services/repo.ts',
        to: 'packages/shared/src/index.ts',
        specifier: '@acme/shared',
        ecosystem: 'node',
      },
    ]);
    expect(result?.totalEdges).toBe(6);
    expect(result?.hotspots[0]).toEqual({
      path: 'packages/shared/src/index.ts',
      inboundCount: 3,
      outboundCount: 0,
      ecosystem: 'node',
    });
  });

  it('resolves Python relative and package imports while ignoring docstrings and comments', () => {
    const tree: RawGitTreeItem[] = [
      blob('app/__init__.py'),
      blob('app/main.py'),
      blob('app/services/__init__.py'),
      blob('app/services/auth.py'),
      blob('app/utils.py'),
    ];

    const sources = {
      'app/main.py': `
"""
from app.fake import nope
"""
# import app.ignored
from .services import auth
from app.utils import (
  slugify,
)
      `,
      'app/services/auth.py': `
from .. import utils
      `,
    };

    const result = extractImportGraph(tree, {}, sources);
    expect(result?.edges).toEqual([
      {
        from: 'app/main.py',
        to: 'app/services/auth.py',
        specifier: '.services.auth',
        ecosystem: 'python',
      },
      {
        from: 'app/main.py',
        to: 'app/utils.py',
        specifier: 'app.utils',
        ecosystem: 'python',
      },
      {
        from: 'app/services/auth.py',
        to: 'app/utils.py',
        specifier: '..utils',
        ecosystem: 'python',
      },
    ]);
    expect(result?.hotspots[0]).toMatchObject({
      path: 'app/utils.py',
      inboundCount: 2,
      ecosystem: 'python',
    });
  });

  it('resolves Go internal module imports using go.mod module prefix', () => {
    const tree: RawGitTreeItem[] = [
      blob('go.mod'),
      blob('cmd/api/main.go'),
      blob('internal/config/config.go'),
      blob('internal/store/db.go'),
    ];

    const manifests = {
      'go.mod': 'module github.com/acme/service\n\ngo 1.22\n',
    };

    const sources = {
      'cmd/api/main.go': `
package main
import (
  "fmt"
  "github.com/acme/service/internal/config"
  store "github.com/acme/service/internal/store"
)
// import "github.com/acme/service/internal/ghost"
      `,
    };

    const result = extractImportGraph(tree, manifests, sources);
    expect(result?.edges).toEqual([
      {
        from: 'cmd/api/main.go',
        to: 'internal/config/config.go',
        specifier: 'github.com/acme/service/internal/config',
        ecosystem: 'go',
      },
      {
        from: 'cmd/api/main.go',
        to: 'internal/store/db.go',
        specifier: 'github.com/acme/service/internal/store',
        ecosystem: 'go',
      },
    ]);
  });

  it('resolves Rust crate:: use statements and mod declarations', () => {
    const tree: RawGitTreeItem[] = [
      blob('Cargo.toml'),
      blob('src/lib.rs'),
      blob('src/config.rs'),
      blob('src/services/mod.rs'),
      blob('src/services/auth.rs'),
    ];

    const manifests = {
      'Cargo.toml': '[package]\nname = "demo"\n',
    };

    const sources = {
      'src/lib.rs': `
mod config;
pub mod services;
      `,
      'src/services/auth.rs': `
use crate::config::Settings;
// use crate::ignored::Missing;
      `,
    };

    const result = extractImportGraph(tree, manifests, sources);
    expect(result?.edges).toEqual([
      {
        from: 'src/lib.rs',
        to: 'src/config.rs',
        specifier: 'mod config',
        ecosystem: 'rust',
      },
      {
        from: 'src/lib.rs',
        to: 'src/services/mod.rs',
        specifier: 'mod services',
        ecosystem: 'rust',
      },
      {
        from: 'src/services/auth.rs',
        to: 'src/config.rs',
        specifier: 'crate::config::Settings',
        ecosystem: 'rust',
      },
    ]);
    expect(result?.hotspots[0]).toMatchObject({
      path: 'src/config.rs',
      inboundCount: 2,
      ecosystem: 'rust',
    });
  });
});

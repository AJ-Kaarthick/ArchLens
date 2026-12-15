import { describe, expect, it } from 'vitest';
import type { RawGitTreeItem } from '../github.service.js';
import { MAX_IMPORT_SOURCE_BYTES, selectSourcePathsToFetch } from './source-selector.js';

function blob(path: string, size = 1024): RawGitTreeItem {
  return { path, mode: '100644', type: 'blob', sha: 'sha', size };
}

describe('selectSourcePathsToFetch', () => {
  it('prioritizes entrypoints and source landmarks, excludes tests/vendor/oversized files, and enforces maxFiles', () => {
    const tree: RawGitTreeItem[] = [
      blob('node_modules/pkg/index.js', 500),
      blob('dist/server.js', 500),
      blob('src/server.test.ts', 500),
      blob('tests/helper.py', 500),
      blob('pkg/service_test.go', 500),
      blob('src/huge.ts', MAX_IMPORT_SOURCE_BYTES + 1),
      blob('README.md', 500),
      blob('docs/guide.ts', 500),
      blob('src/db/schema.ts', 500),
      blob('src/utils/a.ts', 500),
      blob('src/routes/b.ts', 500),
      blob('src/server.ts', 500),
      ...Array.from({ length: 25 }, (_, i) => blob(`src/mod-${String(i).padStart(2, '0')}.ts`, 400)),
    ];

    const result = selectSourcePathsToFetch(
      tree,
      {
        entrypoints: ['src/server.ts'],
        landmarks: [
          { path: 'README.md', name: 'README.md', type: 'doc' },
          { path: 'src/db/schema.ts', name: 'schema.ts', type: 'config' },
        ],
      },
      20
    );

    expect(result.truncated).toBe(true);
    expect(result.paths).toHaveLength(20);
    expect(result.paths[0]).toBe('src/server.ts');
    expect(result.paths[1]).toBe('src/db/schema.ts');
    expect(result.paths).not.toContain('README.md');
    expect(result.paths).not.toContain('src/huge.ts');
    expect(result.paths).not.toContain('src/server.test.ts');
    expect(result.paths).not.toContain('tests/helper.py');
    expect(result.paths).not.toContain('pkg/service_test.go');
    expect(result.paths).not.toContain('node_modules/pkg/index.js');
    expect(result.paths).not.toContain('dist/server.js');
  });

  it('returns truncated: false when eligible source files fit within budget', () => {
    const tree: RawGitTreeItem[] = [blob('main.go'), blob('cmd/api/handler.go')];
    const result = selectSourcePathsToFetch(tree, { entrypoints: ['main.go'] }, 20);

    expect(result.truncated).toBe(false);
    expect(result.paths).toEqual(['main.go', 'cmd/api/handler.go']);
  });
});

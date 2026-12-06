import { describe, it, expect } from 'vitest';
import { inferLanguage, tokenizeCodeLines } from './codeTokenizer.js';

describe('codeTokenizer (XSS-safe deterministic lexical highlighter)', () => {
  it('infers supported languages from extension and filename', () => {
    expect(inferLanguage(null, 'apps/api/src/server.ts')).toBe('typescript');
    expect(inferLanguage(null, 'lib/index.js')).toBe('javascript');
    expect(inferLanguage(null, 'package.json')).toBe('json');
    expect(inferLanguage(null, 'pnpm-workspace.yaml')).toBe('yaml');
    expect(inferLanguage(null, 'Cargo.toml')).toBe('toml');
    expect(inferLanguage(null, 'app/main.py')).toBe('python');
    expect(inferLanguage(null, 'cmd/server/main.go')).toBe('go');
    expect(inferLanguage(null, 'src/lib.rs')).toBe('rust');
    expect(inferLanguage(null, 'Dockerfile')).toBe('dockerfile');
    expect(inferLanguage(null, 'drizzle/0002_pgvector_extension.sql')).toBe('sql');
    expect(inferLanguage(null, 'src/styles.css')).toBe('css');
    expect(inferLanguage(null, 'index.html')).toBe('html');
    expect(inferLanguage(null, 'data.unknown')).toBeNull();
  });

  it('tokenizes TypeScript keywords, types, strings, numbers, and multi-line comments', () => {
    const code = [
      '/* header',
      ' * comment */',
      'export const count: number = 42;',
      'const label = "hello"; // inline',
    ].join('\n');

    const lines = tokenizeCodeLines(code, 'typescript');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toEqual([{ type: 'comment', value: '/* header' }]);
    expect(lines[1]).toEqual([{ type: 'comment', value: ' * comment */' }]);

    expect(lines[2].some((t) => t.type === 'keyword' && t.value === 'export')).toBe(true);
    expect(lines[2].some((t) => t.type === 'keyword' && t.value === 'const')).toBe(true);
    expect(lines[2].some((t) => t.type === 'type' && t.value === 'number')).toBe(true);
    expect(lines[2].some((t) => t.type === 'number' && t.value === '42')).toBe(true);

    expect(lines[3].some((t) => t.type === 'string' && t.value === '"hello"')).toBe(true);
    expect(lines[3].some((t) => t.type === 'comment' && t.value === '// inline')).toBe(true);
  });

  it('tokenizes Python, Go, Rust, SQL, and Dockerfile deterministically', () => {
    const py = tokenizeCodeLines('def greet(name: str) -> str:\n    return "hi"', 'python');
    expect(py[0].some((t) => t.type === 'keyword' && t.value === 'def')).toBe(true);
    expect(py[0].some((t) => t.type === 'type' && t.value === 'str')).toBe(true);

    const go = tokenizeCodeLines('package main\nfunc main() {}', 'go');
    expect(go[0].some((t) => t.type === 'keyword' && t.value === 'package')).toBe(true);
    expect(go[1].some((t) => t.type === 'keyword' && t.value === 'func')).toBe(true);

    const sql = tokenizeCodeLines('CREATE EXTENSION IF NOT EXISTS vector; -- pgvector', 'sql');
    expect(sql[0].some((t) => t.type === 'keyword' && t.value === 'CREATE')).toBe(true);
    expect(sql[0].some((t) => t.type === 'comment' && t.value === '-- pgvector')).toBe(true);

    const docker = tokenizeCodeLines('FROM node:20-alpine\nWORKDIR /app', 'dockerfile');
    expect(docker[0].some((t) => t.type === 'keyword' && t.value === 'FROM')).toBe(true);
    expect(docker[1].some((t) => t.type === 'keyword' && t.value === 'WORKDIR')).toBe(true);
  });

  it('falls back to plain tokens for unknown languages and preserves literal HTML strings without mutation', () => {
    const rawHtmlPayload = '<script>alert("xss")</script>';
    const unknownTokens = tokenizeCodeLines(rawHtmlPayload, null, 'notes.custom');
    expect(unknownTokens).toEqual([[{ type: 'plain', value: rawHtmlPayload }]]);

    const tsTokens = tokenizeCodeLines(`const x = "${rawHtmlPayload}";`, 'typescript');
    const reconstructed = tsTokens[0].map((t) => t.value).join('');
    expect(reconstructed).toBe(`const x = "${rawHtmlPayload}";`);
  });
});

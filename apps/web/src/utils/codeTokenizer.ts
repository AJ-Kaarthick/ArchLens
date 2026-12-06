export type TokenType =
  | 'plain'
  | 'comment'
  | 'string'
  | 'number'
  | 'keyword'
  | 'type'
  | 'punctuation';

export interface CodeToken {
  type: TokenType;
  value: string;
}

interface LanguageGrammar {
  lineComment?: string;
  blockCommentStart?: string;
  blockCommentEnd?: string;
  keywords: Set<string>;
  types: Set<string>;
  allowBacktickStrings?: boolean;
  caseInsensitiveKeywords?: boolean;
}

const JS_TS_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'of',
  'package',
  'private',
  'protected',
  'public',
  'readonly',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);

const JS_TS_TYPES = new Set([
  'any',
  'bigint',
  'boolean',
  'never',
  'number',
  'object',
  'string',
  'symbol',
  'unknown',
  'Array',
  'Map',
  'Promise',
  'Record',
  'Set',
  'Partial',
  'Required',
  'Readonly',
  'Buffer',
]);

const PYTHON_KEYWORDS = new Set([
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'False',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'None',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'True',
  'try',
  'while',
  'with',
  'yield',
]);

const PYTHON_TYPES = new Set(['bool', 'dict', 'float', 'int', 'list', 'set', 'str', 'tuple', 'Any', 'Optional']);

const GO_KEYWORDS = new Set([
  'break',
  'case',
  'chan',
  'const',
  'continue',
  'default',
  'defer',
  'else',
  'fallthrough',
  'false',
  'for',
  'func',
  'go',
  'goto',
  'if',
  'import',
  'interface',
  'map',
  'nil',
  'package',
  'range',
  'return',
  'select',
  'struct',
  'switch',
  'true',
  'type',
  'var',
]);

const GO_TYPES = new Set([
  'any',
  'bool',
  'byte',
  'error',
  'float32',
  'float64',
  'int',
  'int32',
  'int64',
  'rune',
  'string',
  'uint',
  'uint32',
  'uint64',
]);

const RUST_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'const',
  'continue',
  'crate',
  'dyn',
  'else',
  'enum',
  'extern',
  'false',
  'fn',
  'for',
  'if',
  'impl',
  'in',
  'let',
  'loop',
  'match',
  'mod',
  'move',
  'mut',
  'pub',
  'ref',
  'return',
  'self',
  'Self',
  'static',
  'struct',
  'super',
  'trait',
  'true',
  'type',
  'unsafe',
  'use',
  'where',
  'while',
]);

const RUST_TYPES = new Set([
  'bool',
  'char',
  'f32',
  'f64',
  'i32',
  'i64',
  'isize',
  'Option',
  'Result',
  'str',
  'String',
  'u8',
  'u32',
  'u64',
  'usize',
  'Vec',
]);

const DOCKERFILE_KEYWORDS = new Set([
  'ADD',
  'ARG',
  'CMD',
  'COPY',
  'ENTRYPOINT',
  'ENV',
  'EXPOSE',
  'FROM',
  'HEALTHCHECK',
  'LABEL',
  'MAINTAINER',
  'ONBUILD',
  'RUN',
  'SHELL',
  'STOPSIGNAL',
  'USER',
  'VOLUME',
  'WORKDIR',
  'AS',
]);

const SQL_KEYWORDS = new Set([
  'ADD',
  'ALTER',
  'AND',
  'AS',
  'ASC',
  'BEGIN',
  'BY',
  'CASCADE',
  'CASE',
  'CHECK',
  'COLUMN',
  'COMMIT',
  'CONSTRAINT',
  'CREATE',
  'DEFAULT',
  'DELETE',
  'DESC',
  'DISTINCT',
  'DROP',
  'ELSE',
  'END',
  'EXISTS',
  'EXTENSION',
  'FALSE',
  'FOREIGN',
  'FROM',
  'GROUP',
  'HAVING',
  'IF',
  'IN',
  'INDEX',
  'INNER',
  'INSERT',
  'INTO',
  'IS',
  'JOIN',
  'KEY',
  'LEFT',
  'LIMIT',
  'NOT',
  'NULL',
  'ON',
  'OR',
  'ORDER',
  'PRIMARY',
  'REFERENCES',
  'RETURNING',
  'RIGHT',
  'SELECT',
  'SET',
  'TABLE',
  'THEN',
  'TRUE',
  'UNIQUE',
  'UPDATE',
  'USING',
  'VALUES',
  'WHEN',
  'WHERE',
  'WITH',
]);

const SQL_TYPES = new Set([
  'BIGINT',
  'BOOLEAN',
  'INTEGER',
  'INT',
  'JSON',
  'JSONB',
  'NUMERIC',
  'SERIAL',
  'TEXT',
  'TIMESTAMP',
  'TIMESTAMPTZ',
  'UUID',
  'VARCHAR',
  'VECTOR',
]);

const CSS_KEYWORDS = new Set([
  'important',
  'media',
  'import',
  'keyframes',
  'from',
  'to',
  'inherit',
  'initial',
  'unset',
  'none',
  'auto',
  'flex',
  'grid',
  'block',
  'inline',
]);

const GRAMMARS: Record<string, LanguageGrammar> = {
  typescript: {
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    keywords: JS_TS_KEYWORDS,
    types: JS_TS_TYPES,
    allowBacktickStrings: true,
  },
  javascript: {
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    keywords: JS_TS_KEYWORDS,
    types: new Set(['Array', 'Map', 'Promise', 'Set', 'Buffer']),
    allowBacktickStrings: true,
  },
  json: {
    keywords: new Set(['true', 'false', 'null']),
    types: new Set(),
  },
  yaml: {
    lineComment: '#',
    keywords: new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off']),
    types: new Set(),
  },
  toml: {
    lineComment: '#',
    keywords: new Set(['true', 'false']),
    types: new Set(),
  },
  python: {
    lineComment: '#',
    keywords: PYTHON_KEYWORDS,
    types: PYTHON_TYPES,
  },
  go: {
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    keywords: GO_KEYWORDS,
    types: GO_TYPES,
    allowBacktickStrings: true,
  },
  rust: {
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    keywords: RUST_KEYWORDS,
    types: RUST_TYPES,
  },
  dockerfile: {
    lineComment: '#',
    keywords: DOCKERFILE_KEYWORDS,
    types: new Set(),
    caseInsensitiveKeywords: true,
  },
  sql: {
    lineComment: '--',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    keywords: SQL_KEYWORDS,
    types: SQL_TYPES,
    caseInsensitiveKeywords: true,
  },
  css: {
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    keywords: CSS_KEYWORDS,
    types: new Set(),
  },
  html: {
    blockCommentStart: '<!--',
    blockCommentEnd: '-->',
    keywords: new Set(),
    types: new Set(),
  },
};

export function inferLanguage(language?: string | null, filePath?: string): string | null {
  if (language && GRAMMARS[language]) {
    return language;
  }
  if (!filePath) return null;
  const base = filePath.split('/').pop()?.toLowerCase() || '';
  if (base === 'dockerfile' || base.startsWith('dockerfile.') || base.endsWith('.dockerfile')) {
    return 'dockerfile';
  }
  const dot = base.lastIndexOf('.');
  if (dot === -1) return null;
  const ext = base.slice(dot + 1);
  if (['ts', 'tsx', 'mts', 'cts'].includes(ext)) return 'typescript';
  if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'javascript';
  if (['json', 'jsonc'].includes(ext)) return 'json';
  if (['yml', 'yaml'].includes(ext)) return 'yaml';
  if (ext === 'toml') return 'toml';
  if (['py', 'pyw'].includes(ext)) return 'python';
  if (ext === 'go') return 'go';
  if (ext === 'rs') return 'rust';
  if (ext === 'sql') return 'sql';
  if (['css', 'scss', 'less'].includes(ext)) return 'css';
  if (['html', 'htm', 'svg', 'xml'].includes(ext)) return 'html';
  return null;
}

function pushToken(tokens: CodeToken[], type: TokenType, value: string): void {
  if (!value) return;
  const prev = tokens[tokens.length - 1];
  if (prev && prev.type === type) {
    prev.value += value;
  } else {
    tokens.push({ type, value });
  }
}

const PUNCTUATION_CHARS = new Set('{}[]().,:;=<>+-*/!&|?@');

/**
 * Pure, XSS-safe line-by-line lexical tokenizer for React span rendering.
 * Never outputs HTML markup. Falls back cleanly to plain text for unknown languages.
 */
export function tokenizeCodeLines(
  content: string,
  language?: string | null,
  filePath?: string
): CodeToken[][] {
  if (content === '') {
    return [];
  }

  const lines = content.split('\n');
  const resolvedLang = inferLanguage(language, filePath);
  const grammar = resolvedLang ? GRAMMARS[resolvedLang] : undefined;

  if (!grammar) {
    return lines.map((line) => [{ type: 'plain', value: line }]);
  }

  const result: CodeToken[][] = [];
  let inBlockComment = false;

  for (const rawLine of lines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const tokens: CodeToken[] = [];
    let i = 0;

    while (i < line.length) {
      if (inBlockComment && grammar.blockCommentEnd) {
        const endIdx = line.indexOf(grammar.blockCommentEnd, i);
        if (endIdx === -1) {
          pushToken(tokens, 'comment', line.slice(i));
          i = line.length;
        } else {
          const endPos = endIdx + grammar.blockCommentEnd.length;
          pushToken(tokens, 'comment', line.slice(i, endPos));
          i = endPos;
          inBlockComment = false;
        }
        continue;
      }

      if (grammar.blockCommentStart && line.startsWith(grammar.blockCommentStart, i)) {
        const startLen = grammar.blockCommentStart.length;
        const endIdx = grammar.blockCommentEnd
          ? line.indexOf(grammar.blockCommentEnd, i + startLen)
          : -1;
        if (endIdx === -1) {
          pushToken(tokens, 'comment', line.slice(i));
          i = line.length;
          inBlockComment = true;
        } else {
          const endPos = endIdx + (grammar.blockCommentEnd?.length ?? 0);
          pushToken(tokens, 'comment', line.slice(i, endPos));
          i = endPos;
        }
        continue;
      }

      if (grammar.lineComment && line.startsWith(grammar.lineComment, i)) {
        pushToken(tokens, 'comment', line.slice(i));
        i = line.length;
        continue;
      }

      const ch = line[i];

      // Quoted strings
      if (ch === '"' || ch === "'" || (grammar.allowBacktickStrings && ch === '`')) {
        const quote = ch;
        let j = i + 1;
        while (j < line.length) {
          if (line[j] === '\\' && j + 1 < line.length) {
            j += 2;
            continue;
          }
          if (line[j] === quote) {
            j++;
            break;
          }
          j++;
        }
        pushToken(tokens, 'string', line.slice(i, j));
        i = j;
        continue;
      }

      // Numbers (hex or decimal)
      if (
        (ch >= '0' && ch <= '9') &&
        (i === 0 || !/[a-zA-Z0-9_$]/.test(line[i - 1]))
      ) {
        const numMatch = line.slice(i).match(/^(?:0x[0-9a-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?)/);
        if (numMatch) {
          pushToken(tokens, 'number', numMatch[0]);
          i += numMatch[0].length;
          continue;
        }
      }

      // Identifiers, keywords & types
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$') {
        let j = i + 1;
        while (j < line.length && /[a-zA-Z0-9_$]/.test(line[j])) {
          j++;
        }
        const word = line.slice(i, j);
        const lookup = grammar.caseInsensitiveKeywords ? word.toUpperCase() : word;
        if (grammar.keywords.has(lookup)) {
          pushToken(tokens, 'keyword', word);
        } else if (grammar.types.has(lookup)) {
          pushToken(tokens, 'type', word);
        } else {
          pushToken(tokens, 'plain', word);
        }
        i = j;
        continue;
      }

      // Punctuation
      if (PUNCTUATION_CHARS.has(ch)) {
        pushToken(tokens, 'punctuation', ch);
        i++;
        continue;
      }

      // Whitespace or other characters
      pushToken(tokens, 'plain', ch);
      i++;
    }

    result.push(tokens);
  }

  return result;
}

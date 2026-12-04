import { S } from '@/ui/strings.pl';

export const MAX_SQL_LENGTH = 4000;

export type GuardCode = 'too_long' | 'empty' | 'multiple_statements' | 'not_select' | 'forbidden_keyword' | 'unterminated';
export type GuardResult = { ok: true; sqlToRun: string } | { ok: false; code: GuardCode; messagePl: string };

const FORBIDDEN = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'DROP',
  'ALTER',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'VACUUM',
  'REINDEX',
  'ANALYZE',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'SAVEPOINT',
  'LOAD_EXTENSION',
]);

const MESSAGES: Record<GuardCode, string> = {
  too_long: S.sqlGuard.tooLong,
  empty: S.sqlGuard.empty,
  multiple_statements: S.sqlGuard.multipleStatements,
  not_select: S.sqlGuard.notSelect,
  forbidden_keyword: S.sqlGuard.forbiddenKeyword,
  unterminated: S.sqlGuard.unterminatedString,
};

const reject = (code: GuardCode): GuardResult => ({ ok: false, code, messagePl: MESSAGES[code] });

const CLOSERS: Record<string, string> = { "'": "'", '"': '"', '`': '`', '[': ']' };

/**
 * One pass over the text. Comments become a single space. Quoted spans (strings and quoted
 * identifiers) are kept in `text` but replaced by a placeholder in `code`, so keyword and
 * semicolon checks only see real SQL. Returns null on an unterminated quote or comment.
 */
function scan(sql: string): { text: string; code: string } | null {
  let text = '';
  let code = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === '-' && sql[i + 1] === '-') {
      const nl = sql.indexOf('\n', i);
      i = nl === -1 ? sql.length : nl;
      text += ' ';
      code += ' ';
    } else if (ch === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) return null;
      i = end + 2;
      text += ' ';
      code += ' ';
    } else if (ch in CLOSERS) {
      const close = CLOSERS[ch];
      let j = i + 1;
      for (;;) {
        if (j >= sql.length) return null;
        if (sql[j] === close) {
          if (close !== ']' && sql[j + 1] === close) {
            j += 2; // doubled quote is an escape
            continue;
          }
          break;
        }
        j++;
      }
      text += sql.slice(i, j + 1);
      code += '""';
      i = j + 1;
    } else {
      text += ch;
      code += ch;
      i++;
    }
  }
  return { text, code };
}

function dropTrailingSemicolon(s: string): string {
  const t = s.trimEnd();
  return t.endsWith(';') ? t.slice(0, -1) : s;
}

/** Code-enforced SQL guard (ADR-005 3.2): a single SELECT / WITH statement, wrapped with LIMIT 201. */
export function guardSql(sql: string): GuardResult {
  if (sql.length > MAX_SQL_LENGTH) return reject('too_long');
  const scanned = scan(sql);
  if (!scanned) return reject('unterminated');

  const code = dropTrailingSemicolon(scanned.code).trim();
  const text = dropTrailingSemicolon(scanned.text).trim();
  if (code.includes(';')) return reject('multiple_statements');
  if (!code) return reject('empty');

  const words = [...code.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)];
  const first = words[0];
  if (first?.index !== 0 || !['SELECT', 'WITH'].includes(first[0].toUpperCase())) return reject('not_select');
  for (const w of words) {
    const upper = w[0].toUpperCase();
    if (FORBIDDEN.has(upper)) return reject('forbidden_keyword');
    // REPLACE is allowed only as the scalar function REPLACE(
    if (upper === 'REPLACE' && !/^\s*\(/.test(code.slice(w.index + w[0].length))) return reject('forbidden_keyword');
  }
  return { ok: true, sqlToRun: `SELECT * FROM (${text}) LIMIT 201` };
}

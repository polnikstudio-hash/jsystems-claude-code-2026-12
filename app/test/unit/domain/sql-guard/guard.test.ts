import { describe, expect, it } from 'vitest';
import { guardSql, MAX_SQL_LENGTH } from '@/domain/sql-guard';

function ok(sql: string): string {
  const r = guardSql(sql);
  if (!r.ok) throw new Error(`expected ok, got ${r.code}`);
  return r.sqlToRun;
}
function code(sql: string): string {
  const r = guardSql(sql);
  if (r.ok) throw new Error('expected rejection');
  expect(r.messagePl.length).toBeGreaterThan(0);
  return r.code;
}

describe('guardSql accepts', () => {
  it('wraps a plain SELECT with LIMIT 201', () => {
    expect(ok('SELECT * FROM orders')).toBe('SELECT * FROM (SELECT * FROM orders) LIMIT 201');
  });
  it('removes one trailing semicolon and whitespace', () => {
    expect(ok('SELECT 1 ;  \n')).toBe('SELECT * FROM (SELECT 1) LIMIT 201');
  });
  it('accepts WITH ... SELECT and RECURSIVE, any case', () => {
    expect(ok('with a as (select 1 as x) select x from a')).toContain('with a as');
    expect(ok('WiTh ReCuRsIvE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<5) SELECT n FROM c')).toContain('LIMIT 201');
  });
  it('allows scalar REPLACE(', () => {
    expect(ok("SELECT REPLACE(name,'a','b') FROM products")).toContain("REPLACE(name,'a','b')");
    expect(ok("SELECT replace (name,'a','b') FROM products")).toContain('replace');
  });
  it('ignores semicolons and forbidden words inside string literals', () => {
    expect(ok("SELECT 'a;b' AS x")).toContain("'a;b'");
    expect(ok("SELECT * FROM products WHERE name = 'DELETE FROM x; DROP TABLE y'")).toContain('DROP TABLE y');
    expect(ok("SELECT 'it''s; DELETE' AS x")).toContain("it''s");
    expect(ok('SELECT "a""b" AS x')).toContain('"a""b"');
  });
  it('ignores forbidden words inside quoted identifiers', () => {
    expect(ok('SELECT 1 AS "delete", 2 AS `drop`, 3 AS [update]')).toContain('"delete"');
  });
  it('strips comments and keeps the query valid for wrapping', () => {
    expect(ok('SELECT 1 -- trailing comment')).toBe('SELECT * FROM (SELECT 1) LIMIT 201');
    expect(ok('SELECT /* c */ 1;')).toBe('SELECT * FROM (SELECT   1) LIMIT 201');
    expect(ok("SELECT '--not a comment' AS x")).toContain("'--not a comment'");
    expect(ok('SELECT 1 -- )')).toBe('SELECT * FROM (SELECT 1) LIMIT 201');
  });
  it('accepts exactly the maximum length', () => {
    const sql = `SELECT '${'a'.repeat(MAX_SQL_LENGTH - 10)}'`;
    expect(sql.length).toBeLessThanOrEqual(MAX_SQL_LENGTH);
    expect(guardSql(sql).ok).toBe(true);
  });
});

describe('guardSql rejects', () => {
  it('input over 4000 characters', () => {
    expect(code(`SELECT '${'a'.repeat(MAX_SQL_LENGTH)}'`)).toBe('too_long');
  });
  it('empty input and comment-only input', () => {
    expect(code('   ')).toBe('empty');
    expect(code('-- nothing')).toBe('empty');
    expect(code(';')).toBe('empty');
  });
  it('two statements', () => {
    expect(code('SELECT 1; SELECT 2')).toBe('multiple_statements');
    expect(code('SELECT 1;; ')).toBe('multiple_statements');
    expect(code('SELECT 1; DROP TABLE cases')).toBe('multiple_statements');
  });
  it.each([
    'INSERT INTO cases VALUES (1)',
    'update cases set status=1',
    'DeLeTe FROM cases',
    'DROP TABLE cases',
    'CREATE TABLE t(a)',
    'ALTER TABLE cases ADD x',
    "ATTACH DATABASE 'x' AS y",
    'DETACH y',
    'PRAGMA table_info(cases)',
    'VACUUM',
    'REINDEX',
    'ANALYZE',
    'BEGIN',
    'COMMIT',
    'ROLLBACK',
    'SAVEPOINT a',
    'REPLACE INTO cases VALUES (1)',
  ])('statement %s', (sql) => {
    expect(code(sql)).toBe('not_select');
  });
  it('forbidden keywords hidden inside a WITH or subquery', () => {
    expect(code('WITH a AS (SELECT 1) DELETE FROM cases')).toBe('forbidden_keyword');
    expect(code("SELECT load_extension('x')")).toBe('forbidden_keyword');
    expect(code('SELECT 1 FROM (SELECT 1 AS insert_x) WHERE 1=1 AND pragma = 1')).toBe('forbidden_keyword');
  });
  it('does not treat longer identifiers as keywords', () => {
    expect(ok('SELECT updated_at, created_at FROM cases')).toContain('updated_at');
  });
  it('REPLACE as a keyword (OR REPLACE, bare)', () => {
    expect(code('WITH a AS (SELECT 1) INSERT OR REPLACE INTO t SELECT 1')).toBe('forbidden_keyword');
    expect(code('WITH a AS (SELECT 1) REPLACE INTO t SELECT 1')).toBe('forbidden_keyword');
    expect(code('SELECT 1 WHERE 1 = replace')).toBe('forbidden_keyword');
  });
  it('comment-hidden DELETE is not hidden', () => {
    expect(code('SELECT 1 /* x */; DELETE FROM cases')).toBe('multiple_statements');
    expect(code('/* SELECT */ DELETE FROM cases')).toBe('not_select');
    expect(code('SELECT 1 FROM t WHERE a = 1 /* ok */ OR delete = 1')).toBe('forbidden_keyword');
  });
  it('unterminated strings and block comments', () => {
    expect(code("SELECT 'abc")).toBe('unterminated');
    expect(code('SELECT 1 /* never closed')).toBe('unterminated');
    expect(code('SELECT "abc')).toBe('unterminated');
    expect(code('SELECT [abc')).toBe('unterminated');
  });
  it('does not start with SELECT or WITH', () => {
    expect(code('EXPLAIN SELECT 1')).toBe('not_select');
    expect(code('(SELECT 1)')).toBe('not_select');
    expect(code('123')).toBe('not_select');
  });
});

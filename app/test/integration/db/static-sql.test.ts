import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dbDir = path.resolve(import.meta.dirname, '../../../src/server/db');
const PATTERN = /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO)\s+(?:main\.)?"?(?:products|customers|orders|order_items|complaints)"?\b/i;

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

describe('sample tables are read-only for app SQL (AC-50)', () => {
  it('finds no INSERT/UPDATE/DELETE on sample tables in src/server/db', () => {
    const sources = files(dbDir).filter((f) => /\.(ts|sql)$/.test(f));
    expect(sources.length).toBeGreaterThan(3);
    const offenders = sources.filter((f) => PATTERN.test(fs.readFileSync(f, 'utf-8')));
    expect(offenders).toEqual([]);
  });

  it('the scanner pattern does detect a violation', () => {
    expect(PATTERN.test('UPDATE orders SET status = 1')).toBe(true);
    expect(PATTERN.test('delete from  complaints where 1')).toBe(true);
    expect(PATTERN.test('INSERT INTO cases (id) VALUES (1)')).toBe(false);
  });
});

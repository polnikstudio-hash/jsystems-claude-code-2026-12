import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDb, disposeTestDb } from '../../helpers/db';

const t = createTestDb();
afterAll(() => disposeTestDb(t));

const csvDir = path.resolve(import.meta.dirname, '../../../../course-materials/exercise-data/csv');
const csvRows = (name: string) => fs.readFileSync(path.join(csvDir, `${name}.csv`), 'utf-8').trim().split(/\r?\n/).length - 1;

describe('sample data loaded by the unchanged loader', () => {
  it.each([
    ['products', 60],
    ['customers', 800],
    ['orders', 5042],
    ['order_items', 6880],
    ['complaints', 435],
  ])('%s has %i rows, matching the CSV', (table, expected) => {
    const n = (t.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    expect(n).toBe(expected);
    expect(csvRows(table)).toBe(expected);
  });
});

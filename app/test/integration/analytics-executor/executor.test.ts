import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  analyticsSessionsRepo,
  runMigrations,
  sqlAuditRepo,
  type Db,
} from '../../../src/server/db';
import { closeAnalyticsExecutors, runAnalyticsQuery, runSql } from '../../../src/server/db/analytics-executor';
import { createTestDb, disposeTestDb, type TestDb } from '../../helpers/db';

const SAMPLE_AND_APP_TABLES = [
  'products',
  'customers',
  'orders',
  'order_items',
  'complaints',
  'cases',
  'case_proposals',
  'case_messages',
];

/** Content checksum of ordered rows (TAC-005-01); the three analytics tables are excluded by design. */
function checksum(db: Db): string {
  const h = crypto.createHash('sha256');
  for (const t of SAMPLE_AND_APP_TABLES) {
    h.update(`#${t}`);
    for (const r of db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()) h.update(JSON.stringify(r));
  }
  return h.digest('hex');
}

let t: TestDb;
let before: string;
const opts = () => ({ dbPath: t.path });

beforeAll(() => {
  t = createTestDb();
  runMigrations(t.db);
  before = checksum(t.db);
});

afterAll(async () => {
  // TAC-005-01: nothing in this suite changed the sample or app tables.
  expect(checksum(t.db)).toBe(before);
  await closeAnalyticsExecutors();
  disposeTestDb(t);
});

describe('runAnalyticsQuery (executor, guard bypassed)', () => {
  it('returns columns and rows', async () => {
    const r = await runAnalyticsQuery('SELECT id, name FROM products ORDER BY id LIMIT 3', opts());
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.columns).toEqual(['id', 'name']);
    expect(r.rowCount).toBe(3);
    expect(r.rows).toHaveLength(3);
    expect(r.truncated).toBe(false);
    expect(Array.isArray(r.rows[0])).toBe(true);
  });

  it('reads the app tables too (AC-64)', async () => {
    const r = await runAnalyticsQuery('SELECT COUNT(*) AS n FROM cases', opts());
    expect(r.status).toBe('ok');
    const v = await runAnalyticsQuery('SELECT COUNT(*) AS n FROM all_complaints', opts());
    expect(v.status).toBe('ok');
  });

  it('truncates at 200 rows when 201 come back', async () => {
    const r = await runAnalyticsQuery('SELECT * FROM (SELECT * FROM orders) LIMIT 201', opts());
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.rows).toHaveLength(200);
    expect(r.rowCount).toBe(200);
    expect(r.truncated).toBe(true);
  });

  it('does not flag exactly 200 rows as truncated', async () => {
    const r = await runAnalyticsQuery('SELECT * FROM (SELECT * FROM orders LIMIT 200) LIMIT 201', opts());
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.rows).toHaveLength(200);
    expect(r.truncated).toBe(false);
  });

  it('caps a runaway unwrapped query at 200 rows', async () => {
    const r = await runAnalyticsQuery('WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c) SELECT n FROM c', opts());
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.rows).toHaveLength(200);
    expect(r.truncated).toBe(true);
  });

  it('reports SQL errors as error results', async () => {
    const r = await runAnalyticsQuery('SELECT * FROM no_such_table', opts());
    expect(r.status).toBe('error');
    if (r.status === 'error') expect(r.errorText).toMatch(/no such table/i);
  });
});

describe('authorizer and read-only connection (guard bypassed)', () => {
  const denied = async (sql: string) => {
    const r = await runAnalyticsQuery(sql, opts());
    expect(r.status).toBe('error');
    return r.status === 'error' ? r.errorText : '';
  };

  it('denies CREATE TEMP TABLE', async () => {
    expect(await denied('CREATE TEMP TABLE x (a INTEGER)')).toMatch(/not authorized|readonly|read-only/i);
  });
  it('denies PRAGMA', async () => {
    expect(await denied('PRAGMA query_only = OFF')).toMatch(/not authorized/i);
    expect(await denied('PRAGMA table_info(cases)')).toMatch(/not authorized/i);
  });
  it('denies UPDATE, INSERT, DELETE, DROP with a read-only or authorization error', async () => {
    expect(await denied("UPDATE cases SET status = 'closed'")).toMatch(/not authorized|readonly|read-only/i);
    expect(await denied('DELETE FROM products')).toMatch(/not authorized|readonly|read-only/i);
    expect(await denied('DROP TABLE cases')).toMatch(/not authorized|readonly|read-only/i);
    expect(await denied("INSERT INTO analytics_sessions (id, created_at) VALUES ('x', 'y')")).toMatch(/not authorized|readonly|read-only/i);
  });
  it('denies ATTACH', async () => {
    expect(await denied("ATTACH DATABASE ':memory:' AS m")).toMatch(/not authorized|readonly|read-only|attach/i);
  });
  it('denies load_extension', async () => {
    expect(await denied("SELECT load_extension('x')")).toMatch(/not authorized|extension|authoriz/i);
  });
});

describe('timeout', () => {
  it('stops a long query within 6 s and the next query works on a recreated worker', async () => {
    const start = Date.now();
    const r = await runAnalyticsQuery(
      'WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c) SELECT COUNT(*) FROM c',
      opts(),
    );
    const took = Date.now() - start;
    expect(r.status).toBe('timeout');
    expect(took).toBeLessThan(6000);
    const next = await runAnalyticsQuery('SELECT 1 AS one', opts());
    expect(next.status).toBe('ok');
  }, 15000);

  it('honours a custom timeout', async () => {
    const r = await runAnalyticsQuery(
      'WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c) SELECT COUNT(*) FROM c',
      { ...opts(), timeoutMs: 300 },
    );
    expect(r.status).toBe('timeout');
  });
});

const RUNAWAY = 'WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c) SELECT COUNT(*) FROM c';

describe('reply size (review finding: one query must not flood memory or the model)', () => {
  it('rejects a single huge cell quickly inside the query process', async () => {
    const start = Date.now();
    const r = await runAnalyticsQuery('SELECT hex(zeroblob(100000000)) AS h FROM (SELECT 1 UNION ALL SELECT 2)', opts());
    expect(r.status).toBe('error');
    expect(Date.now() - start).toBeLessThan(3000);
    expect((await runAnalyticsQuery('SELECT 1 AS one', opts())).status).toBe('ok');
  }, 15000);

  it('rejects a reply over the total size budget even when every cell is small enough', async () => {
    const r = await runAnalyticsQuery(
      'WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n < 200) SELECT hex(zeroblob(40000)) AS h FROM c',
      opts(),
    );
    expect(r.status).toBe('error');
    if (r.status === 'error') expect(r.errorText).toMatch(/too large/i);
  }, 15000);
});

describe('timeout counts from the request, not from the queue (TAC-005-03)', () => {
  it('concurrent runaway queries do not push a later query past its own deadline', async () => {
    const start = Date.now();
    const timed = (sql: string) => runAnalyticsQuery(sql, { ...opts(), timeoutMs: 500 }).then((r) => ({ r, at: Date.now() - start }));
    const [a, b, c] = await Promise.all([timed(RUNAWAY), timed(RUNAWAY), timed('SELECT 1 AS one')]);
    expect(a.r.status).toBe('timeout');
    expect(b.r.status).toBe('timeout');
    for (const x of [a, b, c]) expect(x.at).toBeLessThan(1500);
    expect((await runAnalyticsQuery('SELECT 1 AS one', opts())).status).toBe('ok');
  }, 15000);
});

describe('runSql: guard + executor + audit', () => {
  const deps = () => ({ db: t.db, dbPath: t.path });

  it('writes one audit row per call with the session id (TAC-005-02)', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const base = { sessionId, userQuestion: 'Ile jest produktów?' };

    const ok = await runSql({ ...base, sql: 'SELECT COUNT(*) AS n FROM products;' }, deps());
    expect(ok.status).toBe('ok');
    expect(ok.sqlExecuted).toBe('SELECT * FROM (SELECT COUNT(*) AS n FROM products) LIMIT 201');
    expect(ok.rows[0][0]).toBeGreaterThan(0);

    const rejected = await runSql({ ...base, sql: 'DELETE FROM products' }, deps());
    expect(rejected.status).toBe('rejected');
    expect(rejected.errorText).toBeTruthy();
    expect(rejected.sqlExecuted).toBeNull();

    const err = await runSql({ ...base, sql: 'SELECT * FROM nope' }, deps());
    expect(err.status).toBe('error');
    expect(err.errorText).toMatch(/no such table/i);

    const rows = sqlAuditRepo.listBySession(t.db, sessionId);
    expect(rows.map((r) => r.status)).toEqual(['ok', 'rejected', 'error']);
    for (const r of rows) {
      expect(r.sessionId).toBe(sessionId);
      expect(r.userQuestion).toBe('Ile jest produktów?');
    }
    expect(rows[0]).toMatchObject({ rowCount: 1, truncated: false, sqlSubmitted: 'SELECT COUNT(*) AS n FROM products;' });
    expect(rows[0].sqlExecuted).toBe(ok.sqlExecuted);
    expect(rows[1]).toMatchObject({ sqlExecuted: null, rowCount: null });
    expect(rows[2].errorText).toMatch(/no such table/i);
    expect(rows[0].durationMs).toBeGreaterThanOrEqual(0);
  });

  it('records truncation and timeout', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const base = { sessionId, userQuestion: 'q' };
    const big = await runSql({ ...base, sql: 'SELECT * FROM orders' }, deps());
    expect(big).toMatchObject({ status: 'ok', rowCount: 200, truncated: true });
    expect(big.rows).toHaveLength(200);

    const slow = await runSql(
      { ...base, sql: 'WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c) SELECT COUNT(*) FROM c' },
      { ...deps(), timeoutMs: 400 },
    );
    expect(slow.status).toBe('timeout');
    expect(slow.errorText).toBeTruthy();

    const rows = sqlAuditRepo.listBySession(t.db, sessionId);
    expect(rows.map((r) => r.status)).toEqual(['ok', 'timeout']);
    expect(rows[0]).toMatchObject({ rowCount: 200, truncated: true });
  });

  it('a failing call marked as the last attempt writes exactly one retry_limit row (TAC-005-02)', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const r = await runSql({ sessionId, userQuestion: 'q', sql: 'SELECT bad FROM products' }, { ...deps(), lastAttempt: true });
    expect(r.status).toBe('retry_limit');
    expect(r.errorText).toMatch(/no such column: bad/);
    const rows = sqlAuditRepo.listBySession(t.db, sessionId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'retry_limit', sqlSubmitted: 'SELECT bad FROM products' });
    expect(rows[0].sqlExecuted).toContain('LIMIT 201');

    const rejected = await runSql({ sessionId, userQuestion: 'q', sql: 'DELETE FROM products' }, { ...deps(), lastAttempt: true });
    expect(rejected.status).toBe('retry_limit');
    const ok = await runSql({ sessionId, userQuestion: 'q', sql: 'SELECT 1 AS one' }, { ...deps(), lastAttempt: true });
    expect(ok.status).toBe('ok');
    expect(sqlAuditRepo.listBySession(t.db, sessionId).map((a) => a.status)).toEqual(['retry_limit', 'retry_limit', 'ok']);
  });

  it('serialises concurrent calls and returns each result', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const rs = await Promise.all(
      [1, 2, 3].map((n) => runSql({ sessionId, userQuestion: 'q', sql: `SELECT ${n} AS n` }, deps())),
    );
    expect(rs.map((r) => r.rows[0]?.[0])).toEqual([1, 2, 3]);
    expect(sqlAuditRepo.listBySession(t.db, sessionId)).toHaveLength(3);
  });
});

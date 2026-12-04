import { afterAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../../src/server/db';
import { createTestDb, disposeTestDb } from '../../helpers/db';

const t = createTestDb();
afterAll(() => disposeTestDb(t));

describe('migrations', () => {
  it('are already applied once on the template and are idempotent', () => {
    expect(runMigrations(t.db)).toEqual([]);
    expect(runMigrations(t.db)).toEqual([]);
    const rows = t.db.prepare('SELECT version FROM schema_migrations').all() as { version: string }[];
    expect(rows.map((r) => r.version)).toEqual(['001', '002']);
  });

  it('apply all migrations on a fresh sample-only database and report the version', () => {
    const fresh = createTestDb();
    try {
      fresh.db.exec('DROP VIEW all_complaints; DROP TABLE case_messages; DROP TABLE case_proposals; DROP TABLE cases; DROP TABLE sql_audit_log; DROP TABLE analytics_messages; DROP TABLE analytics_sessions; DROP TABLE schema_migrations;');
      expect(runMigrations(fresh.db)).toEqual(['001', '002']);
      expect(runMigrations(fresh.db)).toEqual([]);
      const n = fresh.db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as { n: number };
      expect(n.n).toBe(2);
    } finally {
      disposeTestDb(fresh);
    }
  });

  it('creates the app tables, view and indexes', () => {
    const names = (type: string) =>
      (t.db.prepare('SELECT name FROM sqlite_master WHERE type = ?').all(type) as { name: string }[]).map((r) => r.name);
    expect(names('table')).toEqual(expect.arrayContaining(['cases', 'case_proposals', 'case_messages', 'schema_migrations']));
    expect(names('view')).toContain('all_complaints');
    expect(names('index')).toEqual(
      expect.arrayContaining([
        'idx_order_items_order_id',
        'idx_complaints_order_id',
        'idx_orders_customer_id',
        'idx_cases_status',
        'idx_cases_customer_id',
      ]),
    );
  });

  it('has foreign keys and WAL enabled on the connection', () => {
    expect((t.db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys).toBe(1);
    expect((t.db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode).toBe('wal');
  });
});

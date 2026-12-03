import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getEnv } from '../env';
import { MIGRATIONS } from './migrations';

export type Db = DatabaseSync;

export function createDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

const KEY = Symbol.for('service-copilot.appDb');
type Holder = { [KEY]?: Db };

/** Lazy singleton from DATABASE_PATH; kept on globalThis to survive dev hot reload. */
export function getAppDb(): Db {
  const g = globalThis as unknown as Holder;
  if (!g[KEY]) g[KEY] = createDb(getEnv().DATABASE_PATH);
  return g[KEY];
}

/** Applies pending migrations in order, each in its own transaction. Returns the versions applied now. */
export function runMigrations(db: Db): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const done = new Set((db.prepare('SELECT version FROM schema_migrations').all() as { version: string }[]).map((r) => r.version));
  const record = db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)');
  const applied: string[] = [];
  for (const m of [...MIGRATIONS].sort((a, b) => a.version.localeCompare(b.version))) {
    if (done.has(m.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(m.sql);
      record.run(m.version, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    applied.push(m.version);
  }
  return applied;
}

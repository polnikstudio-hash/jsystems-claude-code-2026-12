import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createDb, type Db } from '../../src/server/db';
import { TEMPLATE_DB, TMP_DIR } from './template-db';

export interface TestDb {
  db: Db;
  path: string;
}

/** Copies the template DB to a unique temp file and opens it. Never touches app/data/lab.db. */
export function createTestDb(): TestDb {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const file = path.join(TMP_DIR, `db-${process.pid}-${crypto.randomUUID()}.db`);
  fs.copyFileSync(TEMPLATE_DB, file);
  return { db: createDb(file), path: file };
}

/** Closes the connection and removes the temp file and its WAL side files. */
export function disposeTestDb(t: TestDb | undefined): void {
  // A failed beforeEach (for example invalid env) leaves nothing to clean up; do not mask its error.
  if (!t) return;
  try {
    t.db.close();
  } catch {
    /* already closed */
  }
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${t.path}${suffix}`, { force: true });
}

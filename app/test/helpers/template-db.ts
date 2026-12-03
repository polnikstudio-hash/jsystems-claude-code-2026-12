import fs from 'node:fs';
import path from 'node:path';
import { createDb, runMigrations } from '../../src/server/db';
import { defaultLoaderPath, runLoader } from '../../src/server/db/loader';

export const TMP_DIR = path.resolve(import.meta.dirname, '..', '.tmp');
export const TEMPLATE_DB = path.join(TMP_DIR, 'template.db');

/** Builds test/.tmp/template.db once per run: unchanged sample loader + app migrations (ADR-000 D-09). */
export async function prepareTestTemplateDb(): Promise<void> {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${TEMPLATE_DB}${suffix}`, { force: true });
    fs.rmSync(path.join(TMP_DIR, `lab.db${suffix}`), { force: true });
  }
  runLoader(TMP_DIR, defaultLoaderPath(), { quiet: true });
  fs.renameSync(path.join(TMP_DIR, 'lab.db'), TEMPLATE_DB);
  const db = createDb(TEMPLATE_DB);
  try {
    runMigrations(db);
  } finally {
    db.close();
  }
}

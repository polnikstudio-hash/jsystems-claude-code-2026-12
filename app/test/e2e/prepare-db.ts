import fs from 'node:fs';
import path from 'node:path';
import { prepareTestTemplateDb, TEMPLATE_DB, TMP_DIR } from '../helpers/template-db';

/**
 * Fresh E2E database (copy of the loaded sample data + migrations) and empty uploads folder.
 * Run by the Playwright webServer command before the app starts (webServer starts before globalSetup).
 */
async function prepare(): Promise<void> {
  await prepareTestTemplateDb();
  const db = path.join(TMP_DIR, 'e2e.db');
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${db}${suffix}`, { force: true });
  fs.copyFileSync(TEMPLATE_DB, db);
  fs.rmSync(path.join(TMP_DIR, 'e2e-uploads'), { recursive: true, force: true });
}

await prepare();

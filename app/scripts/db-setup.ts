import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDb, runMigrations } from '../src/server/db';
import { runLoader } from '../src/server/db/loader';

const STOP_MSG = 'Zatrzymaj serwer (npm run dev) i uruchom ponownie';
const appDir = path.resolve(import.meta.dirname, '..');
const loaderPath = path.resolve(import.meta.dirname, '../../course-materials/exercise-data/load-sqlite.mjs');
const force = process.argv.includes('--force');

const envFile = path.join(appDir, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const dbPath = path.resolve(appDir, process.env.DATABASE_PATH || './data/lab.db');
const dataDir = path.dirname(dbPath);
const sideFiles = ['', '-wal', '-shm'].map((s) => `${dbPath}${s}`);

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

function caseCount(): number {
  if (!fs.existsSync(dbPath)) return 0;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true, timeout: 2000 });
    const t = db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'cases'").get();
    return t ? (db.prepare('SELECT COUNT(*) AS n FROM cases').get() as { n: number }).n : 0;
  } catch {
    return 0;
  } finally {
    db?.close();
  }
}

function isLockError(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException).code;
  return code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
}

const existing = caseCount();
if (existing > 0 && !force) {
  fail(`Tabela cases zawiera ${existing} wierszy. Ponowne uruchomienie usunie dane aplikacji; użyj --force, aby kontynuować.`);
}

// A held handle (dev server) makes even a rename-to-self fail on Windows.
if (fs.existsSync(dbPath)) {
  try {
    fs.renameSync(dbPath, dbPath);
  } catch (e) {
    if (isLockError(e)) fail(STOP_MSG);
    throw e;
  }
}

try {
  for (const f of sideFiles) fs.rmSync(f, { force: true });
} catch (e) {
  if (isLockError(e)) fail(STOP_MSG);
  throw e;
}

fs.mkdirSync(dataDir, { recursive: true });
runLoader(dataDir, loaderPath);
const loaded = path.join(dataDir, 'lab.db');
if (loaded !== dbPath) fs.renameSync(loaded, dbPath);

const db = createDb(dbPath);
try {
  const applied = runMigrations(db);
  console.log(`Applied migrations: ${applied.join(', ') || '(none)'}`);
  for (const t of ['products', 'customers', 'orders', 'order_items', 'complaints', 'cases']) {
    console.log(`${t}: ${(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n} rows`);
  }
} finally {
  db.close();
}

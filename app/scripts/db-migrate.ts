import fs from 'node:fs';
import path from 'node:path';
import { createDb, runMigrations } from '../src/server/db';

const appDir = path.resolve(import.meta.dirname, '..');
const envFile = path.join(appDir, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const dbPath = path.resolve(appDir, process.env.DATABASE_PATH || './data/lab.db');
if (!fs.existsSync(dbPath)) {
  console.error(`Brak bazy ${dbPath}. Uruchom najpierw: npm run db:setup`);
  process.exit(1);
}
const db = createDb(dbPath);
try {
  const applied = runMigrations(db);
  console.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'No pending migrations.');
} finally {
  db.close();
}

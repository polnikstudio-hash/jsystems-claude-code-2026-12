import { getEnv } from './server/env';
import { initServer } from './server/startup';
import { getAppDb, runMigrations } from './server/db';

// Fail fast: a missing or invalid variable stops the server with a named message.
try {
  getEnv();
  initServer();
  runMigrations(getAppDb());
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

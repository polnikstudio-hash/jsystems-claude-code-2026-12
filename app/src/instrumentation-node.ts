import { getEnv } from './server/env';
import { initServer } from './server/startup';

// Fail fast: a missing or invalid variable stops the server with a named message.
try {
  getEnv();
  initServer();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

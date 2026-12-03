import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** Node-only helper for scripts and tests (not imported by the app runtime). */
export function defaultLoaderPath(): string {
  return path.resolve(import.meta.dirname, '../../../../course-materials/exercise-data/load-sqlite.mjs');
}

/** Runs the unchanged sample loader with `cwd` = dataDir; it creates `lab.db` there. */
export function runLoader(dataDir: string, loaderPath: string, opts: { quiet?: boolean } = {}): void {
  execFileSync(process.execPath, [loaderPath], { cwd: dataDir, stdio: opts.quiet ? 'ignore' : 'inherit' });
}

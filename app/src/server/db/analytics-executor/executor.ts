import { spawn, type ChildProcess } from 'node:child_process';
import readline from 'node:readline';
import { getEnv } from '../../env';
import { CHILD_SOURCE, MAX_CELL, MAX_REPLY } from './child-source';

export const MAX_ROWS = 200;
export const DEFAULT_TIMEOUT_MS = 5000;

export type SqlCell = string | number | null;

export type QueryOutcome =
  | { status: 'ok'; columns: string[]; rows: SqlCell[][]; rowCount: number; truncated: boolean }
  | { status: 'error'; errorText: string }
  | { status: 'timeout' };

export interface ExecutorOptions {
  timeoutMs?: number;
  /** Database file; defaults to DATABASE_PATH. Tests pass a copy. */
  dbPath?: string;
}

type Reply =
  | { id: number; status: 'ok'; columns: string[]; rows: SqlCell[][] }
  | { id: number; status: 'error'; errorText: string };

interface Runner {
  child: ChildProcess;
  listeners: Set<(r: Reply) => void>;
  onExit: Set<() => void>;
}

/** One isolated query process per database file; queries run one at a time; killed and recreated after a timeout. */
class Executor {
  private runner: Runner | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private nextId = 1;

  constructor(private readonly dbPath: string) {}

  private ensureRunner(): Runner {
    if (this.runner) return this.runner;
    const child = spawn(process.execPath, ['--no-warnings', '-e', CHILD_SOURCE, this.dbPath, String(MAX_ROWS + 1), String(MAX_CELL), String(MAX_REPLY)], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const runner: Runner = { child, listeners: new Set(), onExit: new Set() };
    readline.createInterface({ input: child.stdout! }).on('line', (line) => {
      let reply: Reply;
      try {
        reply = JSON.parse(line) as Reply;
      } catch {
        // A malformed line must not throw inside an event handler and take the server down.
        child.kill('SIGKILL');
        return;
      }
      for (const l of [...runner.listeners]) l(reply);
    });
    child.on('exit', () => {
      if (this.runner === runner) this.runner = null;
      for (const l of [...runner.onExit]) l();
    });
    child.on('error', () => child.kill('SIGKILL'));
    child.stdin!.on('error', () => undefined);
    // Do not keep the Node process alive because of an idle query process.
    child.unref();
    (child.stdout as unknown as { unref(): void }).unref();
    (child.stdin as unknown as { unref(): void }).unref();
    this.runner = runner;
    return runner;
  }

  /** Kills the process; resolves once it has exited (Windows keeps the DB file locked until then). */
  private kill(): Promise<void> {
    const r = this.runner;
    this.runner = null;
    if (!r || r.child.exitCode !== null || r.child.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      r.child.once('exit', () => resolve());
      r.child.kill('SIGKILL');
    });
  }

  /** The deadline starts at the request, so time spent waiting behind another query counts (TAC-005-03). */
  run(sqlToRun: string, timeoutMs: number): Promise<QueryOutcome> {
    const deadline = Date.now() + timeoutMs;
    const job = this.queue.then(() => this.execute(sqlToRun, deadline - Date.now()));
    this.queue = job.catch(() => undefined);
    return job;
  }

  private execute(sql: string, timeoutMs: number): Promise<QueryOutcome> {
    if (timeoutMs <= 0) return Promise.resolve({ status: 'timeout' });
    const runner = this.ensureRunner();
    const id = this.nextId++;
    return new Promise<QueryOutcome>((resolve) => {
      let done = false;
      const finish = (outcome: QueryOutcome, discard: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        runner.listeners.delete(onReply);
        runner.onExit.delete(onExit);
        if (discard && this.runner === runner) void this.kill();
        resolve(outcome);
      };
      const onReply = (m: Reply) => {
        if (m.id !== id) return;
        if (m.status === 'error') return finish({ status: 'error', errorText: m.errorText }, false);
        const truncated = m.rows.length > MAX_ROWS;
        const rows = truncated ? m.rows.slice(0, MAX_ROWS) : m.rows;
        finish({ status: 'ok', columns: m.columns, rows, rowCount: rows.length, truncated }, false);
      };
      const onExit = () => finish({ status: 'error', errorText: 'Analytics query process exited unexpectedly' }, false);
      const timer = setTimeout(() => finish({ status: 'timeout' }, true), timeoutMs);
      runner.listeners.add(onReply);
      runner.onExit.add(onExit);
      runner.child.stdin!.write(JSON.stringify({ id, sql }) + '\n');
    });
  }

  close(): Promise<void> {
    return this.kill();
  }
}

const KEY = Symbol.for('service-copilot.analyticsExecutors');
type Holder = { [KEY]?: Map<string, Executor> };

function executors(): Map<string, Executor> {
  const g = globalThis as unknown as Holder;
  return (g[KEY] ??= new Map());
}

/**
 * Runs one already-guarded statement in the isolated read-only process. Does NOT guard: callers
 * must pass `sqlToRun` from guardSql (tests also use it to bypass the guard on purpose).
 */
export function runAnalyticsQuery(sqlToRun: string, options: ExecutorOptions = {}): Promise<QueryOutcome> {
  const dbPath = options.dbPath ?? getEnv().DATABASE_PATH;
  const map = executors();
  let ex = map.get(dbPath);
  if (!ex) {
    ex = new Executor(dbPath);
    map.set(dbPath, ex);
  }
  return ex.run(sqlToRun, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
}

/** Kills all query processes (tests, shutdown). */
export async function closeAnalyticsExecutors(): Promise<void> {
  const map = executors();
  const all = [...map.values()];
  map.clear();
  await Promise.all(all.map((e) => e.close()));
}

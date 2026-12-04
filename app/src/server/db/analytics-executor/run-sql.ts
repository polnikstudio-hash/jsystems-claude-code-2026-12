import { guardSql } from '@/domain/sql-guard';
import { S } from '@/ui/strings.pl';
import { getAppDb, type Db } from '../connection';
import { sqlAuditRepo } from '../analytics-repos';
import { runAnalyticsQuery, type SqlCell } from './executor';

export interface RunSqlInput {
  sessionId: string;
  userQuestion: string;
  sql: string;
}

export interface RunSqlResult {
  status: 'ok' | 'rejected' | 'error' | 'timeout' | 'retry_limit';
  columns: string[];
  rows: SqlCell[][];
  rowCount: number;
  truncated: boolean;
  /** The wrapped SQL that was sent to the database; null when the guard rejected the input. */
  sqlExecuted: string | null;
  errorText?: string;
  /** Guard rejection code, when status is 'rejected'. */
  rejectCode?: string;
}

export interface RunSqlDeps {
  /** Writable connection for the audit log; defaults to the app DB. */
  db?: Db;
  dbPath?: string;
  timeoutMs?: number;
  /**
   * This call is the last attempt of the turn's retry budget (ADR-005 3.1, AC-63): if it fails, its
   * single audit row and the result carry status `retry_limit` (TAC-005-02: one row per call).
   */
  lastAttempt?: boolean;
}

const noRows = () => ({ columns: [] as string[], rows: [] as SqlCell[][], rowCount: 0, truncated: false });

/** Guards, executes and writes exactly one audit row for every call (ADR-005 3.2-3.4, TAC-005-02). */
export async function runSql(input: RunSqlInput, deps: RunSqlDeps = {}): Promise<RunSqlResult> {
  const db = deps.db ?? getAppDb();
  const started = performance.now();
  const audit = (a: Parameters<typeof sqlAuditRepo.insert>[1]['status'], extra: Partial<Parameters<typeof sqlAuditRepo.insert>[1]> = {}) =>
    sqlAuditRepo.insert(db, {
      sessionId: input.sessionId,
      userQuestion: input.userQuestion,
      sqlSubmitted: input.sql,
      status: a,
      durationMs: performance.now() - started,
      ...extra,
    });

  const failed = (status: 'rejected' | 'error' | 'timeout') => (deps.lastAttempt ? 'retry_limit' : status);

  const guard = guardSql(input.sql);
  if (!guard.ok) {
    const status = failed('rejected');
    audit(status, { errorText: guard.messagePl });
    return { status, ...noRows(), sqlExecuted: null, errorText: guard.messagePl, rejectCode: guard.code };
  }

  const out = await runAnalyticsQuery(guard.sqlToRun, { dbPath: deps.dbPath, timeoutMs: deps.timeoutMs });
  if (out.status === 'ok') {
    audit('ok', { sqlExecuted: guard.sqlToRun, rowCount: out.rowCount, truncated: out.truncated });
    return { status: 'ok', columns: out.columns, rows: out.rows, rowCount: out.rowCount, truncated: out.truncated, sqlExecuted: guard.sqlToRun };
  }
  if (out.status === 'timeout') {
    const status = failed('timeout');
    audit(status, { sqlExecuted: guard.sqlToRun, errorText: S.sqlGuard.timeout });
    return { status, ...noRows(), sqlExecuted: guard.sqlToRun, errorText: S.sqlGuard.timeout };
  }
  const status = failed('error');
  audit(status, { sqlExecuted: guard.sqlToRun, errorText: out.errorText });
  return { status, ...noRows(), sqlExecuted: guard.sqlToRun, errorText: out.errorText };
}

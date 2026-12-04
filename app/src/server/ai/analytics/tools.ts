import { tool } from 'ai';
import { z } from 'zod';
import { needsClarification } from '@/domain/analytics-ambiguity';
import { MAX_SQL_LENGTH } from '@/domain/sql-guard';
import { S } from '@/ui/strings.pl';
import { runSql, type RunSqlResult } from '../../db/analytics-executor/run-sql';
import type { AnalyticsDeps, AnalyticsTurn } from './types';

/** Failed executions allowed per user turn: the initial query plus two corrections (ADR-005 3.1, AC-63). */
export const MAX_FAILURES = 3;

export const RUN_SQL_DESCRIPTION =
  'Run ONE read-only SQLite SELECT (or WITH ... SELECT) over the service database and get columns, at most 200 rows, a truncated flag and the SQL that was executed. ' +
  'Code validates and limits the query. Returns code CLARIFICATION_REQUIRED when the question has an ambiguous period (then ask the user one clarifying question) ' +
  'and status retry_limit after the third failed query of the turn (then stop).';

export const runSqlInputSchema = z.object({
  sql: z.string().max(MAX_SQL_LENGTH).describe('A single SELECT statement'),
  purposePl: z.string().max(300).describe('One short Polish sentence: what this query answers'),
});

export type RunSqlToolOutput =
  | (RunSqlResult & { code?: 'RETRY_LIMIT' })
  | { status: 'clarification_required'; code: 'CLARIFICATION_REQUIRED'; messagePl: string };

/**
 * The `run_sql` tool. The turn state (failure counter, clarification flag) lives in `turn`; the
 * model never decides when the budget ends. `onResult` receives every executed result so the stream
 * can carry it as a data part (D-502).
 */
export function createAnalyticsTools(deps: AnalyticsDeps, turn: AnalyticsTurn, onResult: (toolCallId: string, result: RunSqlResult) => void) {
  return {
    run_sql: tool({
      description: RUN_SQL_DESCRIPTION,
      inputSchema: runSqlInputSchema,
      execute: async ({ sql }, { toolCallId }): Promise<RunSqlToolOutput> => {
        if (turn.clarification || needsClarification(turn.userQuestion, turn.previousWasClarification)) {
          turn.clarification = true;
          return { status: 'clarification_required', code: 'CLARIFICATION_REQUIRED', messagePl: S.analytics.clarificationRequired };
        }
        if (turn.retryLimit) {
          // The stop condition ends the turn; a stray call in the same step must not run more queries.
          return { status: 'retry_limit', code: 'RETRY_LIMIT', columns: [], rows: [], rowCount: 0, truncated: false, sqlExecuted: null, errorText: turn.lastError ?? undefined };
        }

        const result = await runSql(
          { sessionId: turn.sessionId, userQuestion: turn.userQuestion, sql },
          // The last attempt of the budget writes its one audit row as retry_limit if it fails (TAC-005-02).
          { db: deps.db, dbPath: deps.dbPath, timeoutMs: deps.timeoutMs, lastAttempt: turn.failures === MAX_FAILURES - 1 },
        );
        if (result.status === 'ok') {
          onResult(toolCallId, result);
          return result;
        }

        turn.failures += 1;
        turn.lastError = result.errorText ?? S.sqlGuard.executionError;
        if (turn.failures < MAX_FAILURES) return result;

        turn.retryLimit = true;
        return { ...result, status: 'retry_limit', code: 'RETRY_LIMIT' };
      },
    }),
  };
}

export type AnalyticsTools = ReturnType<typeof createAnalyticsTools>;

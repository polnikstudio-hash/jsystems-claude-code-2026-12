import type { UIMessage } from 'ai';
import type { RunSqlResult } from '@/server/db/analytics-executor/run-sql';

/** Payload of the `data-sql-result` part: the executor result the table is rendered from (D-502). */
export type SqlResultData = Pick<RunSqlResult, 'status' | 'columns' | 'rows' | 'rowCount' | 'truncated' | 'sqlExecuted'>;

export type AnalyticsUIMessage = UIMessage<unknown, { 'sql-result': SqlResultData; clarification: { question: boolean } }>;

import type { LanguageModel } from 'ai';
import type { Db } from '../../db';

/** Everything the analytics endpoints need; the model is injectable so tests use a mock. */
export interface AnalyticsDeps {
  db: Db;
  model: LanguageModel;
  modelId: string;
  reasoningEffort: string;
  /** Business date shown to the model (env BUSINESS_DATE). */
  businessDate: string;
  /** Database file for the read-only executor; defaults to DATABASE_PATH. */
  dbPath?: string;
  timeoutMs?: number;
}

/** State of one user turn, shared between the tool and the stream (ADR-005 3.1). */
export interface AnalyticsTurn {
  sessionId: string;
  userQuestion: string;
  /** The previous assistant message carried a `data-clarification` part. */
  previousWasClarification: boolean;
  failures: number;
  lastError: string | null;
  retryLimit: boolean;
  /** The turn has an ambiguous period: `run_sql` refuses and the answer is marked `data-clarification`. */
  clarification: boolean;
}

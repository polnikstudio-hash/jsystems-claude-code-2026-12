import crypto from 'node:crypto';
import type { Db } from './connection';

const now = () => new Date().toISOString();

export type AuditStatus = 'ok' | 'rejected' | 'error' | 'timeout' | 'retry_limit';

export interface NewAuditRow {
  sessionId: string;
  userQuestion: string;
  sqlSubmitted: string;
  sqlExecuted?: string | null;
  status: AuditStatus;
  errorText?: string | null;
  rowCount?: number | null;
  truncated?: boolean;
  durationMs?: number;
}

export interface AuditRow {
  id: number;
  sessionId: string;
  userQuestion: string;
  sqlSubmitted: string;
  sqlExecuted: string | null;
  status: AuditStatus;
  errorText: string | null;
  rowCount: number | null;
  truncated: boolean;
  durationMs: number;
  createdAt: string;
}

export interface AnalyticsMessageRow {
  id: number;
  sessionId: string;
  seq: number;
  role: 'assistant' | 'user';
  uiMessage: unknown;
  createdAt: string;
}

type Raw = Record<string, unknown>;

export const analyticsSessionsRepo = {
  create(db: Db): string {
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO analytics_sessions (id, created_at) VALUES (?, ?)').run(id, now());
    return id;
  },
  exists(db: Db, id: string): boolean {
    return db.prepare('SELECT 1 AS x FROM analytics_sessions WHERE id = ?').get(id) !== undefined;
  },
};

export const analyticsMessagesRepo = {
  /** Appends with the next seq for the session and returns it. */
  append(db: Db, sessionId: string, m: { role: 'assistant' | 'user'; uiMessage: unknown }): number {
    const row = db
      .prepare(
        `INSERT INTO analytics_messages (session_id, seq, role, ui_message_json, created_at)
         SELECT ?, COALESCE(MAX(seq), 0) + 1, ?, ?, ? FROM analytics_messages WHERE session_id = ?
         RETURNING seq`,
      )
      .get(sessionId, m.role, JSON.stringify(m.uiMessage), now(), sessionId) as { seq: number };
    return row.seq;
  },
  list(db: Db, sessionId: string): AnalyticsMessageRow[] {
    return (db.prepare('SELECT * FROM analytics_messages WHERE session_id = ? ORDER BY seq').all(sessionId) as Raw[]).map((r) => ({
      id: r.id as number,
      sessionId: r.session_id as string,
      seq: r.seq as number,
      role: r.role as AnalyticsMessageRow['role'],
      uiMessage: JSON.parse(r.ui_message_json as string),
      createdAt: r.created_at as string,
    }));
  },
};

export const sqlAuditRepo = {
  insert(db: Db, a: NewAuditRow): number {
    const row = db
      .prepare(
        `INSERT INTO sql_audit_log (analytics_session_id, user_question, sql_submitted, sql_executed, status,
           error_text, row_count, truncated, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(
        a.sessionId,
        a.userQuestion,
        a.sqlSubmitted,
        a.sqlExecuted ?? null,
        a.status,
        a.errorText ?? null,
        a.rowCount ?? null,
        a.truncated ? 1 : 0,
        Math.round(a.durationMs ?? 0),
        now(),
      ) as { id: number };
    return row.id;
  },
  listBySession(db: Db, sessionId: string): AuditRow[] {
    return (db.prepare('SELECT * FROM sql_audit_log WHERE analytics_session_id = ? ORDER BY id').all(sessionId) as Raw[]).map((r) => ({
      id: r.id as number,
      sessionId: r.analytics_session_id as string,
      userQuestion: r.user_question as string,
      sqlSubmitted: r.sql_submitted as string,
      sqlExecuted: (r.sql_executed as string | null) ?? null,
      status: r.status as AuditStatus,
      errorText: (r.error_text as string | null) ?? null,
      rowCount: (r.row_count as number | null) ?? null,
      truncated: r.truncated === 1,
      durationMs: r.duration_ms as number,
      createdAt: r.created_at as string,
    }));
  },
};

/**
 * Migration 002 (ADR-005 3.4): analytics chat sessions, messages and the SQL audit log.
 * No change to existing tables. The audit log has no foreign key to sessions on purpose:
 * a call with an unknown session ID must still leave an audit row.
 */
export const sql002 = `
CREATE TABLE analytics_sessions (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL
);

CREATE TABLE analytics_messages (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id       TEXT NOT NULL REFERENCES analytics_sessions(id),
  seq              INTEGER NOT NULL,
  role             TEXT NOT NULL CHECK (role IN ('assistant', 'user')),
  ui_message_json  TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  UNIQUE (session_id, seq)
);

CREATE TABLE sql_audit_log (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  analytics_session_id  TEXT NOT NULL,
  user_question         TEXT NOT NULL,
  sql_submitted         TEXT NOT NULL,
  sql_executed          TEXT,
  status                TEXT NOT NULL CHECK (status IN ('ok', 'rejected', 'error', 'timeout', 'retry_limit')),
  error_text            TEXT,
  row_count             INTEGER,
  truncated             INTEGER NOT NULL DEFAULT 0,
  duration_ms           INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sql_audit_session ON sql_audit_log(analytics_session_id);
`;

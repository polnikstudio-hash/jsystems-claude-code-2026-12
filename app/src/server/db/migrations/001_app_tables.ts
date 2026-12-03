/**
 * Migration 001 (ADR-002 3.2). Embedded as a string so it is found when Next.js bundles the server.
 * Only app tables are created; sample tables get indexes only.
 */
export const sql001 = `
CREATE TABLE cases (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  type                     TEXT NOT NULL CHECK (type IN ('complaint', 'return')),
  reason_category          TEXT NOT NULL,
  order_id                 INTEGER REFERENCES orders(id),
  product_id               INTEGER REFERENCES products(id),
  customer_id              INTEGER REFERENCES customers(id),
  form_json                TEXT NOT NULL,
  order_snapshot_json      TEXT,
  image_original_path      TEXT,
  image_mime               TEXT,
  image_bytes              INTEGER,
  image_analysis_json      TEXT,
  rule_results_json        TEXT,
  jev_json                 TEXT,
  routing_json             TEXT,
  injection_flag           INTEGER NOT NULL DEFAULT 0,
  status                   TEXT NOT NULL CHECK (status IN ('analysing', 'analysis_error', 'to_decide', 'closed')),
  pipeline_json            TEXT NOT NULL DEFAULT '{}',
  final_decision           TEXT CHECK (final_decision IN ('accept', 'reject', 'partial_refund')),
  decision_source          TEXT CHECK (decision_source IN ('ai', 'human')),
  override_reason          TEXT,
  decided_proposal_version INTEGER,
  ai_decision              TEXT,
  business_date            TEXT NOT NULL,
  decided_business_date    TEXT,
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL,
  closed_at                TEXT
);

CREATE TABLE case_proposals (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id              INTEGER NOT NULL REFERENCES cases(id),
  version              INTEGER NOT NULL,
  decision             TEXT NOT NULL,
  route                TEXT NOT NULL,
  markdown             TEXT NOT NULL,
  cited_rule_ids_json  TEXT NOT NULL,
  known_issue_quote    TEXT,
  conflicts_json       TEXT NOT NULL,
  source               TEXT NOT NULL CHECK (source IN ('pipeline', 'chat_revision')),
  model                TEXT NOT NULL,
  prompt_variant       TEXT NOT NULL DEFAULT 'chat',
  created_at           TEXT NOT NULL,
  UNIQUE (case_id, version)
);

CREATE TABLE case_messages (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id          INTEGER NOT NULL REFERENCES cases(id),
  seq              INTEGER NOT NULL,
  role             TEXT NOT NULL CHECK (role IN ('assistant', 'user')),
  ui_message_json  TEXT NOT NULL,
  proposal_version INTEGER,
  created_at       TEXT NOT NULL,
  UNIQUE (case_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_complaints_order_id ON complaints(order_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
CREATE INDEX IF NOT EXISTS idx_cases_customer_id ON cases(customer_id);

CREATE VIEW all_complaints AS
SELECT id AS id, NULL AS case_id, order_id, product_id, type, reason_category, created_at, resolved_at,
       decision, decision_source, 'historical' AS source
FROM complaints
UNION ALL
SELECT id, id, order_id, product_id, type, reason_category,
       business_date, decided_business_date,
       CASE final_decision WHEN 'accept' THEN 'accepted' WHEN 'reject' THEN 'rejected' WHEN 'partial_refund' THEN 'partial refund' END,
       decision_source, 'app'
FROM cases
WHERE status = 'closed';
`;

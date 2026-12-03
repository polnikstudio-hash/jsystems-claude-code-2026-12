# ADR-005: Analytics and Override Statistics (Phase 2)

**Date:** 2026-12-03
**Status:** Proposed (Phase 2; implement after the MVP is accepted)
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD sections 4.9–4.10, 11.6, AC-57–AC-66

---

## 1. Scope

The support manager's analytics chat (Polish question → SQL → summary + table), code-enforced SQL guardrails, the audit log, and the override statistics page. Not covered: dashboards, writing data, external databases (out of scope).

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| Node.js 24 `node:sqlite` | `/websites/nodejs_latest-v24_x_api` | `readOnly` connection, `limits` |
| Node.js 24 `worker_threads` | `/websites/nodejs_latest-v24_x_api` | Running queries in a worker that can be terminated at the timeout |
| AI SDK 7 | `/websites/ai-sdk_dev` | `streamText` with a `run_sql` tool, `stopWhen` |
| AI SDK UI | `/websites/ai-sdk_dev_ai-sdk-ui` | `useChat` on the analytics page |

---

## 3. Component Design

### 3.1 Analytics agent (`server/ai/analytics`)
- `streamText` on `AGENT_MODEL`, `stopWhen` step count 6, tool `run_sql({sql, purposePl})`.
- System prompt: schema description of `products`, `customers`, `orders`, `order_items`, view `all_complaints` and selected `cases` columns, with value lists (types, reason categories, decisions, statuses); the business date; rules: one SELECT only, always state the period used, ask one clarifying question for ambiguous periods ("ostatnio", "niedawno", "ostatnio w tym roku" without range) or unknown product/supplier names before calling the tool, never state numbers that did not come from a tool result, answer in Polish with ≤ 5 sentences.
- Retry budget enforced in code: per user turn, the tool counts failed executions; after the 3rd failure (initial + 2 corrections) it returns `RETRY_LIMIT` and the model must reply "Nie udało się odpowiedzieć na to pytanie" with the last error.
- The tool result returned to the model contains columns, at most 200 rows, `truncated` flag and the SQL; the same payload is written as a data part so the UI renders the table and the "Pokaż SQL" toggle from the tool result, not from model text.

### 3.2 SQL guard (`domain/sql-guard`, pure)
1. Strip comments; reject if the text contains a `;` other than one trailing.
2. Tokenise outside string literals; first keyword must be `SELECT` or `WITH`; reject keywords `INSERT`, `UPDATE`, `DELETE`, `REPLACE`, `CREATE`, `DROP`, `ALTER`, `ATTACH`, `DETACH`, `PRAGMA`, `VACUUM`, `REINDEX`, `ANALYZE`, `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `LOAD_EXTENSION`.
3. Wrap: `SELECT * FROM (<sql>) LIMIT 201` (201 to detect truncation).
Output: `{ok, sqlToRun}` or `{ok: false, code, messagePl}`.

### 3.3 Executor (`server/db/analytics-executor`)
- A dedicated worker thread opens `DATABASE_PATH` with `readOnly: true`, sets `PRAGMA query_only = ON`, and executes one statement per message.
- The main thread terminates and recreates the worker when a query exceeds 5000 ms → result `TIMEOUT`.
- Defence in depth: guard (3.2) + read-only connection + `query_only` + worker timeout.

### 3.4 Audit log
Table `sql_audit_log` (migration 002): id, analytics_session_id, user_question, sql_submitted, sql_executed, status (`ok` | `rejected` | `error` | `timeout` | `retry_limit`), error_text, row_count, truncated, duration_ms, created_at. Every tool call writes exactly one row, including rejected ones.

Tables `analytics_sessions` (id, created_at) and `analytics_messages` (session_id, seq, role, ui_message_json) store the chat like `case_messages`.

### 3.5 Override statistics (`GET /api/stats/overrides`)
- Over closed cases: `closed`, `confirmed_ai` (`decision_source = ai`), `overridden` (`decision_source = human` and the proposal shown at decision time had route `auto` with a decision different from the final one), `human_only` (`decision_source = human` where the shown proposal was not `auto`).
- Override share = overridden / (confirmed_ai + overridden). Breakdowns by type, reason category, product name; list of override reasons with case links.
- Pure SQL over `cases` and `case_proposals` (joined on `decided_proposal_version`).

---

## 4. Data Structures

| Shape | Fields |
|---|---|
| `RunSqlInput` | sql (≤ 4000 chars), purposePl |
| `RunSqlResult` | status, columns[], rows[][], rowCount, truncated, sqlExecuted, errorText? |
| `OverrideStats` | totals{closed, confirmedAi, overridden, humanOnly, overrideShare}, byType[], byReason[], byProduct[], reasons[{caseId, displayNo, product, aiDecision, finalDecision, reason}] |

---

## 5. Interface Contracts

| Endpoint | Input | Output | Errors |
|---|---|---|---|
| `POST /api/analytics/chat` | `{sessionId, message}` (last message) | UI message stream with text + `data-sql-result` parts | 400 empty / > 2000 chars |
| `GET /api/analytics/sessions/{id}` | — | stored messages | 404 |
| `GET /api/stats/overrides` | — | `OverrideStats` | — (empty totals when no closed cases) |

UI: `/analytics` (full-width chat, 3 example questions in the empty state, table component with truncation note, "Pokaż SQL" toggle) and `/stats` (summary line, three tables, reasons list, empty state "Brak zamkniętych zgłoszeń").

---

## 6. Technical Decisions

### D-501 Guardrails in code, three layers
**Status:** Proposed **Date:** 2026-12-03
**Context:** The brief requires read-only, single SELECT, row limit, timeout and audit enforced in code, not in the prompt.
**Decision:** Textual guard + read-only connection with `query_only` + worker-thread timeout; every call audited.
**Rejected alternatives:**
- Prompt-only restrictions: not enforceable.
- `node:sqlite` progress/interrupt hooks: not verified for Node 24 at writing time; a worker termination is certain.
**Consequences:** (+) A malicious or wrong query cannot write or hang the app. (-) Worker startup adds ~50 ms per new worker (reused between queries).
**Review trigger:** `node:sqlite` exposes a documented interrupt or authorizer API.

### D-502 Tables rendered from tool results
**Status:** Proposed **Date:** 2026-12-03
**Context:** Numbers must come from executed queries (PRD 11.6).
**Decision:** The UI renders tables only from `RunSqlResult` data parts; model text is the summary only.
**Rejected alternatives:**
- Model-written Markdown tables: model could alter numbers.
**Consequences:** (+) Tables are exact. (-) Summary sentences can still misstate numbers; evaluated with analytics eval questions.
**Review trigger:** Users report mismatches between summary and table.

---

## 7. Diagrams

```mermaid
sequenceDiagram
    actor M as Support manager
    participant UI as /analytics
    participant API as /api/analytics/chat
    participant AG as Agent model
    participant G as SQL guard
    participant W as Read-only worker
    participant LOG as sql_audit_log
    M->>UI: "Ile zwrotów Nexon X15 w ostatnim kwartale i ile uznano?"
    UI->>API: message
    API->>AG: system (schema, business date) + history
    AG->>G: run_sql(sql)
    alt rejected
        G->>LOG: rejected
        G-->>AG: code + message
    else ok
        G->>W: SELECT * FROM (sql) LIMIT 201
        alt > 5 s
            W--xG: terminated
            G->>LOG: timeout
        else error
            W-->>G: error
            G->>LOG: error
        else rows
            W-->>G: rows
            G->>LOG: ok, row count
        end
        G-->>AG: RunSqlResult
    end
    AG-->>API: summary (or corrected query, max 2 corrections)
    API-->>UI: text + data-sql-result
```

```mermaid
flowchart TD
    Q[Question] --> A{Period/entity ambiguous?}
    A -- yes --> C[Clarifying question, no SQL]
    A -- no --> S[Generate SELECT]
    S --> G{Guard ok?}
    G -- no --> E[Error to agent] --> R{Failures < 3?}
    G -- yes --> X[Execute read-only, 5 s, 201 rows]
    X -- error/timeout --> E
    R -- yes --> S
    R -- no --> F["Nie udało się odpowiedzieć..."]
    X -- rows --> T[Summary + table + SQL toggle]
```

---

## 8. Testing Strategy

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Guard accepts | Unit | SELECT, WITH … SELECT, trailing `;` | ok, wrapped | String literal containing `;` or `DELETE` |
| Guard rejects | Unit | Two statements, INSERT, PRAGMA, ATTACH, comment-hidden DELETE | rejected with code | Lowercase / mixed case |
| Read-only | Integration | Bypass guard and send UPDATE to the worker | SQLite read-only error | `query_only` set |
| Timeout | Integration | Recursive CTE running > 5 s | `TIMEOUT` in ≤ 6 s, worker recreated | Next query works |
| Row limit | Integration | `SELECT * FROM orders` | 200 rows, truncated true | Exactly 200 rows → not truncated |
| Audit | Integration | ok, rejected, error calls | One log row each with session ID | — |
| Retry limit | Integration (mock model) | Model sends 3 failing queries | Third returns RETRY_LIMIT, answer text as PRD AC-63 | — |
| Override stats | Integration | Seeded closed cases (confirmed, overridden, human-only) | Counts and shares as defined | No closed cases → empty totals |
| Analytics eval | Eval (real model) | 10 Polish questions with expected SQL result values incl. 2 ambiguous | Correct values; clarifying question for ambiguous | Unknown product name |

### Technical acceptance criteria

- TAC-005-01: No analytics query can modify the database file (file checksum unchanged after the integration suite).
- TAC-005-02: Every `run_sql` call produces exactly one `sql_audit_log` row.
- TAC-005-03: A query exceeding 5 s returns `TIMEOUT` within 6 s and the app keeps serving requests.

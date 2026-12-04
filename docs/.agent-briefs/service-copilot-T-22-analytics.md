# Brief T-22 — Analytics agent, endpoints and page (Phase 2)

Worktree: `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp`, branch `feat/service-copilot-phase2`, app in `app/`. Run commands from `app/` (PowerShell, npm). Do not read or print `.env`, do not read `course-materials/`, do not commit, do not push, do not touch `data/lab.db` in tests. Split git commands into simple ones (no pipes or `&&` chains with git).

## Read first
- `docs/ADR/005-analytics-phase2.md` §3.1 (agent — the spec), §3.4 (sessions/messages tables), §4 (`RunSqlInput`, `RunSqlResult`), §5 (endpoints, `/analytics` UI), D-502, §8 rows Clarification, Session, Retry limit.
- `docs/PRD.md` §4.9, §9.4 and AC-57, AC-58, AC-63, AC-64.
- `app/AGENTS.md` and `app/src/server/db/AGENTS.md` (boundaries; analytics SQL only through `runSql`).
- Existing code to reuse, not duplicate:
  - `src/server/db/analytics-executor/run-sql.ts` (`runSql`, `logRetryLimit`), `src/server/db/analytics-repos.ts` (`analyticsSessionsRepo`, `analyticsMessagesRepo`, `sqlAuditRepo`).
  - The case chat as the pattern for streaming, tools, data parts and message persistence: `src/server/ai/chat/**`, its route under `src/app/api/cases/**`, `src/components/**` chat UI (useChat usage), `src/server/ai/models.ts` (`AGENT_MODEL`), `src/server/api/http.ts`.
  - Captures: `scripts/capture.ts` (`chat` step with `wrapLanguageModel` recording stream parts), `test/helpers/captures.ts` (`capturedTextParts`, `capturedToolParts`), `test/integration/**/chat.test.ts`.
- AI SDK 7 docs in `node_modules/ai/docs/` (stopWhen, data parts, `createUIMessageStream`); verify APIs on the installed version.

## Files you own
- `app/src/domain/analytics-ambiguity/**` (pure): ambiguous period words per §3.1 and a function telling whether a user message needs clarification given whether the previous assistant message carried a `data-clarification` part. Polish words live in the domain list only because they are matching data, not UI text.
- `app/src/server/ai/analytics/**`: system prompt (schema of `products`, `customers`, `orders`, `order_items`, view `all_complaints`, selected `cases` columns with value lists read from the real schema/migrations; business date; rules per §3.1), `run_sql` tool (calls `runSql` with session ID and user question; per-turn failure counter; 3rd failure → `logRetryLimit` and `RETRY_LIMIT`; ambiguity → `CLARIFICATION_REQUIRED` without executing or counting), `streamText` with `maxRetries: 1` and `stopWhen` per §3.1, server-appended text "Nie udało się odpowiedzieć na to pytanie." + last error on retry limit, `data-sql-result` part carrying the `RunSqlResult` payload, `data-clarification` part on a clarifying answer, persistence in `analytics_messages`.
- `app/src/app/api/analytics/**`: `POST /api/analytics/sessions`, `POST /api/analytics/chat` (`{sessionId, message}`; 400 empty or > 2000 chars; 404 unknown session), `GET /api/analytics/sessions/[id]` (404 unknown). `export const dynamic = 'force-dynamic'`.
- `app/src/app/analytics/page.tsx` and `app/src/components/analytics/**`: full-width chat, 3 example questions in the empty state, "Nowa rozmowa", table rendered only from `data-sql-result` parts (truncation note at 200 rows), "Pokaż SQL" toggle. Match the existing chat and table styling and `docs/design-guidelines.md`.
- `app/src/ui/strings.pl.ts`: add only a new top-level key `analytics` right before the line that closes the `S` object. The nav link already exists in `src/components/layout/AppHeader.tsx` (behind `NEXT_PUBLIC_PHASE2`); do not edit it.
- `app/scripts/capture.ts`: add an `analytics` step; fixtures in `app/test/fixtures/captures/analytics-*.json`; helpers in `app/test/helpers/captures.ts` (add, do not change existing helpers).
- Tests: `app/test/unit/domain/analytics-ambiguity/**`, `app/test/integration/analytics/**`, `app/test/unit/components/analytics/**`.

## Order (TDD, mock rule)
1. Write the prompt and tool definitions, then record real captures with the `analytics` capture step against the real model (it loads env itself; never open `.env`): one tool-call turn for a clear question (e.g. "Ile reklamacji złożono w 2025 roku?") and the text answer that follows the tool result. Check the files for secrets before saving.
2. Red tests with model fakes derived from those captures: session create/404; chat 400/404; clear question → tool runs, `data-sql-result` part with columns/rows/sqlExecuted, one audit row; ambiguous question ("Ile reklamacji ostatnio?") → `CLARIFICATION_REQUIRED`, no query and no failure counted, `data-clarification` part; after the clarifying exchange the query runs; 3 failing queries → third `RETRY_LIMIT`, audit `retry_limit` row, final text starts with "Nie udało się odpowiedzieć na to pytanie"; messages persisted and returned by GET; table component renders rows, truncation note, SQL hidden until "Pokaż SQL".
3. Implement until green. Keep `src/domain` coverage ≥ 95 %.

## Done
`npm run lint` (0 warnings), `npm run typecheck`, `npm test`, `npm run test:coverage` clean. Start `npm run dev` with `NEXT_PUBLIC_PHASE2=1` is the orchestrator's job; you may smoke-test the endpoints with a real request if the server is already running. Report: files, test counts, capture files and what they contain, any ADR ambiguity and how you resolved it, and anything you could not verify.

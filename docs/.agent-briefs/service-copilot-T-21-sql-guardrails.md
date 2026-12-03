# Brief T-21 — SQL guard, read-only executor, audit log (Phase 2)

Worktree: `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp`, branch `feat/service-copilot-phase2`, app in `app/`. Run commands from `app/` (PowerShell, npm). Do not read `.env`, do not read `course-materials/`, do not commit, do not push, do not touch `data/lab.db` in tests. Another agent works on override statistics in parallel (`src/app/api/stats/**`, `src/app/stats/**`, `src/components/stats/**`); touch only the files listed below.

## Read first
- `docs/ADR/005-analytics-phase2.md` §3.2 (guard), §3.3 (executor), §3.4 (audit tables), §4 (`RunSqlInput`, `RunSqlResult`), §6 D-501, §8 (tests + TAC-005-01/02/03). This is the spec.
- `docs/PRD.md` AC-59 to AC-62 and AC-64 (search "AC-59"), section 11.6.
- `app/AGENTS.md` (boundaries: `src/domain/**` is pure, Polish text only in `src/ui/strings.pl.ts`).
- Existing code to follow: `src/server/db/connection.ts`, `src/server/db/migrations/{index,001_app_tables}.ts` (migration registry), `src/server/db/repos.ts` (repo style), `src/server/env.ts` (`DATABASE_PATH`), `test/helpers/db.ts` and `test/helpers/template-db.ts` (test DB copies).
- Node 24 docs for `node:sqlite` (`DatabaseSync` with `readOnly`, `setAuthorizer`, `SQLITE_*` constants) and `worker_threads`: use Context7 `/websites/nodejs_latest-v24_x_api` or `node_modules/@types/node` and verify on the installed Node (`node --version`).

## Files you own
- `app/src/domain/sql-guard/**` (pure): `guardSql(sql) → {ok: true, sqlToRun} | {ok: false, code, messagePl}`. Steps exactly per §3.2: strip comments, reject a `;` other than one trailing one, remove the trailing `;`, tokenise outside string literals, first keyword SELECT or WITH, forbidden keyword list, `REPLACE` only as statement keyword, wrap `SELECT * FROM (<sql>) LIMIT 201`. Input over 4000 characters is rejected.
- `app/src/server/db/analytics-executor/**`: worker thread opening `DATABASE_PATH` with `readOnly: true`, `PRAGMA query_only = ON`, authorizer allowing only read/select/function actions; main-thread API `runAnalyticsQuery(sqlToRun, {timeoutMs = 5000}) → {status: 'ok', columns, rows, rowCount, truncated} | {status: 'error', errorText} | {status: 'timeout'}`; 201 rows → return 200 and `truncated: true`; on timeout terminate and recreate the worker. Make the database path injectable so tests use a copy. Also a combined `runSql({sessionId, userQuestion, sql}) → RunSqlResult` that guards, executes and writes exactly one audit row for every call (statuses `ok | rejected | error | timeout`; `retry_limit` is written by T-22, so expose a way to log that status too).
- `app/src/server/db/migrations/002_analytics.ts` and its registration in `migrations/index.ts`: tables `sql_audit_log`, `analytics_sessions`, `analytics_messages` per §3.4 (no change to existing tables).
- Repos for the three new tables: add a new file `app/src/server/db/analytics-repos.ts` (do not edit `repos.ts`) and export it from `src/server/db/index.ts`.
- `app/src/ui/strings.pl.ts`: add only a new top-level key `sqlGuard` (Polish messages for guard codes and executor errors). Insert it right before the line that closes the `S` object; do not change other keys. If an edit fails because the file changed, re-read and retry.
- Tests: `app/test/unit/domain/sql-guard/**`, `app/test/integration/analytics-executor/**`.

## TDD and done
Red tests first for every row of ADR-005 §8 that belongs here: guard accepts/rejects (incl. lowercase/mixed case, string literal containing `;` or `DELETE`, comment-hidden `DELETE`, two statements, `SELECT REPLACE(name,'a','b')`); authorizer and read-only (bypass the guard and send `CREATE TEMP TABLE`, `PRAGMA`, `UPDATE` directly to the worker → denied/read-only error); timeout (recursive CTE > 5 s → `timeout` within 6 s, next query works); row limit (`SELECT * FROM orders` → 200 rows truncated; a query with exactly 200 rows → not truncated); audit (ok, rejected, error calls → one row each with session ID, TAC-005-02); TAC-005-01 content checksum of the five sample tables and app tables (except the three new ones) unchanged after the suite. Keep `src/domain` coverage ≥ 95 % (`npm run test:coverage`).

Finish with `npm run lint` (0 warnings), `npm run typecheck`, `npm test` all clean. Report: files, test counts and timings, Node version used, anything in the ADR you found ambiguous and how you resolved it.

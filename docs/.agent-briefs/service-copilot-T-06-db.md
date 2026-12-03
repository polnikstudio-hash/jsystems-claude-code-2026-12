# Brief T-06 — Database setup, migrations and repositories

**Worktree:** `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp` (branch `feat/service-copilot-mvp`). Run commands from `app/` with npm. Shell: Git Bash or PowerShell 7 on Windows.

## Goal
`npm run db:setup` builds `app/data/lab.db` from the unchanged sample loader plus app migration 001; repositories give typed, prepared-statement access; tests use temp copies of a template DB and never touch `app/data/lab.db`.

## Read first (only these)
- `docs/ADR/002-backend-api-and-persistence.md` §3.1–3.3, §4, §8 (authoritative for tables, view, guard, repos).
- `docs/ADR/000-main-architecture.md` D-02 and D-09.
- `app/src/domain/types.ts` (shared types: `OrderSnapshot`, `HistoryEntry`, `ResolvedProduct`, `CaseStatus`, …). Do not edit it; if you need a type change, report it.
- `course-materials/exercise-data/schema.sql`, `load-sqlite.mjs`, `README.md` (allowed course data; open no other course-materials file).

## Editable files (everything else read-only)
- `app/scripts/db-setup.ts`, `app/scripts/db-migrate.ts`
- `app/src/server/db/**` (connection, migrations as `migrations/001_app_tables.sql`, migration runner, repositories)
- `app/test/helpers/template-db.ts` (currently a no-op stub called by `test/global-setup.ts`), new `app/test/helpers/db.ts`
- `app/test/integration/db/**`

Do not add npm dependencies. Do not run `git add/commit/stash/switch`.

## Concurrent work (do not touch)
- T-07 (another agent): `src/domain/{dates,known-issues,rules}/**`, `src/server/{kb,policies,config}/**`, `src/server/startup.ts`, `test/unit/domain/{dates,known-issues,rules}/**`, `test/unit/server/**`.
- T-08 (orchestrator): `src/domain/{routing,injection,proposal}/**`, `test/unit/domain/{routing,injection,proposal}/**`.
- T-09 (another agent): `src/server/images/**`, `test/integration/images/**`.

## Required API (the pipeline and routes will call exactly these; keep names)
`src/server/db/index.ts` exports:
- `type Db = DatabaseSync` (from `node:sqlite`); `createDb(path: string): Db` — `timeout: 5000`, `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`.
- `getAppDb(): Db` — lazy singleton from `getEnv().DATABASE_PATH` (`src/server/env.ts`), stored on `globalThis` to survive dev hot reload.
- `runMigrations(db: Db): string[]` — applies `migrations/NNN_*.sql` in order, each in a transaction, records `schema_migrations(version, applied_at)`; idempotent; returns applied versions. Read migration files with `fs` relative to the module (`import.meta.dirname`) — they must also be found when Next.js bundles the server (if bundling breaks file lookup, embed the SQL as a TS string export in `migrations/001_app_tables.ts` instead and say so).

Repositories (plain functions taking `db` first):
- `metaRepo.categories(db): string[]`
- `ordersRepo.getSnapshot(db, orderId: number, opts: { selectedProductId?: number | null; excludeCaseId?: number | null }): OrderSnapshot | null` — `selectedProduct` = the item with `selectedProductId`, or the only item when the order has exactly one; `customerHistory` = earlier complaints/returns of the order's customer from sample `complaints` (date = `created_at`, source `historical`) plus app `cases` of the same customer with any status (date = `cases.business_date`, source `app`), excluding `excludeCaseId`, newest first, with product names.
- `ordersRepo.customerHistory(db, customerId, excludeCaseId?): HistoryEntry[]` (same data; used by the chat tool).
- `productsRepo.findByNormalisedName(db, model: string): { productId, name, category } | null` — lowercase, trim, collapse spaces on both sides; exactly one match, else null.
- `productsRepo.get(db, productId)`.
- `casesRepo.create(db, row: NewCaseRow): number`, `casesRepo.update(db, id, patch: Partial<CaseRowColumns>): void` (always sets `updated_at`), `casesRepo.get(db, id): CaseRow | null` (JSON columns parsed), `casesRepo.list(db, { status?, type?, page? }): { items, total }` (newest first, 50 per page), `casesRepo.decide(db, id, { finalDecision, decisionSource, overrideReason, decidedProposalVersion, aiDecision, decidedBusinessDate, expectStatus: 'to_decide' }): boolean` — one transaction that re-checks the status (`UPDATE … WHERE id = ? AND status = 'to_decide'`), returns false when 0 rows changed.
- `proposalsRepo.insert(db, caseId, proposal: CaseProposal-like row): number` (next version), `proposalsRepo.list(db, caseId)`, `proposalsRepo.latest(db, caseId)`.
- `messagesRepo.append(db, caseId, { role, uiMessage, proposalVersion? }): number` (next seq), `messagesRepo.list(db, caseId)` ordered by seq, returning parsed UI messages + proposalVersion.
Define the row types (`CaseRow` etc.) in `src/server/db/types.ts`, camelCase in TS, snake_case in SQL; JSON columns are `unknown`-typed in the repo and validated by callers.

Tables, columns and the `all_complaints` view: exactly ADR-002 §3.2 (include `ai_decision`, `decided_business_date`, `image_mime`, `image_bytes`, nullable `image_original_path`). Indexes: `order_items(order_id)`, `complaints(order_id)`, `orders(customer_id)`, `cases(status)`, `cases(customer_id)`, unique `(case_id, version)`, unique `(case_id, seq)`.

## Scripts
- `scripts/db-setup.ts` per ADR-002 §3.1 and ADR-000 D-02: resolve loader from `import.meta.dirname` (`../../course-materials/exercise-data/load-sqlite.mjs`), data dir from `DATABASE_PATH` (default `app/data/lab.db`; load `app/.env` with `process.loadEnvFile` only if the file exists — never print it). Refuse when `cases` has rows unless `--force`. Detect a locked DB (try renaming `lab.db` to itself or opening exclusively; on EPERM/EBUSY print "Zatrzymaj serwer (npm run dev) i uruchom ponownie" and exit 1 without deleting). Delete `lab.db`, `-wal`, `-shm`, run the loader with `cwd` = data dir (`child_process.execFileSync(process.execPath, [loader], { cwd })`), run migrations, print row counts.
- `scripts/db-migrate.ts`: open DB, `runMigrations`, print applied versions.

## Tests (write first, see them fail, then implement)
- `test/helpers/template-db.ts`: `prepareTestTemplateDb()` builds `app/test/.tmp/template.db` once per run (loader with cwd `test/.tmp`, then migrations). `test/helpers/db.ts`: `createTestDb(): { db, path }` copies the template to a unique temp file under `test/.tmp/`.
- `test/integration/db/`: migrations idempotent (run twice, one row per version); sample counts (products 60, customers 800, orders 5042, order_items 6880, complaints 435 — verify against the CSVs); snapshot of a single-item order, a multi-item order (with and without `selectedProductId`), a cancelled order, unknown order → null; history excludes the current case and includes other app cases; `findByNormalisedName("  nexon   X15 creator ")` → product 12, `"Nexon"` → null; `all_complaints` shows a closed app case with `created_at` = its `business_date` and decision mapped (`accept` → `accepted`); `decide` twice → first true, second false; a static test that scans `src/server/db/**` SQL for `INSERT|UPDATE|DELETE` on sample tables (`products|customers|orders|order_items|complaints`) and finds none.
- Run `npm test`, `npm run typecheck`, `npm run lint` — all green. Then run `npm run db:setup` once and `npm run db:migrate` twice from `app/`.

## Report (final message)
Files created, the exact exported API (signatures), test counts, command outputs (row counts), anything that deviates from this brief or the ADR, and open questions. Keep it under 60 lines.

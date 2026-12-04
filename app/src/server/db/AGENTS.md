# app/src/server/db — database access

Scoped rules; `app/AGENTS.md` still applies.

- `node:sqlite` (`DatabaseSync`) only, no ORM. Add schema changes as a new numbered file in `migrations/` and register it in `migrations/index.ts`; never edit an applied migration.
- A running `node:sqlite` statement cannot be interrupted: there is no interrupt API and `Worker.terminate()` does not stop native code. Anything that must time out runs in a child process that is killed (see `analytics-executor/`, ADR-005 D-501).
- Analytics SQL goes through `guardSql` and `runSql` only; `runAnalyticsQuery` does not guard and exists for the executor and its tests.
- Tests use copies from `test/helpers/db.ts`; never open `data/lab.db` in tests.

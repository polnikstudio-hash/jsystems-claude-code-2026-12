# Brief T-23 — Override statistics endpoint and page (Phase 2)

Worktree: `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp`, branch `feat/service-copilot-phase2`, app in `app/`. Run commands from `app/` (PowerShell, npm). Do not read `.env`, do not read `course-materials/`, do not commit, do not push, do not touch `data/lab.db` in tests. Another agent works on SQL guardrails in parallel (`src/domain/sql-guard/**`, `src/server/db/analytics-*`, migrations); touch only the files listed below.

## Read first
- `docs/ADR/005-analytics-phase2.md` §3.5 (bucket definitions — the spec), §4 (`OverrideStats` shape), §5 (`GET /api/stats/overrides`, `/stats` UI), §8 row "Override stats".
- `docs/PRD.md` section 4.10 and AC-65, AC-66 (search "4.10 Override").
- `docs/design-guidelines.md` and an existing page for style: `src/app/cases/page.tsx` and `src/components/list/**` (table look, headings, empty states).
- Existing code to follow: `src/server/db/migrations/001_app_tables.ts` (`cases` columns: `status`, `type`, `reason_category`, `product_id`, `final_decision`, `decision_source`, `ai_decision`, `decision_reason`…; check the actual names there), `src/server/api/handlers.ts` + `src/server/api/http.ts` (handler/route pattern, `ApiResult`), a route file such as `src/app/api/cases/route.ts`, `test/helpers/db.ts` (test DB copy), `test/integration/api/**` (how API tests seed cases).

## Files you own
- `app/src/server/stats/**`: `overrideStats(db) → OverrideStats`, pure SQL over `cases` (product name via the `products` table if `cases` holds only `product_id`). Every closed case in exactly one bucket: `confirmed_ai`, `overridden`, `human_same`, `human_only` per §3.5. `overrideShare = overridden / closed` (0 when no closed cases). Breakdowns by type, reason category, product; reasons list with caseId, displayNo (same as the case list uses), product, aiDecision, finalDecision, reason.
- `app/src/app/api/stats/overrides/route.ts` (`export const dynamic = 'force-dynamic'`).
- `app/src/app/stats/page.tsx` and `app/src/components/stats/**`: summary line, three breakdown tables, reasons list with links to `/cases/{id}`, empty state "Brak zamkniętych zgłoszeń" (AC-66).
- `app/src/ui/strings.pl.ts`: add only a new top-level key `stats` (all Polish text for this feature). Insert it right before the line that closes the `S` object; do not change other keys. If an edit fails because the file changed, re-read and retry.
- Tests: `app/test/integration/stats/**` (and `app/test/unit/components/stats/**` if you test rendering).
- Do not edit the navigation; the orchestrator adds the "Statystyki" link.

## TDD and done
Red integration test first: seed closed cases covering all four buckets (plus open cases that must be ignored) in a test DB copy; assert every case lands in exactly one bucket, totals, share, breakdowns and reasons; no closed cases → empty totals and share 0. Then implement.

Finish with `npm run lint` (0 warnings), `npm run typecheck`, `npm test` all clean. If counts disagree with your expectation and you cannot resolve it from the ADR, stop and report instead of guessing. Report: files, test counts, any ADR ambiguity and how you resolved it.

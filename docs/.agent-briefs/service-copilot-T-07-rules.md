# Brief T-07 — Dates, known issues, rules engine, product cards, policies, config loaders

**Worktree:** `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp` (branch `feat/service-copilot-mvp`). Run commands from `app/` with npm.

## Goal
Pure, fully tested `domain/dates`, `domain/known-issues`, `domain/rules`; server loaders for product cards, policy documents and the two config files with startup checks.

## Read first (only these)
- `docs/ADR/001-decision-pipeline.md` §3.2–3.5, §4, §8 (authoritative), `docs/PRD.md` §6 AC-17–AC-24 and §11.3.
- `docs/policies/returns-policy.md`, `docs/policies/complaints-policy.md`.
- `app/src/domain/types.ts`, `app/src/domain/schemas/config.ts`, `app/config/known-issues.json`, `app/config/jev-thresholds.json`, `app/src/server/env.ts`, `app/src/server/startup.ts`, `app/src/ui/strings.pl.ts`. Do not edit types/schemas/strings/config; report needed changes instead.
- `course-materials/exercise-data/kb/*.md` (allowed course data; open no other course-materials file).

## Editable files
- `app/src/domain/dates/**`, `app/src/domain/known-issues/**`, `app/src/domain/rules/**`
- `app/src/server/kb/**`, `app/src/server/policies/**`, `app/src/server/config/**`, `app/src/server/startup.ts`
- `app/test/unit/domain/{dates,known-issues,rules}/**`, `app/test/unit/server/{kb,policies,config}/**`
No new dependencies. No `git add/commit/stash/switch`.

## Concurrent work (do not touch)
T-06 DB (`src/server/db/**`, `scripts/db-*`, `test/helpers/**`, `test/integration/db/**`), T-08 orchestrator (`src/domain/{routing,injection,proposal}/**`), T-09 images (`src/server/images/**`).

## Required API (consumed by routing, pipeline and prompts — keep names)
`domain/dates/index.ts`: `daysBetween(a, b): number`; `addMonths(d, n): string` (clamp to month end); `monthsBetween(from, to): { months: number; extraDays: number }` (whole months m with `addMonths(from, m) <= to`, extraDays = days from `addMonths(from, m)` to `to`); `formatMonthsPl({months, extraDays}): string` → `"24 mies."`, `"24 mies. i 1 dzień"`, `"24 mies. i 3 dni"`. ISO `YYYY-MM-DD` only, UTC, no system clock, no library.

`domain/known-issues/index.ts`: `isInsideWindow(window | undefined, purchaseDate): boolean` (inclusive bounds; no window → true); `knownIssuePolicyRef(classification): 'CMP-3' | 'CMP-4' | null`.

`domain/rules/index.ts`:
```ts
export interface RulesInput {
  caseInput: CaseInput;
  snapshot: OrderSnapshot | null;      // null when no order number or order not found
  product: ResolvedProduct | null;
  cardEntry: CardEntry | null;         // entry for product.productId, any classification
  image: { deviceVisible: boolean; matchesDeclaredCategory: 'yes' | 'no' | 'unclear' } | null;
  businessDate: string;
}
export function computeRules(input: RulesInput): RulesOutput  // RulesOutput in domain/types.ts
```
Rule rows (one `RuleResult` each, in this order, `ruleId` from `RuleId`): ORDER_PROVIDED, ORDER_FOUND, ORDER_STATUS, FORM_CONSISTENCY, DAYS_SINCE_PURCHASE, MONTHS_SINCE_PURCHASE, RETURN_WINDOW, WARRANTY, TRANSPORT_WINDOW, PRODUCT_CARD, KNOWN_ISSUE_WINDOW, CUSTOMER_HISTORY, IMAGE_SHOWS_DEVICE — semantics exactly ADR-001 §3.4. Details the routing code relies on:
- No order number → ORDER_PROVIDED `unverified`, ORDER_FOUND `not_applicable`, ORDER_STATUS `not_applicable`. Order number given but `snapshot` null → ORDER_FOUND `fail`. Found → `pass` and ORDER_STATUS `pass` only for `completed` else `fail`.
- FORM_CONSISTENCY: compare form category (exact) and model (normalised: lowercase, trim, collapse spaces) with `snapshot.selectedProduct`, date with `snapshot.orderDate`. `details: { mismatches: [{ field: 'category' | 'model' | 'purchaseDate', form, order }], humanTrigger: boolean }` where `humanTrigger` = a category or model mismatch. Status `fail` when there is any category/model mismatch, `info` when only the date differs, `pass` when none, `not_applicable` without a snapshot or selected product.
- Purchase date = `snapshot.orderDate` whenever a snapshot exists (any status), else form date with `purchaseDateVerified = false`; DAYS/MONTHS rows `unverified` then (value still computed and shown).
- RETURN_WINDOW (hard, RET-1), WARRANTY (hard, CMP-1) as ADR; they are computed even with an unverified date. `expectedByRules = 'reject'` when either fails.
- TRANSPORT_WINDOW (CMP-5): complaint with reason `damaged in transport` only.
- KNOWN_ISSUE_WINDOW: complaints with an entry of class `qualifying`/`excluding`: `pass` inside window (or no window), `fail` outside; policyRef CMP-3/CMP-4; otherwise `not_applicable`. `applicableEntry` in the output = that entry when the row passes, else null.
- PRODUCT_CARD: `pass` with card title in `valuePl` when `cardEntry`, else `info` "Brak karty produktu".
- CUSTOMER_HISTORY: `info`, `valuePl` like `"2 (ten sam produkt: 1)"`, `details: { count, sameProduct }` from `snapshot.customerHistory` (already excludes the current case); without snapshot `count 0`.
- IMAGE_SHOWS_DEVICE: `pass`/`fail` from `image.deviceVisible`; `unverified` when `image` is null.
- `valuePl` is Polish; days as an integer string.

`server/kb/index.ts`: `loadProductCards(kbDir, configEntries): Map<number, ProductCard>` where `ProductCard = { productId, title, category, filePath, specText, knownIssuesText, entry: CardEntry }`; title from the `# … - karta produktu` heading (strip the suffix), product ID from `**ID w bazie:**`, quote = first paragraph after the "Znane problemy" heading. Throws `KbConfigError` naming the product when config and cards do not match 1:1. `searchProductCards(cards, query, limit = 3)` — case-insensitive, diacritics-insensitive token match over title, spec and known issues; returns `{ productId, title, matchedText, score }[]` with score > 0, best first.

`server/policies/index.ts`: `loadPolicies(dir): { returnsText, complaintsText, ruleIds: Set<string> }`; parse IDs from heading lines (`### RET-1 — …`); throws `PolicyError` naming each missing ID of RET-1..5, CMP-1..6.

`server/config/index.ts`: `loadThresholds(file?)`, `loadKnownIssues(file?)` validated with the schemas in `domain/schemas/config.ts` (default paths `app/config/*.json` resolved from `process.cwd()`), throwing a named error on invalid content.

`server/startup.ts`: `initServer()` loads config, cards and policies once (from `getEnv()`), caches them, and throws on any startup error; export getters `getProductCards()`, `getPolicies()`, `getThresholds()`, `getKnownIssues()` that lazily init (scripts and tests call them without Next.js).

## Tests first (red → green)
ADR-001 §8 rows for dates, return window, warranty, batch window, card resolution by ID, policies loader, months since purchase, cancelled-order purchase date; plus: day 14 pass / 15 fail (2026-06-17 / 2026-06-16 vs 2026-07-01); 2024-07-01 pass / 2024-06-30 fail; leap day 2024-02-29 + 24 → 2026-02-28; X15 window 2025-09-30 out / 2025-10-01 in; SonicWave 2024-10-31 in / 2024-11-01 out; wrong-item return day 40 → RETURN_WINDOW not_applicable; Creator (product 12) entry is `info` → KNOWN_ISSUE_WINDOW not_applicable, applicableEntry null; determinism loop (100 runs deep-equal). Kb tests read the real cards and config. Run `npm run test:coverage` — `src/domain/{dates,known-issues,rules}` ≥ 95 % statements and branches. `npm test`, `npm run typecheck`, `npm run lint` green.

## Report (final message)
Files, exported API, test counts, coverage numbers for your modules, deviations, open questions. Under 60 lines.

# Brief T-13 — Layout, case form and progress view

Worktree: `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp`, app in `app/`. Run every command from `app/` (PowerShell, npm). Do not `cd` outside the worktree, do not read `.env`, do not read `course-materials/`, do not commit, do not push.

## Read first
- `docs/ADR/003-frontend.md` §3.1–3.5, D-301, D-302, §8 (test scenarios), TAC-003-01.
- `docs/PRD.md` §6 AC-01–AC-12 and §9.1; `docs/design-guidelines.md`; `assets/homepage.png` (brand reference).
- `docs/ADR/002-backend-api-and-persistence.md` §3.5 (SSE events) and §4–5 (MetaResponse, OrderLookupResponse, error shape).
- `app/AGENTS.md` (scoped rules), `app/src/app/globals.css` (tokens, `.btn`, `.field-input`), `app/src/app/layout.tsx`, `app/src/components/layout/*`.
- Existing shared code to reuse, not duplicate: `src/domain/schemas/api.ts` (`makeCaseFormSchema(businessDate)`, `fieldErrorsFrom`, `MAX_PHOTO_BYTES`), `src/domain/types.ts` (CATEGORIES, COMPLAINT_REASONS, RETURN_REASONS, PIPELINE_STEPS), `src/ui/strings.pl.ts` (all Polish text; `S.reasons`, `S.errors`, `S.progress`, `formatDatePl`).

## Files you own (create/edit only these)
- `app/src/app/page.tsx` (form page; keep it a server component that renders a client `CaseFormPage`)
- `app/src/components/form/**`, `app/src/components/progress/**`, `app/src/components/layout/**` (nav links "Nowe zgłoszenie" `/`, "Zgłoszenia" `/cases`)
- `app/src/ui/sse.ts` (SSE parser, pure), `app/src/domain/form/mismatch.ts` (pure mismatch computation; domain must stay pure — no React/Next/Node imports)
- `app/src/ui/strings.pl.ts` — **append only** new keys you need; do not change existing ones.
- `app/src/app/globals.css` — only add classes if needed.
- Tests: `app/test/unit/components/form/**`, `app/test/unit/ui/sse.test.ts`, `app/test/unit/domain/form/mismatch.test.ts`. Component tests run in jsdom via `// @vitest-environment jsdom` at the top of the file, with `@testing-library/react`.

## Behaviour
- `CaseForm` (client): fields in AC-01 order. Type = two-option segmented control (Reklamacja / Zwrot); switching resets reason category; description label adds "(wymagany)" for complaints. Order number + "Wczytaj zamówienie". Category select from `/api/meta`, model text, purchase date (`<input type="date">`, max = business date), reason select, description textarea, photo.
- Validation with the shared Zod schema on submit and on blur (D-302); errors under each field; first invalid field gets focus; values kept. Photo required ("Dodaj jedno zdjęcie urządzenia"), client pre-check of type (JPEG/PNG/WebP) and size (10 MB) with the PRD messages; a second selection replaces the first; thumbnail with name, size, "Usuń".
- `OrderLookup`: `GET /api/orders/{id}`; spinner + disabled button while loading; 400/404 message under the field (from `messagePl`); order box: date, status (warning when not `completed`, AC-12), customer ID, items (radio list when > 1; selection required before submit — "Wybierz produkt z zamówienia"), "Wcześniejsze zgłoszenia klienta: N" expandable (date, product, type, reason). Single item → pre-fill empty category, model, purchase date (= order date).
- `MismatchWarnings`: pure `computeMismatches(form, selectedItem, orderDate)` returning lines "Formularz: …, zamówienie: …" for category, model (case-insensitive, trimmed) and purchase date; warning box above submit; submission still allowed.
- Submit: `POST /api/cases` multipart with fields `type, orderId?, selectedProductId?, category, model, purchaseDate, reasonCategory, description, photo`. Non-SSE JSON error responses: 400 → map `fieldErrors` back onto fields; 413/415 → photo field error. Network failure → generic error.
- `ProgressView`: parse the SSE body of the POST response with `src/ui/sse.ts` (handles chunks split mid-event, `\r\n`, and a final event without trailing blank line). Events: `case {caseId}`, `step {step, status, message?}`, `done {caseId, status}`, `error {caseId, step, messagePl}`. Show the four steps (labels from strings) with waiting/running/done/error, `aria-live="polite"`. On `done` → `router.push('/cases/' + caseId)`. On `error` → failed step, message and "Ponów", which calls `POST /api/cases/{caseId}/retry` and reads its SSE body the same way (409 → "Analiza jest już w toku"). Keep the caseId; never resubmit the form.
- Header: business date from `/api/meta` already rendered by `BusinessDate` (server); add nav. Meta load failure on the form page → "Nie udało się wczytać konfiguracji" + reload button.
- Styling per design guidelines: navy headings, accent-blue primary buttons, existing `.btn` / `.field-input` classes. Desktop only (≥ 1280 px). Labels for every input.
- No Polish string literal in components (TAC-003-01); everything via `S`.

## Note on the backend
`POST /api/cases` and `/retry` do not exist yet (they wait for live model captures). Build the UI against the contract above. `GET /api/meta` and `GET /api/orders/{id}` work now.

## TDD and done
1. Write red tests first: schema messages (complaint spaces-only description, return empty ok), reason list switches and resets, mismatch (model "Nexon X13 Air" vs "Nexon X15" → one line; date-only difference → date line), SSE parser (chunked, CRLF, no trailing newline), photo pre-check messages, ProgressView error → Ponów calls retry (mock `fetch` in the component test with a `ReadableStream` body).
2. Implement; then `npm run lint`, `npm run typecheck`, `npm test` all clean (0 warnings).
3. Report back: files changed, test counts, anything you could not do, any string keys you added.

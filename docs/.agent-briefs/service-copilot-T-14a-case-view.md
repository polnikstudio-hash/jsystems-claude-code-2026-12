# Brief T-14a — Case view and case list

Worktree: `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp`, app in `app/`. Commands from `app/` (PowerShell, npm). Do not read `.env` or `course-materials/`; do not commit or push. Another agent works on `app/eval/**` in parallel; touch only your files.

## Read first
- `docs/ADR/003-frontend.md` §3.1–3.5, D-303, §5, §8 (component scenarios), TAC-003-01/03.
- `docs/PRD.md` §6 AC-30, AC-34, AC-35–AC-47 and §9.2–9.3; `docs/design-guidelines.md`; `assets/homepage.png`.
- `docs/ADR/002-backend-api-and-persistence.md` §4–5 (CaseDetail, CaseListItem, decision contract, chat endpoint contract).
- Existing code: `src/server/api/handlers.ts` (`buildCaseDetail` = the exact CaseDetail shape, `listCases`), `src/server/db/types.ts` (ProposalRow, MessageRow), `src/domain/types.ts` (RuleResult, ImageAnalysis, JevResult, RoutingResult, statuses), `src/ui/strings.pl.ts` (S.decision, S.route, S.ruleStatus, S.ruleNames, S.jevValues, S.reasonLabels, S.conflictLabels, formatDatePl, formatPercent), `src/components/progress/ProgressView.tsx` (reuse for the retry banner: it accepts `initial: Response`, `caseId`, `onDone`), `src/app/globals.css` (`.btn`, `.markdown`).
- AI SDK UI docs bundled in `app/node_modules/ai/docs/` (useChat, `DefaultChatTransport` with `prepareSendMessagesRequest` to send only the last message) and `@ai-sdk/react` 4.x installed.

## Files you own
- `app/src/app/cases/**` (`/cases` list page, `/cases/[id]` page: server components that load data through the handler functions or fetch, then render client components).
- `app/src/components/{case,chat,panel,list}/**`.
- `app/src/ui/strings.pl.ts` — append new keys only.
- Tests: `app/test/unit/components/case/**` (jsdom via `// @vitest-environment jsdom`, @testing-library/react).

## Behaviour (ADR-003 §3.2 table is the spec)
- `CaseView`: two columns (chat ≈ 2/3, panel ≈ 1/3), min width 1280 px. Banners: `analysis_error` → "Analiza nie powiodła się na etapie: {step}" + stored message + "Ponów" (POST `/api/cases/{id}/retry`, then inline `ProgressView` with `onDone` → reload); `analysing` + `running=false` → "Analiza została przerwana" + Ponów; `analysing` + `running=true` → "Analiza w toku…" and refetch `GET /api/cases/{id}` every 3 s until status changes.
- `ChatPane`: `useChat({ id: caseId, messages: initial UIMessages from CaseDetail.messages[].uiMessage, transport: DefaultChatTransport({ api: '/api/cases/{id}/chat', prepareSendMessagesRequest: send `{ message: lastMessage }` only }) })`. Markdown bubbles with react-markdown (no raw HTML, links `target=_blank rel="noopener noreferrer"`), label "Zaktualizowana propozycja" when the message has a `proposalVersion` > 1 / is a revision, typing indicator while submitted/streaming, per-message error + "Ponów" (`regenerate`), input disabled when closed, unsent input kept in localStorage per case (try/catch). After each finished reply call `onReplyFinished` so the page refetches CaseDetail. The chat endpoint does not exist yet (T-12) — build against the contract; test with mocked fetch only.
- `DecisionPanel`: photo thumbnail (`/api/cases/{id}/image`) + lightbox, collapsible image description, rules table with status labels, known-issue box, Jev table (value, probability %, threshold %, "niepewne" when not certain; "Jev niedostępny" when unavailable), routing box with route label, reasons and conflicts. "Potwierdź" disabled with a tooltip listing routing reasons whenever `confirmAllowed` is false; "Nadpisz decyzję" opens `DecisionDialog`. Data comes from CaseDetail fields `imageAnalysisJson`, `ruleResultsJson`, `jevJson`, `routingJson`, `latestProposal` (treat JSON columns defensively — they may be null).
- `DecisionDialog`: modal with focus trap, three radios (Akceptacja / Odrzucenie / Częściowy zwrot), reason textarea (≥ 10 chars after trim → else "Podaj uzasadnienie (min. 10 znaków)"), Zapisz/Anuluj; POST `/api/cases/{id}/decision`; on 200 replace CaseDetail with the response; 409 → show `messagePl` and refetch.
- `FinalDecisionBox` for closed cases (decision, source AI/pracownik, reason, date `decidedBusinessDate`).
- `/cases`: `CasesTable` with columns per AC-45, filters status and type (query string), pagination via `page`, row click → `/cases/{id}`, empty state "Brak zgłoszeń" with link to `/`. `StatusBadge`: W analizie / Błąd analizy / Do decyzji / Zamknięta.
- All Polish text via `S` (TAC-003-01). Desktop only.

## TDD and done
Red component tests first: Confirm disabled with tooltip when route ≠ auto; enabled when `confirmAllowed`; dialog blocks 10 spaces and < 10 chars, sends trimmed reason; retry banner for `analysis_error` (step name + Ponów calls retry) and for interrupted `analysing`; chat transport body contains only the last message (TAC-003-03); closed case disables chat input and shows FinalDecisionBox; empty list state. Then implement. Finish with `npm run lint` (0 warnings), `npm run typecheck`, `npm test` clean. You may start `npm run dev` with `$env:OPENROUTER_API_KEY='dummy-startup-check'` on port 3106 to look at `/cases` and an empty `/cases/1` 404; stop it afterwards (by PID of port 3106 only). Report: files, test counts, strings added, open issues.

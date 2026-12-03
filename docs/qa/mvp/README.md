# MVP manual QA report (T-18)

- Date: 2026-12-03, business date 2026-07-01
- Branch: `feat/service-copilot-mvp`
- Models: image and agent `openai/gpt-6-luna`, Jev `typesafe/jev-1.13` (real OpenRouter calls, no mocks)
- Thresholds: `app/config/jev-thresholds.json`, tuned on `eval/reports/2026-12-03-2017.json` (known_issue_match 0.85, user_caused_damage 0.90, recommended_decision 0.50, next_step 0.50)
- Driver: `app/scripts/qa-mvp.ts` (Playwright, Chromium, 1440 × 900, locale `pl-PL`), observation logs `qa-log.json`, `qa-log-auto.json`, `qa-log-error.json`

## Checks, recorded separately

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | clean |
| Lint | `npm run lint` (`--max-warnings 0`) | clean |
| Unit + integration | `npm test` | 42 files, 410 tests passed, 0 skipped; domain coverage 99.77 % lines, 96.61 % branches |
| E2E (real stack) | `npm run test:e2e`, run twice | 5/5 passed both times (2.5 min, 2.3 min) |
| Evaluation | `npm run eval` | `eval/reports/2026-12-03-2028.md`: 88 % decisions, 84 % routes, hard-rule decisions 7/7, injection pairs 3/3, exit 0 |
| Startup | `npx next dev -p 3105` | `✓ Ready in 2.1s`; `GET /api/meta` 200 |

## Flows exercised

| # | Flow | Screenshots | What the app showed |
|---|---|---|---|
| 1 | Form, empty submit | `01-form-empty.png`, `02-form-validation.png` | Polish field messages under every required field; user stays on the form |
| 2 | Return, changed mind, order 4903 (14 days), photo `laptop-2.webp` | `03-form-filled-order.png`, `04-progress.png`, `05-case-return-open.png`, `06-case-return-closed.png` | Order loaded (model filled), progress steps stream in, proposal with rules / Jev / routing. Route: employee (Jev `next_step` = human: photo shows another brand with signs of use). Accepted by override; status "Zamknięta" |
| 2b | Return on a phone order (5026), photos `phone-3.jpeg`, `phone-2.jpeg` | `05b-case-return-phone-3.png`, `05b-case-return-phone-2.png` | Both routed to an employee: the photos show an Apple phone while the order is a Pixelon One 15 (brand mismatch named in the conflicts) |
| 3 | Complaint, purchase 2024-06-30, no order (PRD AC-20) | `07-case-warranty-reject.png` | Rule "Gwarancja (24 miesiące)" = niespełniona (to 2026-06-30); decision "Odrzucenie"; route employee (no order, Jev below threshold); excluding known issue from the product card quoted |
| 4 | Complaint without order, human route, override | `08-case-human.png`, `09-override-too-short.png`, `10-case-human-closed.png` | "Potwierdź" disabled; 9-character reason rejected with "Podaj uzasadnienie (min. 10 znaków)"; saved override closes the case, reason shown, chat input disabled |
| 5 | Return with a photo without a device, chat revision | `11-case-more-info.png`, `12-chat-revision.png` | Route "Potrzebne informacje"; rule "Zdjęcie pokazuje urządzenie" = niespełniona. Chat reply streamed in Polish with the "Zaktualizowana propozycja" badge; route stays employee with conflict JEV_VS_RULES because Jev recommends rejection (ADR-001 §3.8) |
| 6 | Case list | `13-case-list.png` | Open, closed and failed cases with Polish statuses, final decision and source |
| 7 | Error + retry (server started with an invalid `VISION_MODEL`) | `14-analysis-error.png`, `15-analysis-error-retried.png` | "Błąd na etapie: Analiza zdjęcia" with "Ponów"; retry reruns the failed step and fails again with the same message; button enabled again after the stream ends |

Browser console errors in all flows: none.

## Brand comparison (`assets/homepage.png`, `docs/design-guidelines.md`)

Matches: CEMET logo top left with the product name in the brand blue italic; full-width navy navigation bar with white bold links; light-weight navy page headings; Open Sans body text; primary buttons in the brand blue, secondary in steel grey, disabled buttons in the pale blue tint; thin grey borders on panels; error red only for errors and failed rules; green only for closed status.

## Findings

| Finding | Outcome |
|---|---|
| The same next step listed twice when routing and agent differ only in case or a final period | Fixed in `05a407b` with a failing test first |
| Case photo missing on the first screenshots | Not an app defect: the screenshot was taken before the image loaded (checked in the browser: 863 × 843 rendered at 164 × 160). The QA script now waits for images |
| "Ponów" looked disabled right after a failed retry | Transient: disabled until the SSE stream closes, then enabled. The QA script now waits for the enabled state |

## Not covered or limited

- The automatic route with "Potwierdź" could not be reached with the real photos: every sample photo shows a real device of a brand other than the fictional catalogue products, and Jev routes those to an employee. The confirm path is covered by integration tests (`test/integration/api`, `test/integration/pipeline`) and the E2E happy path takes whichever action the app offers.
- Native browser controls in headless Chromium (date placeholder `mm/dd/yyyy`, "Choose File") follow the browser's own language, not the page; the app's text is Polish. In a Polish browser the date field shows `dd.mm.rrrr`.
- The Next.js dev indicator (bottom left) appears in the screenshots; it is not part of the production build.
- QA ran against `app/data/lab.db`; the cases created during QA remain there.

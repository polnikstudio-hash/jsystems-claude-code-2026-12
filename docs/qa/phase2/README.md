# Phase 2 manual QA report (T-24)

- Date: 2026-12-04, business date 2026-07-01
- Branch: `feat/service-copilot-phase2`
- Model: agent `openai/gpt-6-luna` (real OpenRouter calls, no mocks)
- Driver: `app/scripts/qa-phase2.ts` (Playwright, Chromium, 1440 × 900, locale `pl-PL`) against `npm run dev` with `NEXT_PUBLIC_PHASE2=1`; observation log `qa-log.json` (0 console errors)

## Checks, recorded separately

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | clean |
| Lint | `npm run lint` (`--max-warnings 0`) | clean |
| Unit + integration | `npm test` | 50 files, 538 tests passed, 0 skipped |
| E2E (real stack) | `npm run test:e2e` | 9/9 passed (2.8 min): 5 case specs, 3 analytics, 1 stats |
| Analytics eval | `npm run eval:analytics` | `eval/reports/analytics-2026-12-04-0823.json`: 10/10, exit 0 (earlier runs: `0817` 9/10 with q08 unknown product answered "0"; `0822` 9/10 with q04 asking about "Nexon X15 Creator"; both fixed in the prompt, rule 3a) |
| Startup | `npm run dev` | `GET /api/meta` 200 |

## Flows exercised

| # | Flow | Screenshot | What the app showed |
|---|---|---|---|
| 1 | Navigation | `01-nav.png` | Nowe zgłoszenie, Zgłoszenia, Analityka, Statystyki nadpisań |
| 2 | Analytics empty state | `02-analytics-empty.png` | Three example questions |
| 3 | Clear question "Ile reklamacji złożono w 2025 roku?" | `03-analytics-clear-answer.png`, `04-analytics-sql-shown.png` | Table with 121, summary with the period; "Pokaż SQL" shows the wrapped SELECT … LIMIT 201 |
| 4 | Ambiguous question "Ile reklamacji wpłynęło ostatnio?" then "Od 2025-01-01 do 2025-12-31" | `05-analytics-clarification.png`, `06-analytics-followup-answer.png` | One clarifying question, no table; the follow-up runs the query (121) |
| 5 | Override statistics | `07-stats.png` | 8 closed cases, 2 overridden (25 %); breakdowns by type, reason and product; reasons list with case links |

Not exercised by hand: the retry-limit answer (AC-63) and the stats empty state (AC-66); both are covered by integration and component tests.

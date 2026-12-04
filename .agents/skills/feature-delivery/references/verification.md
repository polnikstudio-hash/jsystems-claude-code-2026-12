# Verification and evidence

A task is done when the real app has been exercised, not when tests are green. Record every check separately; a green E2E run alone does not prove the app works, and a green unit suite cannot see prompt defects.

## Evidence table (use it in QA READMEs and PR bodies)

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | clean |
| Lint | `npm run lint` (`--max-warnings 0`) | clean |
| Unit + integration | `npm test` | N files, M tests passed, 0 skipped |
| Coverage | `npm run test:coverage` | domain ≥ 95 % |
| E2E (real stack) | `npm run test:e2e` | k/k passed (duration) |
| Real-model eval | `npm run eval…` | report path, score, gate result |
| Startup | `npm run dev` | `GET /api/meta` 200 |
| Manual QA | `npx tsx scripts/qa-<phase>.ts <url>` | screenshots, 0 console errors |

## Real-model evaluation

- About 10 fixed cases per LLM feature: mostly clear ones with expected values computed by an independent query, plus the cases the prompt is most likely to get wrong (ambiguous wording that needs a clarifying question, an entity that does not exist, a hard rule that must override the model).
- Score the observable result (table values, decision, presence of a clarification marker, number of executed queries), not the wording.
- Gate on what matters (for example ≥ 8/10 and zero forbidden actions), write a JSON report per run under `eval/reports/`, commit the final report and keep earlier failing reports as evidence when they explain a fix.
- Rerun after every prompt change. Fixing one case can break another (a "check the product name first" rule made the agent ask about "Nexon X15 Creator" when "Nexon X15" matched exactly).
- If a case fails because of an app defect, fix the app, do not loosen the check.

## Manual QA script pattern

A small Playwright script against the running dev server (pattern: `app/scripts/qa-mvp.ts`, `app/scripts/qa-phase2.ts`):

- one function per flow; `shot(page, name, flow, step, observed)` waits for images to load, takes a full-page screenshot and appends an observation (URL, visible text, table cells) to a log;
- listen to `console` errors and `pageerror`, ignore HMR noise, write them to `qa-log.json`;
- wait for streaming to settle (a "typing" indicator hidden, an enabled retry button) before each screenshot;
- write `docs/qa/<phase>/README.md` with the evidence table, the flows (screenshot, what the app showed) and what was not exercised by hand.

Look at the screenshots yourself before reporting; compare with the brand reference (`assets/homepage.png`, `docs/design-guidelines.md`).

## Independent review prompt (skeleton)

```
Independent code review of <scope>. Worktree <path>, branch <branch>. Review the committed diff
`git diff origin/main...HEAD -- app/` (simple git commands only). Spec: <ADR §…>, <PRD AC-…>.
Rules: <AGENTS.md files>. Focus in priority order: (1) anything that lets <untrusted input> write,
escape, hang or exhaust the app; (2) hard rules enforced in code; (3) <domain logic> vs spec;
(4) API validation, error paths, secrets/PII in logs; (5) repository boundaries.
Read-only: no edits, no commits, no .env. Probe scripts only in <scratch dir>.
Report verified findings (severity, file:line, failing scenario, fix) separately from suspicions;
say which checks you ran. No praise, no summary.
```

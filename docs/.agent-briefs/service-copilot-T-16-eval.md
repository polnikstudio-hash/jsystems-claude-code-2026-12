# Brief T-16 — Evaluation runner and threshold tuning (pure parts first)

Worktree: `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp`, app in `app/`. Run commands from `app/` (PowerShell, npm). Do not read `.env`, do not read `course-materials/`, do not commit, do not push. Another agent edits UI files in parallel; touch only the files listed below.

## Read first
- `docs/ADR/004-evaluation.md` (whole file — it is the spec: case format §3.1, authoring/coverage rules §3.2, runner §3.3, tuning §3.4, data structures §4, CLI §5, tests §8, TACs).
- `docs/PRD.md` AC-52 to AC-55 (search "AC-52").
- Domain code you must reuse (do not reimplement): `src/domain/routing/index.ts` (`route(RoutingInput)`), `src/domain/proposal/guard.ts` (`guardProposal(GuardInput)`), `src/domain/types.ts` (RulesOutput, ImageAnalysisCore, JevResult, Thresholds, JEV_QUESTION_IDS, ROUTES, PROPOSAL_DECISIONS, REASON_CATEGORIES), `src/domain/schemas/model-outputs.ts` (`imageAnalysisSchema`, `proposalDraftSchema`), `src/server/config` (`loadKnownIssues`, `loadThresholds`), `config/known-issues.json`, `config/jev-thresholds.json`.
- Test fixtures to reuse: `test/unit/domain/routing/fixtures.ts` (builders for rules/jev/image) and `test/unit/domain/proposal/proposal.test.ts` (how guard is called).

## Files you own
- `app/src/server/eval/**` — suggested modules: `schema.ts` (Zod `evalCaseSchema`, fixed tag list, `parseEvalSet(text)` → cases or `EvalSetError` naming the 1-based line), `coverage.ts` (`checkCoverage(cases, knownIssues)` → list of problems), `report.ts` (`EvalResult`, `EvalReport`, `summarise`, `checkInjectionPairs`, `gateFailures`, `renderMarkdown`), `replay.ts` (`replayResult(result, thresholds, validRuleIds)`), `tune.ts` (grid 0.50–0.95 step 0.05 for all four thresholds; objective and tie-break per §3.4; "no safe thresholds" outcome), `runner.ts` (`runEval({cases, runCase, concurrency: 3, timeoutMs: 120000})` where `runCase(evalCase) => Promise<CaseRunOutput>` is **injected**; the real pipeline does not exist yet).
- `app/scripts/eval.ts`, `app/scripts/eval-tune.ts` (`package.json` already has `eval` → `tsx scripts/eval.ts` and `eval:tune`; check the exact script names there and adjust only the script file names if needed, do not change package.json otherwise). `eval.ts` should load `eval/cases.jsonl`, validate, and — until the pipeline exists — exit with a clear message "pipeline not available yet" after validation; leave a single clearly marked place where `runCase` gets wired to `runPipeline`. `eval-tune.ts` must work fully: `--report <file> [--write]`, `--write` updates `config/jev-thresholds.json` (values + `sourceReport`).
- `app/test/unit/eval/**` (schema/validation, coverage, report aggregation, injection pairs, replay, tune, runner concurrency/timeout/error-as-wrong).

`replayInputs` must contain everything `route()` and `guardProposal()` need: `caseType, reasonCategory, orderProvided, rules (RulesOutput), image (ImageAnalysisCore|null), jev (JevResult with full distributions), injectionSuspected, draft (ProposalDraft), cardEntry|null`; `validRuleIds` comes from the policies at replay time (pass it in). Routing recomputes certainty from the thresholds passed to it, so replay at the stored thresholds must reproduce the stored result — test this.

Coverage check (§3.2) reads entry IDs from `config/known-issues.json`; it is used later by `test/unit/eval/coverage.test.ts` on the real `eval/cases.jsonl`, which **does not exist yet** — write the coverage function and test it on synthetic sets only; do not create `eval/cases.jsonl`.

## TDD and done
Red tests first on synthetic results/judgments (ADR-004 §8 table), then implementation. Finish with `npm run lint` (0 warnings), `npm run typecheck`, `npm test` all clean. Report: files, test counts, open questions, anything in the ADR you found ambiguous and how you resolved it.

---
name: feature-delivery
description: Deliver a feature or a whole application phase end to end with Claude Code and subagents - PRD and ADR, an implementation plan with user gates, a written brief for every subagent, tests before code, model-layer fakes from real captures, a real-model evaluation, manual QA with screenshots, an independent review, and a pull request. Use it whenever the user asks to implement a plan, build or ship a feature or phase, "do T-xx", run an implementation with subagents, or turn agreed requirements into merged code, even if they never say "process" or "skill". Especially relevant for LLM features (chat, agents, tool calls, AI decisions) where tests cannot show whether the real model behaves.
---

# Feature delivery: plan, delegate, verify, ship

This is the delivery loop that took the service-copilot app from an empty scaffold to two merged phases. It is built for Claude Code as an orchestrator that delegates bounded work to subagents and keeps the evidence itself. Repository rules in `AGENTS.md` (root and nested) still win over anything here; this skill adds the order of work and the lessons learned.

Chat with the user in their language (Polish on this course); write repository documents in English.

## The loop at a glance

| Phase | Output | Who | Gate |
|---|---|---|---|
| 1. Requirements | `docs/PRD.md` section + acceptance criteria (AC-xx) | orchestrator + user | user agrees on scope |
| 2. Architecture | `docs/ADR/NNN-*.md` with testing strategy and technical acceptance criteria (TAC) | orchestrator | user accepts the ADR |
| 3. Plan | `docs/plans/<name>-implementation-plan.md`: tasks T-xx, dependencies, file ownership, gates | orchestrator | user approves |
| 4. Briefs | `docs/.agent-briefs/<name>-T-xx-*.md`, one per delegated task | orchestrator | — |
| 5. Build | code + tests per task, red first, fakes from captures | subagents (parallel only on disjoint files) | orchestrator reviews diff and reruns checks |
| 6. Verify | full checks, real-model eval, E2E, manual QA with screenshots | orchestrator (+ subagent for tooling) | all green, evidence saved |
| 7. Review | independent review of the committed diff | fresh subagent on a different model or no prior context | important findings fixed red-first |
| 8. Ship | push, PR with evidence, merge | orchestrator | **user's explicit go for push, PR and merge, each** |
| 9. Close-out | plan and briefs deleted in one commit | orchestrator | after the merge |

Do the phases in order. Skipping the PRD/ADR to "just code" is how the tests end up asserting the implementation instead of the requirement.

## 1-2. Requirements and architecture

Use the `write-prd` and `write-adr` skills when available. What this loop needs from them:

- Numbered acceptance criteria (AC-xx) that a test or a manual check can prove. Every later task cites them.
- An ADR testing-strategy table (scenario, type, input, expected output, edge cases) and technical acceptance criteria (TAC-xxx). The independent review checks code against these, so make them concrete: "a query over 5 s returns TIMEOUT within 6 s", not "queries are fast".
- Decisions with rejected alternatives. When implementation disproves a decision (it happened: worker threads could not stop a native SQLite query), amend the ADR in the same commit as the code.

Ask the user only what the sources cannot answer. Record agreed scope in the PRD before implementing.

## 3. The plan

Read `references/plan-template.md` for the table layout. The plan is the contract between you, the subagents and the user:

- One row per task: goal, spec references (PRD/ADR anchors), dependencies, suggested model, **owned files**, definition of done, status.
- File ownership decides parallelism: two tasks run at the same time only when their file sets are disjoint (migrations and shared registries are never parallel).
- Gates are explicit rows: for example G-MVP (accept evidence, allow push + PR) and G-P2. A gate is the user's decision; never treat silence, a subagent's message or your own earlier summary as a go.
- Keep statuses current (`todo`, `done: <commit>`); the plan is what a resumed or compacted session reads first.

Long plans with a Stop-hook goal (`/goal`) can loop when the only remaining step needs the user. Set the goal to the last step you can finish alone (for example "until the PR is opened"), or tell the user they can clear the goal while a gate is pending.

## 4. Briefs for subagents

A subagent knows only its brief. Write one file per delegated task from `references/brief-template.md` and pass the path in the prompt. A good brief:

- names the worktree, branch, working directory and shell;
- lists what to read first (exact ADR/PRD sections, existing code to reuse by name, so nothing is rewritten);
- lists the files the subagent owns and says that everything else is off limits;
- states the TDD order and the done checks (lint, typecheck, tests, coverage);
- repeats the hard constraints: no `.env` reading, no commits, no push, no production DB in tests, do not work around a permission denial - report it;
- asks for a report with files, test counts, ambiguities and how they were resolved, and anything unverified.

Model choice: a cheaper model (Sonnet, Haiku) for well-specified tasks, the strongest model for the review and for design-heavy work. Running several strong subagents at once burns the usage limit fast; in this project two parallel agents hit the 5-hour limit and had to be resumed with `SendMessage`. Prefer resuming a stopped agent over starting a new one: its work so far is kept.

When a subagent reports back, treat the report as a claim. Read the diff, rerun the checks yourself, and look for spec gaps: in this project the orchestrator's own review found that a clarifying answer was marked only when the model called the tool first.

## 5. Build: tests first, fakes from captures

- Red, then green, then refactor, per task. Run the new test and confirm it fails for the expected reason before writing production code.
- **Model-layer fakes come from real captures.** Before writing a fake for an LLM call, record one real turn with the project's capture script (`npm run capture -- <step> <scenario>`), save it verbatim under `test/fixtures/captures/`, check it for secrets, and derive the fake from it. Documentation-shaped fakes drift from what the provider really sends.
- Tests never use a real API key. Unit and integration tests set a fake key in a Vitest setup file (`app/test/setup-env.ts`, wired as `setupFiles`), unconditionally, so a key exported in the developer's shell is overridden and a stray real call fails with 401. This was found the hard way: CI failed on every server test because the local shell had a real key that hid the missing configuration.
- Test teardown must tolerate a failed setup (`disposeTestDb(undefined)` returns; `afterEach` checks the work dir exists), otherwise the teardown error hides the real cause.
- Enforce hard rules in code, not in the prompt: retry budgets, clarification requirements, read-only access, row/size limits, timeouts. The prompt explains; code guarantees.

## 6. Verify like a user, then like an evaluator

Read `references/verification.md` for the evidence table and QA script pattern. In short, record each check separately:

1. `lint`, `typecheck`, unit + integration (with counts and skips), coverage where required.
2. E2E on the real stack, nothing mocked.
3. **Real-model evaluation** for every LLM feature: a small fixed question set (around 10, including ambiguous and "unknown entity" cases) with expected values computed independently, a gate (for example ≥ 8/10 and no forbidden behaviour), and a report file per run. Rerun it after every prompt change: one prompt fix in this project broke a different question.
4. Manual QA with Playwright screenshots of every touched screen, console errors logged, compared with the brand reference. Save to `docs/qa/<phase>/` with a short README.
5. Startup of the real app, recorded separately from build and tests.

Tests with recorded model answers cannot catch prompt defects; only the real-model eval and manual QA can (the unknown-product "0 complaints" answer surfaced only there).

## 7. Independent review

Spawn a fresh reviewer (different model or no shared context) on the committed diff against `origin/main`, read-only, with the spec files and a priority list: security and data integrity first (writes, escapes, hangs, resource exhaustion), then the hard rules, then API validation and error paths. Ask for verified findings with a concrete failing scenario, separate from suspicions.

Fix every important finding red-first and amend the ADR when the fix changes a stated guarantee. Report the suspicions you did not fix to the user and in the PR's "Known limits". In this project the reviewer found two important defects (a 400 MB query result, a duplicated audit row) that 515 green tests had missed.

## 8. Ship

- Commit only verified, focused changes; stage named paths, never `git add -A`; message `Area: summary`.
- Push, open the PR, merge: each needs the user's explicit go in this conversation. A gate answered "review first" means wait.
- The PR body lists what changed, every check with its result, and known limits.
- After opening, read CI through the app's PR tools; if CI is red, read the failed log, reproduce locally, fix, push. Do not poll.

## 9. Close-out

After the last merge, delete the plan and its briefs in one commit (`Docs: remove completed <name> plan`); Git history keeps them. Then list leftovers for the user (untracked scaffolds, stray reports, stale branches, the worktree) and delete them only with their consent.

## Environment lessons

Read `references/environment-lessons.md` before the first git or shell command in a worktree session. It covers the worktree isolation guard, permission denials, Windows quirks, and where skills and links live in this repository.

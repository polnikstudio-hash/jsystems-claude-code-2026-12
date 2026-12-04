# Implementation Plan — Hardware Service Decision Copilot (MVP + Phase 2)

> **Status: APPROVED (G-0, 2026-12-03) — executing in worktree `.claude/worktrees/service-copilot-mvp` on `feat/service-copilot-mvp`. Pushes, PRs and merges still need the user's go at each gate.**

**Plan name:** `service-copilot` · **Date:** 2026-12-03 · **Orchestrator:** Claude Opus 5.5
**Sources of truth:** [PRD](../PRD.md), [ADR-000](../ADR/000-main-architecture.md), [ADR-001](../ADR/001-decision-pipeline.md), [ADR-002](../ADR/002-backend-api-and-persistence.md), [ADR-003](../ADR/003-frontend.md), [ADR-004](../ADR/004-evaluation.md), [ADR-005](../ADR/005-analytics-phase2.md), [design guidelines](../design-guidelines.md) + `assets/`, [policies](../policies/), [AGENTS.md](../../AGENTS.md).
**Product context:** internal PoC for one electronics retailer's support team, single local user group, synthetic data, no regulated-sector obligations beyond consumer-return/warranty rules ([PRD §1–3, §8](../PRD.md)).

This plan covers the whole application: Phase 1 MVP ([PRD §1 table](../PRD.md)) and Phase 2 analytics. It links requirements instead of copying them. Where the documents are inconsistent, §3 states the resolution the orchestrator applies in task T-00.

---

## 1. Baseline (inspected 2026-12-03)

| Item | Finding | How verified |
|---|---|---|
| Branch / HEAD | `main` at `f647bdd` "Docs: returns and complaints policies with rule IDs" (on top of `c1eca33` PRD + ADRs); branch `app-implementation` exists locally and on origin (unrelated earlier work, kept intact) | `git log`, `git branch -a` |
| Working tree | Policies, PRD X15 Creator amendment committed in `f647bdd`. **`docs/ADR/001-decision-pipeline.md` is being edited by another session while this plan was written** (uncommitted, +32/−23 lines: retries/timeouts, `MONTHS_SINCE_PURCHASE`, hard-rule finality, `WARRANTY_NO_KNOWN_ISSUE` narrowed, `IMAGE_OTHER_DEVICE`, guard keeps reject on human route). This plan does not touch that file until that session commits. | `git status`, `git diff` |
| Application | `app/` contains only `README.md`: no `package.json`, no source, no tests. | `ls app` |
| Baseline tests | None exist, so there is no baseline failure; the first green run is created in T-04. | — |
| Runtime | Node v24.22.1, npm 11.19.1; pnpm absent (use npm). PowerShell 7 + Git Bash. | `node -v`, `npm -v` |
| Sample data | `course-materials/exercise-data/` with `schema.sql`, CSVs, `load-sqlite.mjs` (deletes and recreates `lab.db` in the CWD), 12 kb cards. | read |
| GitHub | `polnikstudio-hash/jsystems-claude-code-2026-12`, viewer ADMIN, default `main`, `gh repo set-default` = same repo, **Issues disabled** → tracking in the Status column only (user decision). | `gh repo view`, `gh issue list` |
| OpenCode | v2.2.5; `openrouter/openai/gpt-6-luna` and free models (`opencode/mimo-v2.6-flash-free`, `opencode/deepseek-v4.1-flash-free`, …) listed; `run` supports `-m`, `-f`, `--agent`, `--format json`, `--auto`; no project `opencode.json` yet. | `opencode models`, `opencode run --help` |
| Context7 | MCP configured, but **monthly quota exceeded** on 2026-12-03; `npx ctx7@latest` CLI runs. | MCP call, `ctx7 --help` |
| Playwright | `@playwright/test` will be a devDependency (T-04); Playwright MCP is configured; no global `playwright-cli`. | `which` |
| Secrets | `.env` reads are denied to agents (good). `OPENROUTER_API_KEY` presence and Decisions API access are **not verified** (T-02). | deny rule |
| `.gitignore` | Ignores every `.agent-briefs/` folder, `*.db`, `.env*` (except `.env.example`), Playwright outputs. | `git check-ignore` |

---

## 2. Prerequisites the user provides

| ID | Prerequisite | Needed by | Blocking? |
|---|---|---|---|
| U-1 | `app/.env` with a valid `OPENROUTER_API_KEY` that has access to `openai/gpt-6-luna` and the Decisions API model `typesafe/jev-1.13` (agents never read `.env`) | T-02 | Yes — critical path |
| U-2 | Context7 API key (free) configured for the MCP/`ctx7` CLI, or accept the fallback "official docs URLs from the ADR tables" | All workers | No (fallback exists, costs more tokens) |
| U-3 | Four real photos in `app/test/fixtures/images/`: undamaged device in box, device with clear signs of use, damaged device (cracked screen), unrelated object. No people, no personal data, no EXIF location. | T-14, T-15 | Yes for T-14 and photo eval cases |
| U-4 | Approval at each review gate (§9) before push/PR | Gates | Yes |

---

## 3. Contradictions and ambiguities found (resolution applied in T-00)

The plan, PRD, ADRs, policies and AGENTS.md were checked against each other. Each item could stop an agent or leave it guessing.

| # | Where | Problem | Resolution (orchestrator decision, reviewable) |
|---|---|---|---|
| C1 | `.gitignore` vs plan prompt | `.agent-briefs/` is ignored everywhere, so `docs/.agent-briefs/` cannot be committed | User decided: change to `/.agent-briefs/` (root only), add `/.agent-logs/`. T-01. |
| C2 | Plan prompt vs repo | GitHub Issues disabled | User decided: Status column only; task IDs `T-nn` in plan and task list. |
| C3 | Working tree | Another session is editing ADR-001 during planning, although you said the doc edits were final | T-00 starts only after that session commits; the orchestrator then re-checks C4–C9 against the committed text and applies only what is still open. |
| C4 | [ADR-001 §3.8](../ADR/001-decision-pipeline.md) (committed `c1eca33`) | Human trigger `WARRANTY_NO_KNOWN_ISSUE` fires before the automatic rows, so "excluding known issue → reject" and "transport damage → accept" can never be reached | **Being fixed by the other session** (trigger narrowed to exclude transport, user damage and matches). T-00 verifies each automatic row is reachable. |
| C5 | ADR-001 §3.6 / §3.8, [PRD §11.4](../PRD.md) | "Wrong item delivered" is checked against `matchesDeclaredCategory` (the form category, which the support agent fills from the order), and the accept row's "description confirms" path is blocked by the trigger; text-only confirmation would also be injection-prone. **Still open in the uncommitted edit.** | Recommended: for "wrong item delivered" the vision prompt receives the ordered product name and category and returns `matchesOrderedProduct` (`yes`/`no`/`unclear`); confirmed = order found **and** `matchesOrderedProduct = no`; description alone never confirms. Apply in T-00 if you agree. |
| C6 | ADR-001 §3.8 vs [PRD §4.3](../PRD.md) ("regardless of Jev") | Jev-derived human triggers (low confidence, Jev unavailable) route hard-rule rejections to a human | **Resolved differently by the other session:** the reject decision is final, but any trigger may still set route `human`. Consistent with PRD §11.4 ("routing auto unless a human trigger applies"). This plan adopts it; eval labels follow (decision `reject`, route per triggers). |
| C7 | [PRD §4.5](../PRD.md) / AC-38 vs ADR-001 §3.11 and AC-40 | PRD says an updated proposal "replaces the proposal used by Confirm"; ADR keeps human-routed revisions advisory with Confirm disabled | ADR wins (consistent with AC-40). Amend PRD §4.5 wording in T-00: a revision becomes confirmable only when its route is `auto`. |
| C8 | ADR-001 §3.10 vs PRD §4.3 | Guard mapped route `human` → `needs_human`, hiding the rule-based reject | **Being fixed by the other session** (guard keeps `reject` on every route). T-00 verifies PRD AC-30 labels still fit. |
| C9 | ADR-001 §3.8 | Return with `signsOfUse = clear` has no automatic row | Keep it human (`NO_AUTOMATIC_RULE`, RET-2/RET-4 need inspection); state it explicitly in §3.8; evaluation labels it `needs_human`. |
| C10 | AGENTS.md "Do not read `course-materials/`" | Tasks need the sample data and kb cards | Allowed scope is exactly `course-materials/exercise-data/` (named by the user in the PRD brief). Every brief states this; no other course file may be opened. |
| C11 | AGENTS.md Manual QA "Playwright CLI" | No global Playwright CLI | Use `npx playwright` from `app/` (installed in T-04) for screenshot scripts and E2E, or Playwright MCP tools in the orchestrator session. No global installs. |
| C12 | Plan prompt "Context7 first" | Context7 quota exhausted | U-2; until then, use the official links in the ADR documentation tables and `--help`; web search last. |
| C13 | [ADR-004 §8](../ADR/004-evaluation.md) | The coverage check of `eval/cases.jsonl` in `npm test` would fail until the set exists | The coverage test is added in T-15, together with the set. |
| C14 | Root `.env.example` vs `app/` project root | Two example files possible | `app/.env.example` is authoritative ([ADR-000 §7](../ADR/000-main-architecture.md)); root file left untouched (course scaffold). |
| C15 | [ADR-005](../ADR/005-analytics-phase2.md) status "Proposed" | Phase 2 must not start on a proposed ADR | Gate G-MVP: the user accepts ADR-005 (status → Accepted) before P6 starts. |
| C16 | AGENTS.md has no PR policy; user CLAUDE.md requires explicit request for push/PR | When to open PRs | One branch and one PR per phase group (MVP, Phase 2), pushed only after the user's go at the gate. |
| C17 | Jev via the Decisions API (alpha) | Access with the user's key unverified; API shape may change | T-02 spike first. If it fails, stop and ask the user to choose a fallback through a **proposed ADR** (§10); no invented substitute. |

No contradiction was found between the policies and PRD §11.3/§11.4 after the X15 Creator amendment.

---

## 4. Execution model

### 4.1 Roles

- **Orchestrator (Claude Opus 5.5, this session or the `/goal` session):** architecture decisions, contradiction resolution, shared contracts, briefs, dispatch, diff review, re-running checks, integration, Git index/commits/branches, manual QA, gate packages. It is the only actor that stages, commits or switches branches.
- **Claude Code subagents** (Agent tool, ad hoc, `model: sonnet` or `haiku`): implementation tasks with a brief. No custom role files: every task is one-off, so an exact brief is enough ([AGENTS.md › Sub-agents](../../AGENTS.md)). The `.claude/agents/` folder does not exist; the inert examples in `course-materials/agent-configs/` are not used.
- **OpenCode headless** (`opencode run`, `openrouter/openai/gpt-6-luna`; free models as fallback): read-heavy research and data mining that return conclusions only.
- **Review and final acceptance:** an independent fresh Opus subagent (or `/code-review`), then the human.

Escalation: a worker whose result fails the orchestrator's re-run twice, or who reports a contract misunderstanding, is escalated one level (Haiku → Sonnet → Opus orchestrator). The orchestrator records the escalation in the Status column.

### 4.2 Rules every worker brief contains

1. Exact editable files; everything else read-only. No `git add/commit/switch/stash`; return a summary of the diff and the commands run.
2. Concurrent tasks running at the same time and their files.
3. TDD per [AGENTS.md › TDD Rules](../../AGENTS.md): write the failing behavioural test first, run it, show the expected failure, then implement.
4. Docs lookup order: Context7 (`ctx7` CLI or MCP, IDs from the ADR tables) → the tool's own `--help` → official doc links in the ADR tables → web search last.
5. Allowed course data: only `course-materials/exercise-data/` (C10).
6. Mocks: unit/integration tests may fake only the model layer (`VisionClient`, `JevClient`, `ProposalClient`, chat model), and only from captures in `app/test/fixtures/captures/` (T-02). E2E and manual tests use the real app, real OpenRouter models and the real Jev Decisions API, with no mocks.
7. Report contradictions instead of resolving them; the worker cannot change scope or accept its own work.
8. Commands: run from `app/` with npm (`npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run db:setup`, `npm run db:migrate`, `npm run eval`, `npm run eval:tune`, `npm run dev`); defined in T-04.

### 4.3 Briefs and logs

- Compiled by the orchestrator **just before dispatch** at `docs/.agent-briefs/service-copilot-<task-id>-<short-name>.md`, containing: goal, links to PRD/ADR sections, the relevant source excerpts and current contracts (domain types, API shapes), predecessor outputs, editable files, ordered steps, test inputs with expected results, verification commands, concurrent work, report format.
- Briefs and this plan are committed while work runs (after C1 is fixed in T-01). Worker logs go to `.agent-logs/` (gitignored).
- When the Definition of Done is met (§8), T-25 deletes this plan and all `docs/.agent-briefs/service-copilot-*` files in one commit; Git history keeps them.

### 4.4 OpenCode headless (used in T-03, T-15a)

- Config: T-01 adds a project `opencode.json` (V2 `permissions` array, last match wins) allowing `read`/`glob`/`grep` everywhere, `edit` only under `.agent-logs/**`, `shell` only for read-only commands needed by the task (`node *`, `npx ctx7*`, `git log *`, `git show *`), and denying `git commit *`, `git push *`, `git add *`, reads of `**/.env*`. Unmatched actions default to `ask`, which can hang a headless run, so every needed action gets an explicit rule. `--auto` is **not** used.
- Command (PowerShell, from repo root):

```powershell
opencode run -m openrouter/openai/gpt-6-luna --agent plan -f docs/.agent-briefs/service-copilot-T-03-research.md "Do the task described in the attached brief. Print only the final report." 2>&1 | Tee-Object -FilePath .agent-logs/service-copilot-T-03-research.log
```

- The brief is attached with `-f`; the read-only built-in `plan` agent limits edits; the report is taken from the log, checked by the orchestrator, and only its conclusions enter a brief. Free fallback: `-m opencode/deepseek-v4.1-flash-free` (check `opencode models` first; the list changes).

### 4.5 Branching and commits

- Phase group MVP: branch `feat/service-copilot-mvp` from `main` after T-01. Phase 2: `feat/service-copilot-phase2` from `main` after the MVP PR is merged by the user.
- One commit per task row, message `Area: summary` ([AGENTS.md › Commit Rules](../../AGENTS.md)), named-path staging only.
- One checkout, no worktrees: parallel tasks have disjoint files (§6). A worktree would be requested from the user only if two tasks had to edit the same file in parallel; none do.

---

## 5. Dependency matrix (authoritative; Status is updated during execution)

Status values: `todo`, `ready`, `in-progress (worker)`, `review`, `done (commit)`, `blocked (reason)`, `escalated`.

### P0 — Documents, tooling, live model check

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T-00 Docs consistency | Other session's ADR-001 edit committed; remaining open items (C5, C7, C9) applied; ADR-004 tag for `matchesOrderedProduct` if C5 accepted | §3 C3–C9; [ADR-001 §3.6–3.10](../ADR/001-decision-pipeline.md); [PRD §4.5, §11.4](../PRD.md) | User review of this plan; other session finished ADR-001 | Orchestrator (Opus): architecture text | `docs/PRD.md`, `docs/ADR/001-*.md`, `docs/ADR/004-*.md` | Diff review; every routing row reachable (orchestrator walks each row of §3.8 with one example); commit `Docs: resolve remaining routing contradictions` on `main` | done (746044e) |
| T-01 Repo hygiene | Briefs committable, logs ignored, OpenCode config, plan committed, MVP branch created | §3 C1; §4.3–4.5 | T-00 | Orchestrator | `.gitignore`, `opencode.json`, this plan | `git check-ignore -v docs/.agent-briefs/x.md` prints nothing; `.agent-logs/x` ignored; `opencode run --agent plan` smoke prompt returns; commit `Chore: plan, brief and OpenCode setup` | done (7884d05) |
| T-02 Live model spike + captures | Real responses saved for vision (2 photos), Jev `experimental_evaluate` (4 questions), proposal structured output, one tool-calling chat turn; each capture has date, model ID, request summary, full response, no secrets | [ADR-000 D-04, D-07](../ADR/000-main-architecture.md); [ADR-001 §3.6–3.11](../ADR/001-decision-pipeline.md); AGENTS.md mock rule | U-1, U-3 (2 photos), T-04 deps installed | Sonnet 5.5 subagent: SDK calls + careful capture formatting; Opus reviews | `app/scripts/spike/*`, `app/test/fixtures/captures/*` | Orchestrator re-runs one capture; Jev returns probabilities for all 4 questions. **If Jev fails → stop, §10 fallback ADR.** Commit `Test: capture real model responses` | done (8ed1a16): Jev available, captures committed, no ADR-006 |
| T-03 Version research | Short note: exact APIs at installed versions (AI SDK 7 `experimental_evaluate`, `Output.object`, `useChat` v4 transport, OpenRouter provider `decisionModel`, Next 16 route handlers + `serverExternalPackages`, `node:sqlite` in Next/Vitest, sharp 0.35) | ADR-000 §2 | T-01 | OpenCode `gpt-6-luna` (`--agent plan`): reads many docs cheaply; conclusions only | `.agent-logs/` (report); orchestrator copies conclusions into briefs | Orchestrator spot-checks 3 claims against `--help`/docs; no commit except briefs | done (local docs in node_modules replaced OpenCode research; see app/AGENTS.md) |

### P1 — Scaffold, contracts, data

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T-04 Scaffold | Next.js 16 TS app in `app/` with Tailwind 4, ESLint (+ import restriction for `src/domain`), Prettier, Vitest + coverage, Playwright config, tsx, scripts from §4.2 rule 8, env validation, `app/.env.example`, `serverExternalPackages: ['sharp']`, logo/favicon copied | [ADR-000 §3, §7, TAC-01/03/07](../ADR/000-main-architecture.md); [app/README checklist](../../app/README.md) | T-01 | Sonnet 5.5: tooling judgement; serialised (lockfile) | everything under `app/` except `src/domain/**`, `src/server/**`, `src/components/**` | `npm run lint`, `typecheck`, `test` (one smoke test) green; `npm run dev` serves `/` (HTTP 200) and fails fast without `OPENROUTER_API_KEY`; commit `Chore: scaffold Next.js app` | done (64de144) |
| T-05 Shared contracts | Zod schemas and types for `CaseInput`, `OrderSnapshot`, `CardEntry`, `RuleResult`, `ImageAnalysis` (with `matchesOrderedProduct`), `JevJudgments`, `RoutingResult`, `ProposalDraft`, `CaseProposal`, API bodies, `EvalCase`; `src/ui/strings.pl.ts` with all PRD strings; `config/known-issues.json`, `config/jev-thresholds.json` (0.80) | [ADR-001 §4](../ADR/001-decision-pipeline.md); [ADR-002 §4](../ADR/002-backend-api-and-persistence.md); [ADR-003 §3.4](../ADR/003-frontend.md); [PRD §6, §11.3](../PRD.md) | T-00, T-04 | Orchestrator (Opus): contracts are the shared hotspot | `app/src/domain/schemas/**`, `app/src/domain/types.ts`, `app/src/ui/strings.pl.ts`, `app/config/*.json` | Schema tests parse captures from T-02 (when present) and PRD examples; `typecheck` green; commit `Domain: shared contracts and config` | done (57e1261) |
| T-06 DB setup + repositories | `npm run db:setup` builds `app/data/lab.db` (loader unchanged, CWD `app/data`) + migration 001 + `all_complaints` view + indexes; guard against wiping cases; repositories with prepared statements | [ADR-002 §3.1–3.3, D-201/202, TAC-002-01](../ADR/002-backend-api-and-persistence.md); [ADR-000 D-02, TAC-06](../ADR/000-main-architecture.md); PRD AC-50 | T-05 | Sonnet 5.5 | `app/scripts/db-*.ts`, `app/src/server/db/**`, `app/test/integration/db/**` | Failing tests first (row counts 60/800/…; guard refusal; repo queries for a known order); orchestrator re-runs `db:setup` twice; commit `Backend: database setup and repositories` | done (8ce84cb) |
| T-07 Dates, rules, known issues, kb, policies | Pure `domain/dates`, `domain/known-issues`, `domain/rules`; `server/kb`, `server/policies` loaders with startup checks | [ADR-001 §3.2–3.5, TAC-001-02/03](../ADR/001-decision-pipeline.md); PRD AC-17–AC-22, AC-24 | T-05 | Sonnet 5.5 | `app/src/domain/{dates,known-issues,rules}/**`, `app/src/server/{kb,policies}/**`, matching `test/unit/**` | Red tests for day 14/15, month 24/25, leap day, batch windows, Creator card; coverage ≥ 95 % on these modules; commit `Domain: rules engine and loaders` | done (3960de4) |
| T-08 Routing, injection, guard, renderer | Pure `domain/routing` (amended §3.8), `domain/injection`, `guardProposal`, `renderFirstMessage` | [ADR-001 §3.8, §3.10, D-103/104, TAC-001-01/04/05](../ADR/001-decision-pipeline.md); PRD AC-23, AC-27, AC-30–AC-32, AC-39 | T-05 (parallel with T-06, T-07) | Sonnet 5.5 | `app/src/domain/{routing,injection,proposal}/**`, matching `test/unit/**` | One red test per routing row and trigger (incl. C4–C9 cases); property test for determinism; commit `Domain: routing, guard and first message` | done (6632eaa) |

### P2 — Backend AI and pipeline

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T-09 Images | Upload validation by content, original storage, sharp copy ≤ 1568 px JPEG q80 without EXIF | [ADR-002 §3.4, TAC-002-05](../ADR/002-backend-api-and-persistence.md); [ADR-000 D-06](../ADR/000-main-architecture.md); PRD AC-04, AC-05, AC-13 | T-04 (test inputs are images generated by sharp inside the tests, not sample data) | Haiku 5.5: small, well-specified; escalate if sharp issues | `app/src/server/images/**`, `test/integration/images/**` | Red tests: 10 485 760 vs +1 bytes, GIF, PNG named `.jpg`, EXIF orientation 6; commit `Backend: image validation and compression` | done (156f763) |
| T-10 Model clients + prompts | `server/ai/models`, `vision`, `jev`, `proposal`; prompt templates for both scenarios (+ wrong-item variant); timeouts/retries; cost/latency recording | [ADR-001 §3.6, §3.7, §3.9, TAC-001-06](../ADR/001-decision-pipeline.md); [ADR-000 D-04, D-07, TAC-04/05](../ADR/000-main-architecture.md); PRD AC-14–AC-16, AC-25–AC-28, AC-33 | T-02, T-05 | Sonnet 5.5 (prompt quality matters) | `app/src/server/ai/{models,vision,jev,proposal}/**`, `app/prompts/**`, `test/unit/ai/**` | Fakes built only from T-02 captures; prompt-builder tests (no customer name, `<customer_text>`, computed facts, no date-arithmetic request); Jev normalisation tests; one real smoke call per client run by orchestrator; commit `Backend: model clients and prompts` | done (519d396) |
| T-11 Pipeline + case API | `runPipeline` with per-step persistence and resume; `POST /api/cases` (SSE), `POST …/retry`, `GET /api/meta`, `GET /api/orders/{id}`, `GET /api/cases`, `GET /api/cases/{id}`, `GET …/image`, `POST …/decision` | [ADR-002 §3.5, §5, TAC-002-02/03/04](../ADR/002-backend-api-and-persistence.md); [ADR-000 D-05, TAC-08](../ADR/000-main-architecture.md); PRD AC-08–AC-12, AC-40–AC-47 | T-06–T-10 | Sonnet 5.5 | `app/src/server/pipeline/**`, `app/src/app/api/{meta,orders,cases}/**` (except `cases/[id]/chat`), `test/integration/api/**` | Red integration tests with real SQLite temp copy + real sharp + capture-based fakes: happy path, analysis error + retry, Jev twice failed, double decision → one 409; orchestrator runs real pipeline once via `curl` against `npm run dev`; commit `Backend: decision pipeline and case API` | done (3f1207e); fakes from captures (8ed1a16) |
| T-12 Chat agent + tools | `POST /api/cases/{id}/chat` with stored history, 4 tools, revision rules in code, persistence on finish | [ADR-001 §3.11](../ADR/001-decision-pipeline.md); [ADR-002 D-203](../ADR/002-backend-api-and-persistence.md); PRD AC-35–AC-39 | T-11 | Sonnet 5.5 | `app/src/server/ai/chat/**`, `app/src/server/tools/**`, `app/src/app/api/cases/[id]/chat/**`, `test/integration/chat/**` | Red tests: revision rejected on hard-rule reject, closed case 409, tool outputs have no customer name; one real chat turn by orchestrator; commit `Backend: case chat agent and tools` | done; fakes from captures (8ed1a16) |

### P3 — Frontend

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T-13 Layout + form + progress | Header with logo/business date; `/` form with order lookup, mismatch warnings, photo input, progress view with retry | [ADR-003 §3.1–3.5, D-301/302](../ADR/003-frontend.md); [PRD §9.1, AC-01–AC-12](../PRD.md); [design guidelines](../design-guidelines.md) | T-05, T-11 API contracts (can start on T-05; integration after T-11) | Sonnet 5.5 | `app/src/app/(layout + page.tsx)`, `app/src/components/{layout,form,progress}/**`, `app/src/app/globals.css`, `test/unit/components/form/**` | Red unit tests (schema messages, reason list, mismatch, SSE parser); orchestrator manual check against running API; commit `Frontend: case form and progress view` | done; submit needs T-11 pipeline |
| T-14a Case view + list | `/cases/[id]` chat pane (useChat, last-message transport), decision panel, dialog, final box; `/cases` table with filters and empty state | [ADR-003 §3.2–3.3, D-303](../ADR/003-frontend.md); [PRD §9.2–9.3, AC-30, AC-34, AC-40–AC-47](../PRD.md) | T-05, T-11, T-12 (parallel with T-13; disjoint files) | Sonnet 5.5 | `app/src/app/cases/**`, `app/src/components/{case,chat,panel,list}/**`, `test/unit/components/case/**` | Red component tests (Confirm disabled when route ≠ auto, reason ≥ 10 chars); commit `Frontend: case view and case list` | done (a5bd475) |
| T-14 E2E (real stack) | Playwright specs: happy return, hard-rule reject, human route + override, chat follow-up, validation errors, reload persistence; real models, no mocks | [ADR-003 §8](../ADR/003-frontend.md); [ADR-000 §10](../ADR/000-main-architecture.md); AGENTS.md test table | T-13, T-14a, U-1, U-3 | Sonnet 5.5 | `app/test/e2e/**`, `app/playwright.config.ts` | `npm run test:e2e` passes twice in a row; zero console errors; orchestrator reviews traces; commit `Test: end-to-end flows on the real stack` | done: 5/5 E2E on real models, run twice |

### P4 — Evaluation

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T-15a Candidate orders | List of real order IDs per edge (day 14/15, month 24/25, X15 in/out of window, SonicWave, Creator, multi-item, cancelled, pending) relative to business date or a per-case `businessDate` | [ADR-004 §3.2](../ADR/004-evaluation.md) | T-06 (`lab.db` exists) | OpenCode `gpt-6-luna` (`--agent plan`, `node` queries on `lab.db`): bulk data reading | `.agent-logs/` only | Orchestrator verifies 5 random IDs with its own query | done (queried by orchestrator; .agent-logs/T-15a-candidate-orders.txt) |
| T-15 Evaluation set | `app/eval/cases.jsonl` ≥ 30 cases covering every tag; labels from policies, not historical decisions; ≥ 3 photo cases; coverage unit test | [ADR-004 §3.1–3.2](../ADR/004-evaluation.md); [PRD AC-52, AC-53](../PRD.md); [policies](../policies/) | T-00, T-05, T-15a, U-3 | Sonnet 5.5 writes; **Opus orchestrator reviews every label** (labels are the ground truth) | `app/eval/cases.jsonl`, `app/eval/images/**`, `app/test/unit/eval/coverage.test.ts` | Coverage test green; label review log in the brief; commit `Eval: labelled evaluation set` | done (ed8d03d) |
| T-16 Eval runner + tuner | `npm run eval` and `npm run eval:tune` per spec, exit-code gates | [ADR-004 §3.3–3.4, §5](../ADR/004-evaluation.md) | T-11 (parallel with T-15) | Sonnet 5.5 | `app/scripts/eval*.ts`, `app/src/server/eval/**`, `test/unit/eval/{report,tune}.test.ts` | Red tests on synthetic results/judgments; commit `Eval: runner and threshold tuning` | done; wired to pipeline (a01b4bb) |
| T-17 Run eval, tune, fix | Real-model report committed; thresholds tuned and written with source report; hard-rule 100 %, injection pairs identical; prompt fixes if needed | [PRD AC-54–AC-56](../PRD.md); [ADR-000 TAC-09](../ADR/000-main-architecture.md); [ADR-004 TAC-004-02/03](../ADR/004-evaluation.md) | T-14, T-15, T-16 | Orchestrator (Opus): judgement on failures; prompt edits may go back to T-10 owner | `app/eval/reports/**`, `app/config/jev-thresholds.json`, `app/prompts/**` (if fixes) | `npm run eval` exit 0; re-run after tuning; commit `Eval: report and tuned thresholds` | done (dfdd92f): report 2028 exit 0, thresholds tuned on 2017 |

### P5 — MVP acceptance

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T-18 Manual QA (MVP) | Screenshots of form, progress, case view (open/closed), list; real flows exercised by hand: return accept, warranty reject, human override, more-info + chat revision, error + retry; compared with `assets/homepage.png` and tokens | [AGENTS.md › Manual QA](../../AGENTS.md); [PRD §4.1–4.8](../PRD.md); [design guidelines](../design-guidelines.md) | T-17 | Orchestrator (Opus) with Playwright MCP / `npx playwright` screenshot script | `docs/qa/mvp/*.png` (+ fixes routed back to owners) | QA report with steps, screenshots, startup log separate from build/test results | done (94e1c27): docs/qa/mvp |
| T-19 Independent review | Review findings fixed or justified | [AGENTS.md › Code Review Rules](../../AGENTS.md) | T-18 | Fresh Opus subagent (no access to orchestrator conclusions) or `/code-review high` | none (findings only); fixes by original owners | Each finding: fixed with test, or rejected with reason | done: re-review after real-model runs, no important findings; 'ignore your' narrowed (nit) |
| T-20 MVP PR | PR `feat/service-copilot-mvp` → `main` with QA evidence, eval report, checks run | §4.5; user CLAUDE.md outward-action rule | T-19, **Gate G-MVP** | Orchestrator | — | Push and PR only after user's go; user merges | done: PR polnikstudio-hash/jsystems-claude-code-2026-12#2 merged (ff0dbbd) |

### P6 — Phase 2 (starts only after G-MVP and ADR-005 accepted)

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T-21 SQL guard + executor + audit | Pure SQL guard; read-only worker with 5 s timeout and 201-row wrap; migration 002 (audit, analytics sessions/messages) | [ADR-005 §3.2–3.4, D-501, TAC-005-01/02/03](../ADR/005-analytics-phase2.md); PRD AC-59–AC-62, AC-64 | G-MVP | Sonnet 5.5 | `app/src/domain/sql-guard/**`, `app/src/server/db/analytics-executor/**`, `app/src/server/db/migrations/002_*`, tests | Red tests: multi-statement, comment-hidden DELETE, recursive CTE timeout, 200/201 rows; DB checksum unchanged; commit `Backend: analytics SQL guardrails` | done: 5e526a1 |
| T-22 Analytics agent + page | `/api/analytics/chat`, sessions endpoint, `/analytics` page with table + "Pokaż SQL" from tool results; retry limit in code | [ADR-005 §3.1, §5, D-502](../ADR/005-analytics-phase2.md); [PRD §4.9, §9.4, AC-57, AC-58, AC-63](../PRD.md) | T-21 | Sonnet 5.5 | `app/src/server/ai/analytics/**`, `app/src/app/api/analytics/**`, `app/src/app/analytics/**`, `app/src/components/analytics/**`, tests | Real capture of one analytics turn first (AGENTS mock rule); integration with fake from capture; commit `Feature: analytics chat` | done: 53d8ad7 |
| T-23 Override statistics | `/api/stats/overrides` + `/stats` page | [ADR-005 §3.5](../ADR/005-analytics-phase2.md); [PRD §4.10, §9.5, AC-65, AC-66](../PRD.md) | T-21 migration (parallel with T-22; disjoint files) | Haiku 5.5: SQL + table page, clear spec; escalate if counts disagree | `app/src/app/api/stats/**`, `app/src/app/stats/**`, `app/src/components/stats/**`, tests | Red integration test with seeded closed cases; commit `Feature: override statistics` | done: ce967a8 |
| T-24 Phase 2 acceptance | Analytics eval (10 Polish questions incl. 2 ambiguous) on real model; E2E for analytics + stats; manual QA; independent review; PR `feat/service-copilot-phase2` | [ADR-005 §8](../ADR/005-analytics-phase2.md); AGENTS.md QA/review | T-22, T-23, **Gate G-P2** | Orchestrator + fresh Opus reviewer | `app/eval/analytics-*.jsonl`, `app/test/e2e/analytics*`, `docs/qa/phase2/*.png` | Same evidence standard as T-18–T-20 | done: checks passed, PR awaits Gate G-P2 |
| T-25 Close-out | Definition of Done verified; plan and `docs/.agent-briefs/service-copilot-*` deleted in one commit | §4.3, §8 | T-24 merged | Orchestrator | this plan, briefs | `git ls-files docs/.agent-briefs docs/plans` shows none of this plan's files; commit `Docs: remove completed service-copilot plan` | todo |

---

## 6. Parallelism, critical path, hotspots

**Parallel groups (disjoint files, told to each other in briefs):**
- After T-05: **T-06 ‖ T-07 ‖ T-08** (+ T-09 after T-04).
- After T-11/T-12: **T-13 ‖ T-14a**.
- **T-15 ‖ T-16** (after T-15a).
- Phase 2: **T-22 ‖ T-23** after T-21.

Everything else is serial.

```mermaid
flowchart LR
    T00[T-00 docs] --> T01[T-01 hygiene] --> T04[T-04 scaffold] --> T02[T-02 live spike]
    T01 --> T03[T-03 research]
    T00 --> T05
    T04 --> T05[T-05 contracts]
    T02 --> T10
    T05 --> T06[T-06 DB] & T07[T-07 rules] & T08[T-08 routing]
    T04 --> T09[T-09 images]
    T05 --> T10[T-10 model clients]
    T06 & T07 & T08 & T09 & T10 --> T11[T-11 pipeline + API] --> T12[T-12 chat]
    T11 --> T13[T-13 form UI]
    T12 --> T14a[T-14a case view]
    T13 & T14a --> T14[T-14 E2E]
    T06 --> T15a[T-15a orders] --> T15[T-15 eval set]
    T11 --> T16[T-16 eval runner]
    T14 & T15 & T16 --> T17[T-17 eval + tune] --> T18[T-18 manual QA] --> T19[T-19 review] --> T20[T-20 MVP PR]
    T20 --> T21[T-21 SQL guard] --> T22[T-22 analytics] & T23[T-23 stats] --> T24[T-24 P2 acceptance] --> T25[T-25 close-out]
```

**Critical path:** T-00 → T-01 → T-04 → T-02 (Jev access) → T-05 → T-08 → T-10 → T-11 → T-12 → T-14a → T-14 → T-17 → T-18 → T-19 → T-20.

**Shared-file hotspots (single owner; others request changes through the orchestrator):**

| File / area | Owner |
|---|---|
| `app/package.json`, `package-lock.json` | T-04; later dependency additions only by the orchestrator, serially |
| `app/src/domain/schemas/**`, `app/src/domain/types.ts` | T-05 (orchestrator) |
| `app/src/ui/strings.pl.ts` | T-05; additions by orchestrator |
| `app/config/*.json` | T-05; thresholds rewritten only in T-17 |
| `app/src/server/db/migrations/**` | T-06 (001), T-21 (002), never in parallel |
| `app/src/server/db/index.*` (connection) | T-06 |
| `app/next.config.*`, `app/.env.example`, ESLint config | T-04 |
| `app/prompts/**` | T-10; fixes in T-17 |
| `docs/**` | Orchestrator only |

---

## 7. Failure handling, rollback, fallback

- **Worker failure:** the orchestrator discards that worker's uncommitted changes with `git restore`/`git clean` limited to the task's editable files, refines the brief, and retries once; a second failure escalates (§4.1).
- **Broken commit:** `git revert <sha>` on the phase branch (no history rewrite); the task status returns to `todo` with the reason.
- **Real-model outage or rate limits:** pause E2E/eval tasks (`blocked (OpenRouter)`), continue with unit/integration tasks; never replace E2E with mocks.
- **Jev Decisions API unavailable (T-02):** stop; the orchestrator writes `docs/ADR/006-jev-fallback.md` (status Proposed) with options (a) `typesafe/jev-router` with structured output, (b) `AGENT_MODEL` with structured output and self-reported probabilities, both behind the existing `JevClient`; the user decides before T-10.
- **Context7 still unavailable:** official doc links from the ADR tables and `--help`; note token cost.
- **Smaller fallback if time or model access runs out (MVP-lite):** T-00–T-11 + T-13 + T-14a without the chat revision tool (chat answers questions only), eval with fixed image analyses only (no photo cases), E2E limited to happy return + override; Phase 2 dropped. Requires the user's explicit acceptance at a gate.

---

## 8. Definition of Done (whole plan)

1. Every task row is `done` with a commit SHA in the Status column (or explicitly dropped by the user via the fallback).
2. All Phase 1 acceptance criteria [PRD AC-01–AC-56](../PRD.md) and, for Phase 2, AC-57–AC-66 have evidence: automated tests, eval report or manual QA screenshot/step (mapped in the QA reports).
3. `npm run lint`, `npm run typecheck`, `npm test` (with coverage ≥ 95 % on `src/domain`), `npm run test:e2e` pass with no new warnings; results recorded separately from startup.
4. `npm run db:setup` + `npm run dev` start the app on a clean clone (with `app/.env`); startup is recorded separately from build/test.
5. The committed eval report shows 100 % on hard-rule cases and identical injection pairs; `config/jev-thresholds.json` names that report.
6. Manual QA reports for MVP and Phase 2 with screenshots compared with the brand reference; independent reviews closed.
7. Both PRs are merged into `main` by the user.
8. The ADRs reflect what was built (amendments committed); this plan and its briefs are deleted (T-25).

---

## 9. Review gates

| Gate | When | User decides |
|---|---|---|
| **G-0 Plan review** | Now | Approve this plan and the open resolutions (§10 item 1); provide U-1 (and U-2/U-3 when possible). Execution starts only after this. |
| **G-MVP** | After T-19 | Accept MVP evidence; allow push + PR (T-20); accept ADR-005 for Phase 2. |
| **G-P2** | After T-24 checks | Allow push + PR for Phase 2. |
| **G-Fallback** | Any time §7 triggers | Accept a proposed ADR or the MVP-lite scope. |

---

## 10. Unresolved decisions

1. Approval of the open resolutions C5 (wrong item checked against the ordered product), C7 (PRD §4.5 wording) and C9 (clear signs of use → human); confirmation that the other session's ADR-001 edit (C4, C6, C8) is the accepted version.
2. Jev access with the user's key (T-02) and, if it fails, the fallback ADR choice.
3. Whether Context7 gets an API key (U-2).
4. Photos (U-3) — needed before T-02 can capture vision responses for both scenarios and before T-14/T-15.

**First bounded task after approval:** T-00 — once the other session has committed ADR-001, re-check C4–C9 against it and apply the open items (C5, C7, C9) to ADR-001, ADR-004 and PRD §4.5 (docs only, orchestrator, one commit on `main`).

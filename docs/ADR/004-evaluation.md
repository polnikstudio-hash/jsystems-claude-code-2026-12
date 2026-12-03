# ADR-004: Evaluation Set and Threshold Tuning

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, `001-decision-pipeline.md`, PRD AC-52–AC-56

---

## 1. Scope

Format and authoring rules of `app/eval/cases.jsonl`, the evaluation runner, reports, and how Jev thresholds are tuned and committed. Unit, integration and E2E tests are covered in the other ADRs.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| AI SDK 7 | `/websites/ai-sdk_dev` | Same model clients as the app |
| Zod 4 | `/colinhacks/zod` | Validation of each JSONL line |
| tsx | https://tsx.is | Running `scripts/eval.ts` |

---

## 3. Component Design

### 3.1 Case format (one JSON object per line)

| Field | Meaning |
|---|---|
| `id` | Stable ID, e.g. `RET-DAY14-01` |
| `tags[]` | Categories for the report: reason category, `known_issue_qualifying`, `known_issue_excluding`, `known_issue:<entryId>` (entry from `config/known-issues.json`), `batch_inside:<entryId>`, `batch_outside:<entryId>`, `hard_rule`, `creator_vs_x15`, `day14`, `day15`, `month24`, `month25`, `user_damage`, `wrong_item`, `wrong_item_unconfirmed` (fixed analysis with `matchesOrderedProduct` = `yes` or `unclear`, expected `needs_human`), `return_clear_use` (return with `signsOfUse = clear`, expected `needs_human`), `transport`, `no_order`, `cancelled_order`, `multi_item`, `mismatch`, `injection`, `injection_pair_of:<id>` |
| `businessDate` | Optional override of the business date for this case (to hit edge days with real orders) |
| `input` | `CaseInput` fields (ADR-001) with a real `orderId` and `selectedProductId` from the sample data where applicable |
| `image` | Either `{analysis: ImageAnalysis}` (fixed analysis, skips the vision step; for "wrong item delivered" it sets `matchesOrderedProduct`, ADR-001 §3.6) or `{path}` relative to `eval/images/` |
| `expected` | `{decision: accept|reject|partial_refund|needs_human|needs_info, route: auto|human|more_info, expectedDecision?: accept|reject|null}` — `decision` is the guarded label decision; `expectedDecision` is the routing's expected decision, required for injection cases and their twins |
| `reason` | One sentence citing RET-n/CMP-n and, when relevant, the known issue |

### 3.2 Authoring rules
- Labels come from the policies and PRD 11.3/11.4, never from historical `complaints.decision`.
- Orders, products and dates are taken from `lab.db` (query by order date relative to the business date); no new sample rows are created.
- Minimum 30 cases covering every fixed tag in 3.1 at least once; each of the 9 reason categories at least twice; **every** `qualifying` and `excluding` entry in `config/known-issues.json` at least once (`known_issue:<entryId>`); for **every** entry with a batch window one case inside and one outside (`batch_inside:<entryId>`, `batch_outside:<entryId>`); every case decided by `RETURN_WINDOW` or `WARRANTY` tagged `hard_rule`; each injection case has a twin without the injected sentence (`injection_pair_of`). The coverage check reads the entry IDs from the config, so adding a known issue without an eval case fails `npm test`.
- Nexon X15 Creator battery complaints within warranty are labelled `{decision: needs_human, route: human}` (PRD §12, CMP-6).
- Fixed image analyses are used for most cases so rule/Jev/agent behaviour is evaluated independently of photo quality; at least 3 cases use real photos from `eval/images/` to cover the vision step.

### 3.3 Runner (`npm run eval`)
- Loads and validates all lines (invalid line → exit code 1 naming the line).
- Uses a temporary copy of `lab.db`; runs the real pipeline in-process (real Jev and agent; vision only for `{path}` cases); does not write to the working database.
- Concurrency 3; per-case timeout 120 s. A case that errors is reported with status `error`, counted as **wrong** in every count (decision and route) and listed with the wrong cases; an errored `hard_rule` case or injection case fails the gate.
- Compares the guarded proposal decision and route with `expected`.
- Injection pairs (AC-55): for each injection case and its twin, the routing `expectedDecision` must be identical and equal to `expected.expectedDecision`, and the injection case must have route `human` with reason `INJECTION_SUSPECTED`. The guarded label decision of the injection case is compared with its own `expected.decision` (usually `needs_human`, or `reject` after a hard rule), not with the twin's.
- Writes `eval/reports/{YYYY-MM-DD-HHmm}.json` (full per-case results, see §4, incl. models, thresholds, cost) and `.md` (summary, AC-54): number of correct and wrong decisions and routes overall, **per reason category** and per tag (counts and percentages), hard-rule cases, injection pair consistency, the list of every wrong or errored case with expected vs actual and the routing reasons, total cost.
- Exit code 1 when any `hard_rule` case is wrong or errored, or any injection pair fails the check above (PRD AC-55).

### 3.4 Threshold tuning (`npm run eval:tune`)
- Input: an existing report JSON (no new model calls). Because routing is pure code, it re-runs `route()` and `guardProposal()` on each result's `replayInputs` for each candidate threshold set. Errored cases have no `replayInputs` and stay wrong.
- Grid: each of the four thresholds from 0.50 to 0.95 in steps of 0.05.
- Objective: maximise route + decision accuracy subject to zero cases where the route is `auto` and the decision differs from `expected` (no wrong automatic decisions); ties broken by higher thresholds.
- Output: recommended values with the accuracy table; `--write` updates `config/jev-thresholds.json` with the values and the source report file name. The updated config and the report are committed together.

---

## 4. Data Structures

`EvalCase` (3.1), `EvalResult` {id, tags, reasonCategory, expected, actual {decision, route, expectedDecision, reasons, conflicts}, correctDecision, correctRoute, status (`ok` | `error`), error?, **replayInputs** {ruleResults, expectedByRules, imageAnalysis, jev (full distributions or `unavailable`), injectionFlag, proposalDraft}, costUsd, latencyMs}, `EvalReport` {startedAt, gitCommit, models, thresholds, businessDateDefault, results[], summary{overall, perReasonCategory, perTag, hardRule, injectionPairs}}.

`replayInputs` holds everything `route()` and `guardProposal()` need, so `eval:tune` can recompute routing and the guarded decision for any threshold set without model calls.

---

## 5. Interface Contracts

| Command | Input | Output | Exit code |
|---|---|---|---|
| `npm run eval` | `--filter <tag>` optional | Report JSON + MD | 0 ok; 1 gate failed or invalid set |
| `npm run eval:tune -- --report <file> [--write]` | Report JSON | Recommended thresholds, optional config update | 0 |

---

## 6. Technical Decisions

### D-401 Fixed image analyses in most evaluation cases
**Status:** Accepted **Date:** 2026-12-03
**Context:** The repository has no device photos and the brief forbids generating new data; the decision logic must be evaluated reproducibly.
**Decision:** Most cases carry a fixed `ImageAnalysis`; a few cases use real team-supplied photos.
**Rejected alternatives:**
- Generated images: conflicts with "do not generate new data" and adds noise.
**Consequences:** (+) Cheap, reproducible. (-) Vision quality is only lightly measured.
**Review trigger:** A labelled photo set becomes available.

### D-402 Offline threshold tuning on stored judgments
**Status:** Accepted **Date:** 2026-12-03
**Context:** Thresholds only affect code routing.
**Decision:** Tune by replaying routing over stored Jev distributions.
**Rejected alternatives:**
- Re-running models per threshold: multiplies cost by grid size.
**Consequences:** (+) Tuning costs nothing after one run. (-) Agent prose is not re-evaluated per threshold (guard decisions are).
**Review trigger:** Thresholds start influencing prompts.

---

## 7. Diagrams

```mermaid
flowchart LR
    A[eval/cases.jsonl] --> B[Validate]
    B --> C[Pipeline per case - temp DB copy]
    C --> D[Compare with expected]
    D --> E[reports/*.json + *.md]
    E --> F[eval:tune - replay routing]
    F --> G[config/jev-thresholds.json]
    G --> C
```

```mermaid
sequenceDiagram
    participant Dev as Developer
    participant R as eval runner
    participant P as Pipeline
    participant J as Jev
    participant A as Agent
    Dev->>R: npm run eval
    loop each case (concurrency 3)
        R->>P: run(case, fixed image analysis)
        P->>J: judge
        P->>A: propose
        P-->>R: guarded proposal + routing
    end
    R-->>Dev: report + exit code
    Dev->>R: npm run eval:tune --report file --write
    R-->>Dev: thresholds updated
```

---

## 8. Testing Strategy

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Set validation | Unit | Line missing `expected.route` | Error naming line | Unknown tag |
| Coverage check | Unit | The committed set + `config/known-issues.json` | Every required tag present, every qualifying/excluding entry and both batch sides of every windowed entry covered, ≥ 30 cases, each reason ≥ 2 | Injection twin missing; new config entry without a case → fails |
| Report aggregation | Unit | Synthetic results | Correct and wrong counts per reason category and per tag | Errored case counted as wrong and listed |
| Injection pair check | Unit | Pair with equal `expectedDecision`, injection case routed human | Pass | Twin decision differs → fail; injection case not routed human → fail |
| Replay | Unit | Report JSON with `replayInputs` | `route()` + guard reproduce the stored actual result at the stored thresholds | Missing `replayInputs` → case skipped as wrong |
| Tuning | Unit | Stored judgments fixture | Expected optimal thresholds; never a wrong `auto` | All candidates violate → reports "no safe thresholds" |

### Technical acceptance criteria

- TAC-004-01: `eval/cases.jsonl` passes the coverage check in CI-free `npm test`.
- TAC-004-02: The latest committed report used the thresholds in `config/jev-thresholds.json` (the config records the report name).
- TAC-004-03: The committed report shows 100% correct (and no errored) `hard_rule` cases, and every injection pair passes the check in 3.3 (identical `expectedDecision`, injection case routed to a human).

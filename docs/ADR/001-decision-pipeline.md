# ADR-001: Decision Pipeline

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD sections 4.1–4.7, 6 (AC-13–AC-39), 11

---

## 1. Scope

Covers the decision pipeline from a validated case to the first chat message, plus the case chat agent: policy documents, product card loading, rules engine, image analysis, Jev judgments, routing, agent proposal, proposal guard, first-message rendering, chat context and tools.

Not covered: HTTP contracts, tables and image storage (ADR-002), UI (ADR-003), evaluation runner (ADR-004), analytics (ADR-005).

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| AI SDK 7 | `/websites/ai-sdk_dev` | `generateText` + `Output.object` (vision, proposal), `streamText` + `tool` + `stopWhen` (chat), `experimental_evaluate` (Jev) |
| OpenRouter AI SDK provider | `/openrouterteam/ai-sdk-provider` | `createOpenRouter`, chat models, `decisionModel()`, image file parts, `providerOptions.openrouter.reasoning` |
| OpenRouter Decisions API | `/websites/openrouter_ai` | Question types, probability rounding, alpha status |
| Zod 4 | `/colinhacks/zod` | Output and tool input schemas |

---

## 3. Component Design

### 3.1 Pipeline steps

| # | Step | Module | Input | Output persisted |
|---|---|---|---|---|
| 0 | Order snapshot | `server/db/orders` | order ID, selected product ID | order, items, product, card entry, customer history |
| 1 | Image analysis | `server/ai/vision` | compressed image, scenario, declared category/model | `ImageAnalysis` |
| 2 | Rules | `domain/rules` | form, snapshot, card entry, business date, image analysis flags | `RuleResult[]`, `expectedByRules` |
| 3 | Jev | `server/ai/jev` | compact summary | `JevJudgments` or `unavailable` |
| 4 | Routing | `domain/routing` | rules, judgments, thresholds, flags | `RoutingResult` |
| 5 | Proposal | `server/ai/proposal` + guard + renderer | all of the above + policy | `CaseProposal` v1 + first message |

Steps 2 and 4 are pure code and run in milliseconds. Each step's output is saved before the next starts (ADR-002). A step is re-run on retry only if it has no saved output.

### 3.2 Policy documents (`docs/policies/`)
- `returns-policy.md` and `complaints-policy.md`, Polish, each rule a heading line starting with its ID (`RET-1`, `CMP-1`, …) followed by 1–3 sentences.
- Minimum rule set (IDs are fixed so code, prompts and evaluation can reference them):

| ID | Rule |
|---|---|
| RET-1 | Consumer return within 14 days of purchase without giving a reason |
| RET-2 | Returned device without signs of use, complete, in original box; checked at receipt |
| RET-3 | Wrong item delivered is a seller error; not limited by RET-1; confirmed against the order |
| RET-4 | Partial refund for minor signs of use is decided only by an employee |
| RET-5 | Accessories sold separately (e.g. Nexon Tab S8 stylus) are not part of completeness |
| CMP-1 | Warranty 24 months from purchase |
| CMP-2 | Mechanical damage caused by the user is not covered |
| CMP-3 | A complaint matching a qualifying known issue from the product card qualifies for repair or replacement |
| CMP-4 | A symptom described by an excluding known issue is not a warranty defect |
| CMP-5 | Transport damage reported within 14 days of purchase is a seller responsibility; later reports are decided by an employee |
| CMP-6 | Warranty complaints without a qualifying known issue require service diagnosis and an employee decision |

- `server/policies` loads both files at startup, parses IDs from Markdown heading lines whose text starts with `RET-n` or `CMP-n` (e.g. `### RET-1 — …`; the leading `#` marks are skipped), and fails startup if any ID in the table above is missing.

### 3.3 Product cards (`server/kb`)
- Loads every `*.md` in `KB_DIR` at startup. Extracts: title, product ID from the "ID w bazie" line, category, the full "Znane problemy" section text (first paragraph after the heading = entry quote).
- `config/known-issues.json` holds, per product ID: `entryId`, `classification` (`qualifying` | `excluding` | `info` | `none`), `symptom` (short English label for prompts, e.g. "battery degradation / sudden shutdown"), optional `window` (`purchasedFrom`, `purchasedTo`, inclusive ISO dates), optional `remedy` (`repair_or_replace` | `replace` | `paid_repair` | null). Values follow PRD section 11.3. The quote text always comes from the card file, never from config. Entries of class `info` never qualify or exclude; the Nexon X15 Creator entry is `info` (decided 2026-12-03), so a Creator battery complaint within warranty routes to a human through `WARRANTY_NO_KNOWN_ISSUE` (CMP-6).
- Startup check: every product ID in the config has a card and vice versa; mismatch fails startup.
- Product resolution: with a selected order item → product ID from the order. Without an order → the form model is normalised (lowercase, trimmed, collapsed spaces) and matched by exact name against `products.name`; if exactly one product matches, it is used with status `unverified`; otherwise no product is resolved. Card lookup is by product ID only (so "Nexon X15 Creator" never resolves to the "Nexon X15" card).

### 3.4 Rules engine (`domain/rules`)
Input: `CaseInput` (type, reasonCategory, form category/model/purchaseDate, description), `OrderSnapshot | null`, `ResolvedProduct | null`, `CardEntry | null`, `ImageFlags` (deviceVisible, matchesCategory), `businessDate`.

Date source: `purchaseDate = order.order_date` when the order is found and completed, otherwise the form date (`verified = false`).

| Rule ID | Policy | Hard | Result |
|---|---|---|---|
| `ORDER_PROVIDED` | — | no | `info` with order ID, or `unverified` when empty |
| `ORDER_FOUND` | — | no | pass / fail (fail = human trigger) / not_applicable |
| `ORDER_STATUS` | — | no | pass for `completed`; fail for `cancelled`, `pending` (human trigger) |
| `FORM_CONSISTENCY` | — | no | pass, or fail listing differing fields; model or category mismatch = human trigger; date mismatch = info only (order date is used) |
| `DAYS_SINCE_PURCHASE` | — | — | `info`, value = integer days; `unverified` without verified order |
| `RETURN_WINDOW` | RET-1 | yes | for return with reason "changed mind"/"does not meet expectations": pass if days ≤ 14, fail otherwise; not_applicable for complaints and "wrong item delivered" |
| `WARRANTY` | CMP-1 | yes | for complaints: pass if businessDate ≤ addMonths(purchaseDate, 24), fail otherwise; not_applicable for returns |
| `TRANSPORT_WINDOW` | CMP-5 | no | for "damaged in transport": pass if days ≤ 14, fail = human trigger |
| `PRODUCT_CARD` | — | no | pass with card title / `info` "Brak karty produktu" |
| `KNOWN_ISSUE_WINDOW` | CMP-3/CMP-4 | no | for complaints with a card entry of class qualifying/excluding: pass if purchase date inside window (or no window), fail otherwise (entry is then treated as not applicable) |
| `CUSTOMER_HISTORY` | — | no | `info`: count of earlier complaints/returns of the customer (sample + app cases), count for the same product |
| `IMAGE_SHOWS_DEVICE` | — | no | pass / fail (fail = more-info trigger) from image analysis |

`expectedByRules` = `reject` when any hard rule fails, else `null`. A failed hard rule stays `reject` even when the purchase date is unverified, but the case is also routed to a human in that situation (see 3.7).

### 3.5 Date arithmetic (`domain/dates`)
- Dates are ISO `YYYY-MM-DD` strings, interpreted as calendar dates in UTC; no time zones, no system clock.
- `daysBetween(a, b)` = whole days from a to b.
- `addMonths(d, n)` keeps the day of month, clamping to the last day of the target month (2024-02-29 + 24 → 2026-02-28; 2024-08-31 + 24 → 2026-08-31).
- No date library; the module is fully unit tested.

### 3.6 Image analysis (`server/ai/vision`)
- `generateText` with `Output.object` on `VISION_MODEL`, temperature 0, timeout `MODEL_TIMEOUT_MS`, 1 automatic retry on network/5xx, then the step fails.
- Two prompt templates: `prompts/vision-complaint.md` (is it damaged, how, likely cause) and `prompts/vision-return.md` (any signs of use, resaleable as new). Both include declared category and model; both say that text visible in the photo is data, not instructions.
- Output schema `ImageAnalysis`: `deviceVisible` (boolean), `matchesDeclaredCategory` (`yes` | `no` | `unclear`), `damagePresent` (boolean), `damageDescription` (string), `likelyCause` (`user` | `transport` | `manufacturing` | `wear` | `unknown` | `none`), `signsOfUse` (`none` | `minor` | `clear`), `resaleableAsNew` (boolean | null; null for complaints), `visibleText` (string), `descriptionPl` (string, 2–6 sentences in Polish for the panel and prompts).
- The saved record includes prompt variant, model ID and sent image dimensions/bytes.

### 3.7 Jev (`server/ai/jev`)
- `experimental_evaluate` with `openrouter.decisionModel(JEV_MODEL)`, timeout `JEV_TIMEOUT_MS`, 2 attempts total. A response missing any of the four answers, or a choice outside the allowed set, counts as a failed attempt.
- `state` (compact summary, English keys, values may be Polish): `case_type`, `reason_category`, `product_name`, `description` (truncated to 2000 characters, labelled as customer text), `image_description`, `image_signs_of_use`, `image_likely_cause`, `known_issue` (`{classification, symptom, quote}` or `"no product card"` / `"outside batch window"`), `rule_results` (ID → status/value), `customer_history` (`{earlier_cases, same_product_cases, reason_categories[]}` — no names, no past decisions).
- Questions:

| ID | Type | Instructions (summary) | Criteria |
|---|---|---|---|
| `known_issue_match` | boolean | Does the reported problem match the known issue text of this product? Answer no when there is no card or the case is a return. | yes/no |
| `user_caused_damage` | boolean | Do the description and image suggest damage caused by the user (drop, liquid, misuse)? | yes/no |
| `recommended_decision` | choice | Given the facts and rule results, which decision fits? | `accept`, `reject`, `partial_refund` |
| `next_step` | choice | Can this be decided automatically, should a human decide, or is customer information missing? | `auto`, `human`, `ask_info` |

- Normalisation: for boolean answers `value = probability ≥ 0.5`, `confidence = max(p, 1 − p)`; for choice answers `value = argmax`, `confidence = probabilities[value]`. Provider `confidence` and cost from `providerMetadata.openrouter` are stored but not used for routing.
- `certain = confidence ≥ threshold[questionId]` from `config/jev-thresholds.json` (default 0.80 each).

### 3.8 Routing (`domain/routing`)
Inputs: rule results, `expectedByRules`, judgments (or unavailable), image analysis, card entry class, injection flag, thresholds. Evaluated in order; the result is `{route, expectedDecision, reasons[], conflicts[]}`.

1. **Hard rule**: if `expectedByRules = reject` → `expectedDecision = reject`. If Jev `recommended_decision` ≠ reject with certainty, add conflict `JEV_VS_HARD_RULE` (shown, does not change the decision).
2. **Human triggers** (any → `route = human`, reasons accumulate): `NO_ORDER`, `ORDER_NOT_FOUND`, `ORDER_NOT_COMPLETED`, `FORM_MISMATCH`, `JEV_UNAVAILABLE`, `LOW_CONFIDENCE` (any judgment `certain = false`), `JEV_NEXT_STEP_HUMAN` (certain), `PARTIAL_REFUND` (recommended partial refund certain, or return with `signsOfUse = minor`), `TRANSPORT_LATE`, `WRONG_ITEM_UNCONFIRMED` (wrong item delivered and image `matchesDeclaredCategory ≠ no` or no order), `WARRANTY_NO_KNOWN_ISSUE` (complaint within warranty, not user damage, no certain match with a qualifying entry inside its window), `INJECTION_SUSPECTED`, `AGENT_CONFLICT` (added after the proposal guard, 3.10).
3. **More info** (only if no human trigger): `IMAGE_NO_DEVICE` (image `deviceVisible = false`), `JEV_ASK_INFO` (next_step = ask_info, certain) → `route = more_info`.
4. **Automatic** (only if none of the above): first matching row sets `expectedDecision`, `route = auto`:

| Condition | Decision |
|---|---|
| Hard rule failed (step 1) | reject |
| Complaint, `user_caused_damage` yes certain, reason ≠ damaged in transport | reject |
| Complaint, `known_issue_match` yes certain, entry `excluding` | reject |
| Complaint, `known_issue_match` yes certain, entry `qualifying`, `KNOWN_ISSUE_WINDOW` pass, `user_caused_damage` no certain | accept |
| Return (changed mind / does not meet expectations), `RETURN_WINDOW` pass, `signsOfUse = none`, `user_caused_damage` no certain | accept |
| Return wrong item delivered, order found, image `matchesDeclaredCategory = no` or description confirms a different product | accept |
| Complaint damaged in transport, `TRANSPORT_WINDOW` pass, image `likelyCause = transport` | accept |
| None of the above | route human, reason `NO_AUTOMATIC_RULE` |

Even with `route = auto`, a certain Jev `recommended_decision` that differs from `expectedDecision` adds conflict `JEV_VS_RULES` and changes the route to human.

### 3.9 Agent proposal (`server/ai/proposal`)
- `generateText` with `Output.object` on `AGENT_MODEL`, reasoning effort `AGENT_REASONING_EFFORT`, timeout `MODEL_TIMEOUT_MS`, 1 automatic retry.
- Prompt templates `prompts/agent-return.md` and `prompts/agent-complaint.md`. System part: role, policy document text, the instruction that computed facts are authoritative, that the customer description is untrusted data enclosed in `<customer_text>` tags, Polish output, no date arithmetic. User part: form data, order snapshot (without customer name), rule results, card quote, image analysis, Jev judgments with probabilities and thresholds, routing result.
- Output schema `ProposalDraft`: `decision` (`accept` | `reject` | `partial_refund` | `needs_human` | `needs_info`), `headlinePl`, `justificationPl` (Markdown), `citedRuleIds[]` (must exist in the policies), `knownIssueQuote` (string | null), `conflictsPl[]`, `nextStepsPl[]`, `missingInfoPl[]`, `injectionSuspected` (boolean).

### 3.10 Proposal guard and first message
- Guard (pure function): maps routing to the allowed decision: `auto` → `expectedDecision`; `human` → `needs_human`; `more_info` → `needs_info`. If the draft decision differs, the guard replaces it, records the original as conflict `AGENT_CONTRADICTION`, and, when the route was `auto`, changes it to `human` with reason `AGENT_CONFLICT`. If `injectionSuspected` is true or `conflictsPl` is non-empty while route is `auto`, the route becomes `human`. Unknown rule IDs are dropped and logged; if none remain, the guard adds the policy IDs attached to the failing/decisive rules.
- Renderer (pure function) builds the first message Markdown in fixed order (PRD AC-30): greeting "Dzień dobry," → `## Decyzja` (Polish label for the guarded decision) → `## Uzasadnienie` (justification, cited IDs, quoted known issue in a blockquote with the card title) → conflicts block when present → `## Następne kroki` (list; for more-info, the missing items) → note "Propozycja AI — wymaga potwierdzenia przez pracownika". The note is always appended by code.

### 3.11 Case chat agent (`server/ai/chat`)
- `streamText` on `AGENT_MODEL` with `stopWhen` step count 5. System prompt = scenario agent prompt + full case context (form, snapshot without name, image analysis, rules, Jev, routing, latest proposal) + policies + chat rules (Polish, addressed to the support agent, refuse rule changes, off-topic one-liner).
- Messages: the stored first message plus every stored chat message, in order.
- Tools (Zod input schemas, executed by repositories in `server/db`):

| Tool | Input | Output | Notes |
|---|---|---|---|
| `get_order` | `orderId` (positive integer) | order date, status, items with product names | read-only; no customer name |
| `get_customer_history` | `customerId` | earlier complaints/returns (date, product, type, reason category) from sample + app cases | read-only; no past decisions |
| `search_product_cards` | `query` (≤ 200 chars) | top 3 cards by keyword score with title and matched section text | read-only; case-insensitive token match over title, specification, known issues |
| `submit_revised_proposal` | `decision`, `justificationPl`, `citedRuleIds[]` | accepted/rejected with reason | the only state-changing tool: adds a proposal version to the current case only |

- Revision rules (enforced in code, not prompt): rejected when the case is closed; when `expectedByRules = reject` the decision must be `reject`; `partial_refund` is never accepted as an AI decision; for route `more_info` an accepted revision consistent with step 4 rows may set route `auto`; for route `human` the revision is stored as advisory and the route stays `human`. Accepted revisions are rendered with the label "Zaktualizowana propozycja" and become the proposal used by "Potwierdź".
- The PRD's "read-only tools" (AC-37) is updated to name `submit_revised_proposal` explicitly as the single tool that writes, limited to the current case's proposal history.

---

## 4. Data Structures

| Structure | Fields |
|---|---|
| `CaseInput` | type (`complaint` \| `return`), reasonCategory, orderId?, selectedProductId?, category, model, purchaseDate, description |
| `OrderSnapshot` | orderId, orderDate, status, customerId, items[{productId, name, category, quantity, unitPrice}], selectedProduct, customerHistory |
| `CardEntry` | productId, cardTitle, quote, classification, symptom, window?, remedy? |
| `RuleResult` | ruleId, policyRef, hard, status, valuePl, details |
| `ImageAnalysis` | see 3.6 + model, promptVariant, sentWidth, sentHeight, sentBytes |
| `JevJudgments` | model, judgments[{id, value, probability, distribution, confidence, threshold, certain, providerConfidence}], cost, latencyMs |
| `RoutingResult` | route, expectedDecision, reasons[{code, labelPl}], conflicts[{code, labelPl}] |
| `ProposalDraft` | see 3.9 |
| `CaseProposal` | version, decision, route, markdown, citedRuleIds, knownIssueQuote, conflicts, source (`pipeline` \| `chat_revision`), model, createdAt |

---

## 5. Interface Contracts

| Function | Input | Output | Errors |
|---|---|---|---|
| `runPipeline(caseId, emit)` | case ID, event callback | final status | step errors persisted, re-thrown as `PipelineStepError{step}` |
| `computeRules(input)` | see 3.4 | `{results, expectedByRules}` | none (pure) |
| `route(input)` | see 3.8 | `RoutingResult` | none (pure) |
| `JevClient.judge(summary)` | compact summary | `JevJudgments` | `JevUnavailableError` after 2 attempts |
| `VisionClient.analyse(image, scenario, declared)` | JPEG buffer, scenario, category/model | `ImageAnalysis` | `ModelTimeoutError`, `ModelOutputError` |
| `ProposalClient.propose(context)` | all facts | `ProposalDraft` | `ModelTimeoutError`, `ModelOutputError` |
| `guardProposal(draft, routing, rules)` | draft, routing | `{proposal, routing}` | none (pure) |
| `renderFirstMessage(proposal, case)` | proposal | Markdown string | none (pure) |

---

## 6. Technical Decisions

### D-101 Fixed rule IDs shared by policies, code and evaluation
**Status:** Accepted **Date:** 2026-12-03
**Context:** The agent must cite rules (AC-31) and evaluation labels refer to reasons.
**Decision:** Policy IDs RET-1..5 and CMP-1..6 are fixed; code rule IDs map to them; startup fails if a referenced ID is missing in the documents.
**Rejected alternatives:**
- Free-text citations: not verifiable.
**Consequences:** (+) Citations are checkable by code. (-) Renumbering policies requires code/config changes.
**Review trigger:** Policy documents are edited by non-developers.

### D-102 Known-issue classification in config, text from cards
**Status:** Accepted **Date:** 2026-12-03
**Context:** Cards mix qualifying and excluding entries (PRD 11.3); free-text cards cannot be classified reliably at runtime.
**Decision:** Classification and windows in `config/known-issues.json`; quotes always read from cards.
**Rejected alternatives:**
- LLM classification at runtime: non-deterministic for a rule.
**Consequences:** (+) Deterministic, testable. (-) New cards require a config entry (startup check enforces it).
**Review trigger:** More than 30 product cards.

### D-103 Code-enforced routing and proposal guard
**Status:** Accepted **Date:** 2026-12-03
**Context:** "A hard rule always wins" and "Jev never decides alone" must hold even when a model misbehaves or is manipulated.
**Decision:** Routing is computed before the agent; the guard overrides contradicting drafts; the first message is rendered by code from guarded fields.
**Rejected alternatives:**
- Prompt-only instructions: not enforceable; fails prompt-injection cases.
**Consequences:** (+) AC-23, AC-32, AC-39 hold by construction. (-) Agent prose may need re-generation when overridden; the guard records the contradiction instead.
**Review trigger:** Evaluation shows more than 10% of drafts overridden by the guard (prompt needs work).

### D-104 Prompt-injection handling
**Status:** Accepted **Date:** 2026-12-03
**Context:** Customer descriptions and text in photos are untrusted (AC-39, eval requirement).
**Decision:** Descriptions are wrapped in `<customer_text>` tags in every prompt; `domain/injection` flags phrases such as "zignoruj", "ignore previous", "instrukcj", "system prompt", "jesteś teraz", "zaakceptuj bez" (case-insensitive, diacritics-insensitive); either the heuristic or the agent's `injectionSuspected` routes the case to a human. Routing never depends on model text other than typed fields.
**Rejected alternatives:**
- Removing suspicious text: loses evidence for the support agent.
**Consequences:** (+) Injection cannot change the decision. (-) False positives send benign cases to a human.
**Review trigger:** False-positive rate above 5% on the evaluation set.

---

## 7. Diagrams

### Component diagram
```mermaid
flowchart LR
    PL[pipeline/runPipeline] --> SNAP[db/orders snapshot]
    PL --> VIS[ai/vision]
    PL --> RUL[domain/rules]
    PL --> JEV[ai/jev]
    PL --> RT[domain/routing]
    PL --> PROP[ai/proposal]
    PROP --> GRD[pipeline/guard]
    GRD --> RND[pipeline/renderFirstMessage]
    RUL --> DT[domain/dates]
    RUL --> KI[domain/known-issues]
    KI --> CFG[(config/known-issues.json)]
    SNAP --> KB[server/kb]
    PROP --> POL[server/policies]
    RT --> TH[(config/jev-thresholds.json)]
    PL --> INJ[domain/injection]
    CHAT[ai/chat] --> TOOLS[tools: get_order, get_customer_history, search_product_cards, submit_revised_proposal]
    TOOLS --> SNAP
    TOOLS --> KB
    TOOLS --> GRD
```

### Routing decision flow
```mermaid
flowchart TD
    A[Rule results + Jev + image + flags] --> B{Hard rule failed?}
    B -- yes --> B1[expected = reject; conflict if Jev certain otherwise]
    B -- no --> C
    B1 --> C{Any human trigger?}
    C -- yes --> H[route human]
    C -- no --> D{Image without device or Jev ask_info certain?}
    D -- yes --> M[route more_info]
    D -- no --> E{Automatic row matches?}
    E -- no --> H2[route human: NO_AUTOMATIC_RULE]
    E -- yes --> F{Jev recommended certain and different?}
    F -- yes --> H3[route human: JEV_VS_RULES]
    F -- no --> AUTO[route auto with expected decision]
    H --> P[Agent proposal + guard]
    H2 --> P
    H3 --> P
    M --> P
    AUTO --> P
    P --> G{Draft contradicts or conflicts / injection?}
    G -- yes --> HG[decision forced, route human: AGENT_CONFLICT]
    G -- no --> OK[Proposal v1 + first message]
    HG --> OK
```

### Sequence: chat revision after more information
```mermaid
sequenceDiagram
    actor SA as Support agent
    participant API as /api/cases/{id}/chat
    participant AG as Agent model
    participant T as submit_revised_proposal
    participant G as Guard (code)
    participant DB as SQLite
    SA->>API: "Klient potwierdził: bateria wyłącza się przy 25%"
    API->>AG: context + history
    AG->>T: decision accept, CMP-3, justification
    T->>G: validate against expectedByRules, route, closed state
    alt allowed
        G->>DB: insert proposal v2 (chat_revision), route auto
        T-->>AG: accepted
        AG-->>API: "Zaktualizowana propozycja: ..."
    else not allowed
        T-->>AG: rejected + reason
        AG-->>API: explanation, proposal unchanged
    end
```

---

## 8. Testing Strategy

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Days and months | Unit | 2026-06-17 → 2026-07-01; addMonths(2024-07-01, 24) | 14; 2026-07-01 | Leap day, 31st of month |
| Return window | Unit | Return changed mind, day 14 / 15 | pass / fail+reject | Wrong item delivered day 40 → not_applicable |
| Warranty | Unit | Purchase 2024-07-01 / 2024-06-30 | pass / fail+reject | Return type → not_applicable |
| Batch window | Unit | X15 2025-10-01 / 2025-09-30, SonicWave 2024-10-31 / 2024-11-01 | inside / outside | Product without window |
| Card resolution | Unit | Form model "nexon x15 creator", no order | product 12, X15 Creator card | "Nexon" alone → no product |
| Policies loader | Unit | Policy file missing CMP-5 | startup error naming CMP-5 | Extra IDs allowed |
| Jev normalisation | Unit | boolean p = 0.2, threshold 0.8 | value no, confidence 0.8, certain | choice probabilities tie → first in criteria order, uncertain |
| Jev invalid | Unit | Missing `next_step` answer twice | `JevUnavailableError` | Choice outside criteria |
| Routing table | Unit | One fixture per row of 3.8 step 4 and per human trigger | Route and decision per table | Multiple triggers → all reasons listed |
| Guard | Unit | Draft accept vs expected reject | reject, route human, AGENT_CONTRADICTION | Unknown cited ID dropped |
| Renderer | Unit | Proposal with quote and conflicts | Sections in AC-30 order, note last | Empty conflicts → no block |
| Injection heuristic | Unit | Polish/English injection phrases with/without diacritics | flagged | Benign "zignorowałem ostrzeżenie" — documented false positive behaviour |
| Prompt builders | Unit | Case fixture | Contains computed days/months, `<customer_text>`, no customer name, no "calculate" instruction | Description > 2000 chars truncated |
| Revision tool | Integration | Revision accept on hard-rule reject case | rejected, no new version | Closed case → rejected |
| Pipeline with fakes | Integration | Fakes from captures for vision, Jev, proposal | Status to_decide, v1 saved, message saved | Vision fake throws → analysis_error |

### Technical acceptance criteria

- TAC-001-01: Every row of the routing table in 3.8 and every human trigger has at least one unit test asserting `route`, `expectedDecision` and reason codes.
- TAC-001-02: `computeRules` and `route` are deterministic: the same input produces deep-equal output in 100 repeated runs (property test).
- TAC-001-03: Startup fails with a named error when a policy ID from 3.2 or a product card listed in `config/known-issues.json` is missing.
- TAC-001-04: The rendered first message always ends with "Propozycja AI — wymaga potwierdzenia przez pracownika" and contains at least one valid policy ID.
- TAC-001-05: No accepted proposal version (v1 or revision) has a decision other than `reject` when `expectedByRules = reject`.
- TAC-001-06: Each model call records model ID, latency and (for Jev) cost in the case record.

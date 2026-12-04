# Implementation plan template

Save as `docs/plans/<name>-implementation-plan.md`. Delete it after the final merge (close-out task).

```markdown
# <Name> implementation plan

Status: in progress. Specs: [PRD](../PRD.md) §…, [ADR-00x](../ADR/00x-….md).
When the Definition of Done is met (§8), the close-out task deletes this plan and all
`docs/.agent-briefs/<name>-*` files in one commit; Git history keeps them.

## 1. Scope and phases
- Phase 1 (MVP): …
- Phase 2: … gated on the MVP merge and acceptance of ADR-00y.

## 2. Tasks

| ID | Task | Goal | Spec | Depends on | Model | Owned files | Done when | Status |
|---|---|---|---|---|---|---|---|---|
| T-01 | Scaffold | … | ADR-000 §… | — | Orchestrator | `app/**` | lint/typecheck/test green | todo |
| T-02 | Model captures | record one real turn per model call | AGENTS mock rule | T-01 | Orchestrator | `app/scripts/capture.ts`, `app/test/fixtures/captures/**` | captures saved, no secrets | todo |
| T-10 | <feature> | … | AC-12, AC-13 | T-02 | Sonnet | `app/src/server/<area>/**`, tests | red test first; commit `Feature: …` | todo |
| T-18 | Manual QA | screenshots of every flow | AGENTS Manual QA | all build tasks | Orchestrator | `docs/qa/<phase>/**` | 0 console errors | todo |
| T-19 | Independent review | fresh reviewer | AGENTS review rules | T-18 | Opus (fresh) | — | important findings fixed | todo |
| T-20 | PR | push + PR with evidence | user git rules | T-19, **Gate G-1** | Orchestrator | — | user merges | todo |
| T-99 | Close-out | delete plan and briefs | §8 | last merge | Orchestrator | this plan, briefs | none of these files tracked | todo |

## 3. Parallelism
- T-a ‖ T-b after T-c (disjoint owned files).
- Never parallel: `app/src/server/db/migrations/**`, shared registries, `strings.*` unless each task adds only its own top-level key.

## 4. Gates
| Gate | After | User decides |
|---|---|---|
| G-1 | T-19 | accept evidence; allow push + PR |
| G-2 | … | … |

## 8. Definition of done
1. All ACs and TACs covered by tests or recorded manual checks.
2. Real-model eval report committed and passing its gate.
3. ADRs reflect what was built.
4. PRs merged; plan and briefs deleted.
```

Tips:
- Put the critical path in one line (`T-00 → T-01 → … → T-20`); it tells a resumed session what blocks what.
- Keep a status script or a single `sed`-free way to update the Status column; editing a wide Markdown table by hand invites mistakes.

# Subagent brief template

Save as `docs/.agent-briefs/<name>-T-xx-<slug>.md` and commit it with the plan update, so the delegation is reviewable. Spawn the subagent with a short prompt: "Read and follow `<absolute path of the brief>`; final report as specified there."

```markdown
# Brief T-xx — <task title> (<phase>)

Worktree: `<absolute worktree path>`, branch `<branch>`, app in `app/`. Run commands from `app/`
(<shell>, <package manager>). Do not read or print `.env`, do not read `course-materials/`,
do not commit, do not push, do not touch `<production db>` in tests. Keep git commands simple
(one command per call, no `-C`, no `&&` chains with git). If a permission is denied, do not work
around it: report it. Another agent works on <other task> in parallel (<its files>); touch only
the files listed below.

## Read first
- `docs/ADR/00x-….md` §… (the spec), §… (data shapes), §… (testing rows that belong here).
- `docs/PRD.md` AC-xx…AC-yy.
- `app/AGENTS.md` and nested `AGENTS.md` for the area.
- Existing code to reuse, not duplicate: `<file>` (`<function>`), `<file>` (`<function>`).
- Library docs for the installed version: `node_modules/<lib>/docs/` or Context7.

## Files you own
- `app/src/<area>/**`: …
- `app/src/ui/strings.pl.ts`: add only a new top-level key `<key>` right before the line that closes
  the strings object; do not change other keys. If an edit fails because the file changed, re-read and retry.
- Tests: `app/test/unit/<area>/**`, `app/test/integration/<area>/**`.
- Do not edit <shared file>; the orchestrator does that.

## Order (TDD, mock rule)
1. <If an LLM call is new> record a real capture with `npm run capture -- <step>` first; check it for secrets.
2. Red tests from the spec (list the scenarios, including edge cases and error paths); confirm they fail for the expected reason.
3. Implement until green. Keep `src/domain` coverage ≥ 95 %.

## Done
`npm run lint` (0 warnings), `npm run typecheck`, `npm test`, `npm run test:coverage` clean.
Report: files created/changed, test counts (total, new), capture files and their content,
ADR ambiguities and how you resolved them, anything you could not verify.
If a check fails because of an app defect, report it with evidence; do not weaken the check.
```

Notes from use:
- Naming existing functions to reuse (`runSql`, `logRetryLimit`, `analyticsSessionsRepo`) kept subagents from re-implementing them.
- Tell the subagent which files are *not* its own, by name. One subagent, resumed after a rate-limit stop, announced it would build pages that were already committed; an explicit owned-files list in the resume message kept it on track.
- A subagent's "ambiguities and resolutions" section is where spec gaps show up. Read it before the code.

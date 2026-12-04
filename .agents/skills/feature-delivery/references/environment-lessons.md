# Environment lessons (Claude Code on Windows, worktree sessions)

Collected while delivering service-copilot (December 2026). Check that each still holds before relying on it.

## Worktree isolation guard

A session isolated in `.claude/worktrees/<name>` refuses git commands it cannot prove stay inside the worktree:

- `git -C <other path>` is refused. The main checkout (for example updating local `main`) is the user's job: give them the PowerShell command.
- Long `&&` chains that mix git with other commands, heredocs piped into git, or `$(...)` substitutions around git are often refused as "too complex". Run one plain git command per call.
- Any Bash command containing the word `eval` is refused as "runs a string through eval", even when it is only a file or npm script name (`eval/reports`, `eval:analytics`). Use the Glob/Read tools to list or read such paths; run the npm script on its own line.
- The git stash is shared with every worktree. Avoid it; use a temporary WIP commit instead.

## Permission denials

- A denied command means the user's settings said no. Do not retry it with different syntax (`env -u X` → `X= …`, `rm` → `Remove-Item`) and do not ask a subagent to do it. Tell the user what to run.
- Deleting files (`rm`, `Remove-Item`) and pushes to `main` are commonly denied; plan for the user to run cleanup commands.
- Subagents inherit the same limits; a subagent that reports "permission denied, please do it for me" is asking for permission laundering - surface it to the user instead.

## Windows quirks

- Git warns "LF will be replaced by CRLF" on every add; it is harmless.
- `Set-Content -NoNewline` mangles newlines in multi-line edits; use the Edit tool or a small Python script.
- Run vitest/npm from `app/`; running from the repo root picks the wrong config.
- Killing a Node child process with SIGKILL works, but children are not killed with the parent on Windows: a crashed server can leave a runaway query process behind.
- `node:sqlite` has no interrupt API and `Worker.terminate()` cannot stop native code; anything that must time out runs in a child process that is killed.
- A file open in another process (an editor, a dev server) can make a write fail with `Invalid argument`; retry after a moment.

## Secrets and keys

- Never read or print `app/.env`. To check whether the shell has a key, test emptiness only: `if [ -n "$KEY" ]; then echo set; fi`.
- The developer's shell may export real provider keys. That is why tests override the key in `app/test/setup-env.ts`, and why "tests pass locally" proves nothing about CI until CI runs.
- Never add a real key to GitHub secrets for unit/integration tests; E2E and evals that need a real model stay local.

## Where skills live in this repository

- Skills built in class are committed in `.agents/skills/<name>/`.
- `.claude/skills/` is git-ignored and holds the CLI's links (junctions) to `.agents/skills/<name>`. Create the link in the main checkout (not in a session worktree), after the skill is merged and pulled there. PowerShell needs an absolute `-Target` for a junction; a relative one fails with "requires an absolute path for the target". From the repo root:
  `New-Item -ItemType Junction -Path .claude\skills\<name> -Target (Resolve-Path .agents\skills\<name>)`
  `Resolve-Path` fails with "cannot find" when the skill folder is not in this checkout yet (the PR is not merged or not pulled).
- Skills installed from `skills-lock.json` are ignored and reinstalled from the lock file.

## Usage limits

- Two strong subagents in parallel plus the orchestrator exhausted a 5-hour limit mid-task. Run heavy subagents one after another, give well-specified tasks to cheaper models, and resume a stopped agent with `SendMessage` (its work is kept) instead of starting a new one.
- Context7 has a monthly quota; when it is exhausted, read the installed package's own docs (`node_modules/<lib>/docs/`) or use `gh release view` for GitHub Action versions.

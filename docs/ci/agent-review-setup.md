# Agent Review workflow: setup

[`.github/workflows/agent-review.yml`](../../.github/workflows/agent-review.yml) reviews every pull request with two independent agents and posts one comment per reviewer, updated on each push:

| Matrix row | Agent | Key | Prompt |
|---|---|---|---|
| `claude-code` | Claude Code | `ANTHROPIC_API_KEY` | [code-review.md](../../.github/agent-review/prompts/code-review.md) |
| `claude-security` | Claude Code | `ANTHROPIC_API_KEY` | [security-review.md](../../.github/agent-review/prompts/security-review.md) |
| `peer-code` | OpenCode (or Codex) | `OPENROUTER_API_KEY` | [code-review.md](../../.github/agent-review/prompts/code-review.md) |

The runner is [`.github/agent-review/agent_review.sh`](../../.github/agent-review/agent_review.sh), adapted from the course example in `course-materials/cicd-headless/agent-review/`. Agents may read files and run `git diff/log/show` only. Claude Code runs without `--bare`, so it reads `CLAUDE.md`/`AGENTS.md` and reviews against project rules.

## 1. Secrets and variables

GitHub → repository → **Settings → Secrets and variables → Actions**.

| Kind | Name | Required | Value |
|---|---|---|---|
| Secret | `ANTHROPIC_API_KEY` | for Claude rows | Claude Console API key (set a spend limit) |
| Secret | `OPENROUTER_API_KEY` | for the peer row | OpenRouter key with a credit limit |
| Variable | `CLAUDE_REVIEW_MODEL` | no | e.g. `claude-sonnet-5-5`; empty = CLI default |
| Variable | `PEER_AGENT` | no | `opencode` (default) or `codex` |
| Variable | `PEER_REVIEW_MODEL` | no | OpenRouter model id, default `openai/gpt-6-luna` |
| Variable | `CODEX_SANDBOX` | no | only for `PEER_AGENT=codex`: `read-only` (default) or `danger-full-access` if the sandbox cannot start on the runner |

A missing secret does not fail the run: that row ends green with a `skipped: secret ... is not configured` notice.

## 2. Repository settings

- **Settings → Actions → General → Workflow permissions**: the workflow declares `contents: read` and `pull-requests: write` itself; if the organization forces read-only tokens, allow write for this repository.
- The workflow must be on the default branch before **Run workflow** appears for manual runs.

## 3. First test

1. Merge the workflow to `main`.
2. Create a branch with a small synthetic defect (for example an inverted condition), push it and open a PR in this repository.
3. **Actions → Agent Review**: three jobs run. Check each log and the job summary.
4. In the PR, three comments appear: *Claude Code review*, *Claude security review*, *Peer review (OpenRouter)*. Confirm the defect is found.
5. Push a fix. The same three comments are updated (commit hash changes); no new ones are added.
6. Manual rerun: **Actions → Agent Review → Run workflow**, enter the PR number.

## Behaviour and limits

- Fork PRs and draft PRs are skipped; forks have no access to secrets.
- Keys are exposed only to the *Run review* step. The checkout keeps no Git credentials.
- A PR author with write access can change `CLAUDE.md`, prompts or this workflow in the PR itself, so the review is advisory, not a security gate. Keep tests, branch protection and human approval.
- CLI versions are pinned in the workflow `env`; bump them deliberately.
- Each run with all rows costs three agent sessions. Remove the `claude-security` row to save cost.

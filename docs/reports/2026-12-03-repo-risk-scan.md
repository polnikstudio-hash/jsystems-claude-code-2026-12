# Repository & environment risk report: jsystems-claude-code-2026-12

- **Date:** 2026-12-03
- **Repository:** polnikstudio-hash/jsystems-claude-code-2026-12 (PUBLIC, fork of LucasMatuszewski/jsystems-claude-code-2026-12)
- **Local path:** `D:\jsystems-claude-code-2026-12` on Windows (Git Bash, MINGW64)
- **Scanned by:** repo-risk-scan skill (read-only; `collect.sh` with `--fetch`)

## Summary

| Severity | Open | Fixed during setup session |
|---|---|---|
| High | 0 | 1 |
| Medium | 0 | 3 |
| Low | 1 | 3 |
| Info | 3 | 0 |

The repository and environment are ready for course work. Seven issues found during the setup session (2026-12-03) are fixed; what remains is untracked design-system files and an upstream remote that still accepts pushes. Next action: decide whether to commit the design-system files.

## Findings

| ID | Check | Status | Severity | Evidence | Recommended fix |
|---|---|---|---|---|---|
| GH-1 | gh installed & authenticated | OK | - | gh 2.103.3, logged in (keyring, HTTPS) | - |
| GH-2 | gh account matches origin, has write | OK | - | account `polnikstudio-hash` = origin owner, permission ADMIN | - |
| GH-3 | token can read emails | OPEN | Info | `gh api user/emails` → 403 (fine-grained PAT) | None needed; noreply address used instead |
| GH-4 | gh default repo (forks) | FIXED 2026-12-03 | Medium | `gh_default_repo: polnikstudio-hash/jsystems-claude-code-2026-12` | - |
| RM-1 | upstream remote (forks) | FIXED 2026-12-03 | Low | `upstream` → LucasMatuszewski/jsystems-claude-code-2026-12 | - |
| RM-2 | upstream push disabled | OPEN | Low | `upstream_push_url` is the real GitHub URL | `git remote set-url --push upstream no_push` |
| SY-1 | local in sync with upstream | FIXED 2026-12-03 | Medium | HEAD vs upstream/main: 1 ahead, 0 behind (was 7 behind) | - |
| SY-2 | fork (origin) in sync | FIXED 2026-12-03 | Low | HEAD vs origin/main 0/0 after fetch; own commit `e065565` is on origin (fork is 1 ahead of upstream, expected) | - |
| SY-3 | clean working tree | OPEN | Info | 5 untracked: `assets/design-tokens.json`, `assets/favicon.png`, `assets/homepage.png`, `assets/logo.png`, `docs/design-guidelines.md` | Commit as `Docs: design system` or remove before syncing |
| ID-1 | git identity set | FIXED 2026-12-03 | High | was UNSET; now global `polnikstudio-hash` / GitHub noreply | - |
| ID-2 | no personal email in public history | OK | Info | own commits use `[noreply]`; 13 upstream commits by the trainer use a public `@gmail.com` address (their choice, not this user's) | - |
| SE-1 | no sensitive files tracked | OK | - | `tracked_sensitive_files`: none | - |
| SE-2 | no secret-like strings | OK (reviewed) | Info | `course-materials/hooks-example/README.md:135` matches `BEGIN PRIVATE KEY`: test fixture for a secret-blocking hook, no key material | - |
| SE-3 | .env / settings.local.json ignored | OK | - | both `ignored: yes` | - |
| CC-1 | Claude config dir location | OK (handled) | Info | `CLAUDE_CONFIG_DIR=D:\AI\labuser\.claude`; user files edited there, not in `~/.claude` | - |
| CC-2 | statusLine/hook tool dependencies | FIXED 2026-12-03 | Medium | `jq` was installed by winget but not on PATH; copied to `C:\Users\labuser\bin` (jq 1.8.2) | - |
| CC-3 | statusLine path valid | OK | - | `bash D:/AI/labuser/.claude/statusline.sh` exists, test render exit 0 | - |
| CC-4 | instruction files present | FIXED 2026-12-03 | Low | project `CLAUDE.md`→`AGENTS.md`, 2 nested files; user `CLAUDE.md` added (documents `gh`) | - |
| CC-5 | permissions for routine commands | OPEN | Info | project `.claude/settings.json` denies `git push * main` and force pushes; this is why the agent's `git push origin main` was refused | Keep (intended guardrail); push manually with `! git push origin main` or use feature branches + PRs |

## Recommended actions

1. Decide on the untracked design-system files (SY-3): commit with `git add assets/design-tokens.json assets/favicon.png assets/homepage.png assets/logo.png docs/design-guidelines.md` + `git commit -m "Docs: design system"`, or delete them.
2. Block accidental pushes to the trainer's repo (RM-2): `git remote set-url --push upstream no_push`
3. Daily during the course: `git fetch upstream && git merge --ff-only upstream/main`, then push to `origin`. A `git pull origin` does not bring the trainer's changes.

## Not checked / limits

- Git history beyond the last 300 commits; secrets inside binary files (PNG assets).
- GitHub-side settings: branch protection, Actions secrets, Dependabot/secret scanning status.
- MCP server configuration in `.mcp.json` (presence only).

---
name: git-version-control
description: "Use when branching, committing, merging, rebasing, bisecting, or handling pull requests with Git and the GitHub CLI."
---

# Git Version Control

Keeps history clean, reviewable, and recoverable: safe branching, Conventional Commits, merge/rebase decisions, pull requests, and `gh` CLI usage.

## When to use

- Creating branches or worktrees, staging and writing commits, or fixing commit messages.
- Updating a branch, resolving merge/rebase conflicts, or recovering lost commits.
- Preparing, opening, reviewing, or merging pull requests; reading or writing GitHub state with `gh`.

## Do not use for

- CI/CD pipelines, release automation, or deployment triggered by a merge: load `devops-deployment`.
- Changelog or release-notes text and README sync: load `technical-documentation`.
- Secrets found in history, leaked credentials, or dependency risk: load `security-engineering`.
- Root-causing a regression (including bisect strategy): load `debugging`.

## References

Open only what the task needs (max 4 total).

| Read | When |
|---|---|
| [references/git-and-gh-workflow.md](references/git-and-gh-workflow.md) | Branch naming/lifetime, merge vs. rebase vs. revert, conflicts, recovery, force-push, commit format, PR size/body/merge method, `gh` and PowerShell quoting |

## Standards

- Follow the project's own conventions first (`CONTRIBUTING`, commit-lint config, existing history, branch protection); use the defaults here only when none exist.
- Never commit or push to the default or any protected branch; use `git` CLI on feature branches (`feat/`, `fix/`, `test/`, `refactor/`, `docs/`, `chore/` + sub-branches as needed), started from a fetched `origin/<default>`.
- Commit frequently in small, self-contained logical file groups using Conventional Commits 1.0.0 subjects (imperative, ≤72 chars; mark breaking changes with `!` and an uppercase `BREAKING CHANGE:` footer).
- Stage by path and read `git diff --cached` before committing; never commit secrets, `.env` files, debug output, or build artifacts; never bypass hooks (`--no-verify`) or signing.
- Rebase only private commits, merge shared branches, revert published commits; create a backup branch before any history rewrite.
- Force-push only your own unmerged branch with `--force-with-lease=<ref>:<expected-sha>`; never bare `--force`, never on default or protected branches.
- Resolve conflicts hunk by hunk with both intents preserved (no blanket `-X ours/theirs`); regenerate lockfiles; run build, lint, and tests before concluding; never weaken tests to resolve or pass.
- Run non-interactively: supply messages (`-m`, `-F`, `--no-edit`) and explicit `gh` flags; pass free text with `--body-file`; never rely on editors or prompts.
- Open pull requests as drafts with a Conventional Commits title and test evidence in the body; merge with an explicit method plus `--match-head-commit`; never use `--admin` or change protection settings.
- Add `--method GET` to every `gh api` read; confirm the target repository before a write and read the state back after it; never print tokens.

## Verification

- [ ] `git log --format='%h %s' origin/<default>..HEAD` shows only valid Conventional Commits subjects; `git diff origin/<default>...HEAD --stat` lists only intended files.
- [ ] No commit or push landed on a protected branch; the branch name passes `git check-ref-format --branch`.
- [ ] Build, lint, and tests pass after the last merge, rebase, or conflict resolution, and no conflict markers remain.
- [ ] Any history rewrite has a backup branch; any force push pinned an expected SHA.
- [ ] `Docs impact` notes CHANGELOG/README updates for `feat` and breaking changes.

# Git & GitHub CLI Workflow

Delta rules for Git 2.x (`git switch` ≥2.23) and `gh` CLI. Project rules, commit-lint config, and branch protection win; remote writes follow `AGENTS.md` approval gates.

## Rules & Traps

### Branching & worktrees
- Short-lived branch off `origin/<default>`: `git fetch origin && git switch -c <name> origin/<default>`. Never commit to default/protected branches.
- Naming: `<type>/<task-id>-<short-slug>` (lowercase ASCII, hyphens, one slash, ~50 chars max, no names/secrets); verify with `git check-ref-format --branch <name>`.
- Concurrent worktrees: `git worktree add <dir> -b <name> origin/<default>`. **Never junction/symlink `node_modules` into a worktree slated for `git worktree remove`** (or unlink the junction first) to avoid wiping the parent directory.
- Rejected push/merge: report rule and stop. Never change protection, use `gh pr merge --admin`, or request force-push enablement.

### Merge, rebase, revert, recovery
- **Private = rebase (with approval); shared/pushed = merge; published bad commit = `git revert` (`-m 1` for merge commit).** Note: reverting a merge prevents later re-merging from restoring those changes.
- Conflicts: clean tree + backup branch (`git branch backup/<branch>-<yyyymmdd>`) → inspect `:1:`/`:2:`/`:3:` (`git config merge.conflictStyle zdiff3`) → resolve hunk-by-hunk (no blanket `-X ours/theirs`) → remove markers (`git grep -n -e '<<<<<<<' -e '>>>>>>>'`) → build/lint/test → `git commit --no-edit` or `git -c core.editor=true rebase --continue`. Regenerate lockfiles; never edit applied migrations or weaken tests.
- Recovery: `git merge|rebase --abort`; after bad rebase/delete, `git reflog` + `git switch -c recovery/<name> <sha>` **before** `reset --hard`. PowerShell: quote `'@{1}'`.
- Force push (own unmerged branch only, never bare `--force`/`-f`): `git fetch origin` → record `git rev-parse origin/<branch>` → backup branch → `git push --dry-run --force-with-lease=<branch>:<sha> origin <branch>` → approval → push → confirm `git ls-remote --heads origin <branch>`.

### Commit deltas (base format in `AGENTS.md`)
- Breaking: `!` and/or uppercase `BREAKING CHANGE: <migration>` footer (lowercase does not trigger).
- Semver mapping: `Feat` = MINOR, `Fix` = PATCH, others = none. Dependency bump = `Build` (`Fix` if resolving a user-hit defect). Test-only fix = `Test`. Scope = stable lowercase noun from `git log --format=%s -50`. Revert = `Revert: <Desc>` with `This reverts commit <sha>`.
- Stage by path (`git add <path>`), inspect `git diff --cached` (never `git add -A`). Never `--no-verify`, disable signing, or edit `user.name`/`user.email`. PowerShell multi-line message: single-quoted here-string to file → `git commit -F <file>`.

### Pull requests & `gh` CLI
- Open as **draft** after clean tree, valid log, `--stat` review, green checks, and `git push --dry-run`. Title = `Type(scope): Title Case Description`. Answer review comments with **new commits** (no force-push under review without approval).
- Merge readiness: `gh pr view <n> --json isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,headRefOid` + `gh pr checks <n> --required` (exit 8 = pending).
- Always specify method + pin head: `gh pr merge <n> --squash --match-head-commit <sha> --subject '<subject>' --body-file <file>` (confirm with `gh pr view <n> --json state,mergedAt,mergeCommit`). Squash = default; rebase = atomic commits; merge commit = blocked by linear history.
- **`gh api` trap:** adding `-f/-F` flips to POST — always pass `--method GET` for reads.
- `gh pr create` (even `--dry-run`) may push; preview with `git push --dry-run`. Pass free text via `--body-file`/`--notes-file`. Confirm `-R OWNER/REPO` before writes; read state back after.
- `gh release create <tag> --draft --verify-tag --notes-file <f>` (without `--verify-tag`, missing tag is created on default tip). Never print tokens (`gh auth status --show-token`, `$env:GH_TOKEN`). Use `--json`/`--jq` + `--limit`.
- **PowerShell:** single quotes = verbatim; double quotes expand `$`/backticks; multi-line = single-quoted here-string (closing `'@` at line start); status in `$LASTEXITCODE`; `&&` requires PS 7+; `--title=<text>` if starting with `-`; never `Invoke-Expression` on untrusted text.

```powershell
$body = @'
Uses `code` and "quotes"; cost is $5.
'@
$body | gh pr create --draft --base main --head feat/TASK-042 --title 'Fix(billing): Cost Is $5' --body-file -
```

## Checks

- [ ] `git log --format='%h %s' origin/<default>..HEAD` matches `Type(scope)!?: Title Case Description`; `git diff origin/<default>...HEAD --stat` lists only intended files.
- [ ] No commit/push to protected branch; rewrites have backup branches; force pushes pinned `--force-with-lease=<ref>:<sha>`.
- [ ] Build/lint/tests pass after last merge/rebase/conflict resolution; no conflict markers remain.
- [ ] Every `gh` write named repo/method, used `--body-file`, and read back state; no `--admin`, token output, or `gh api` read without `--method GET`.

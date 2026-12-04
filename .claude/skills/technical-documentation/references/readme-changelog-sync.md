# README, Changelog and Documentation Sync

Rules for `README.md`, `CHANGELOG.md` (Keep a Changelog 1.1/2.0, Semantic Versioning 2.0.0), and mapping a change to the documents it affects; the project's existing style and manifest win.

## Rules & Decisions

### README
- GitHub picks the first README found in `.github/`, then the repo root, then `docs/`. Edit the one that exists; never add a second that a higher-precedence file hides.
- Order: title and one-sentence purpose, `Requirements`, `Setup`, `Usage`, `Testing`, `Configuration`, `Documentation`. Add `License` or `Contributing` only when the repo has them.

| Section | Contains | Never contains |
|---|---|---|
| Requirements | Minimum runtime and tool versions read from manifest engines, version files, base image, CI matrix | Versions from memory or "latest I installed" |
| Setup | Numbered commands from clone to running, one path, expected result after each step | Alternatives, troubleshooting prose |
| Usage | Smallest working example per main task with its output | Full option lists (link to reference) |
| Testing | Exact commands from the project's manifest scripts | Test strategy |
| Configuration | Table: variable name, meaning, `required` or default | Values, secrets, hostnames; use `<DATABASE_URL>` |
| Documentation | Links to `docs/` files that exist | Links to files that do not exist |

- A quick start is a miniature tutorial: about five steps, one action per code block, a visible result per step, and a link to the next page. Needing more means setup is the problem; report it.
- Warn above any step that changes state outside the working directory (deletes data, resets a database, calls a remote service) and name the effect. Never put a destructive command in the quick start.
- Show Windows commands beside POSIX ones if the project supports Windows; otherwise state supported platforms.
- Use relative links; keep link text on one line (a line break breaks it on GitHub). A version appearing in several places is stated once; report disagreement.
- A new environment variable lands in `.env.example` and the README table in the same change; search the code for every variable it reads and confirm each is in both.
- If README commands and the manifest's real scripts disagree, the manifest wins; fix the README and report any mismatch with the agent rules file.

### Proving commands
| Class | Examples | Action |
|---|---|---|
| Safe-local | build, test, lint, start local server, `--help` | Run in a fresh clone with only documented prerequisites |
| Destructive | delete, reset or migrate a database, rewrite history | Do not run without approval for that action on a local or test target |
| Remote-writing | deploy, publish, push, paid or production calls | Do not run; verify by dry-run or by reading the script |
| Needs secrets | any command requiring a real token | Use `.env.example` copied locally with test values |

- Record command, exit status, and the output line the README promises. A command that works only because of local residue is a README defect. If output differs, fix the README, not the program.
- Confirm every script, target, and path named exists in the manifest or file tree.

### Changelog
- Top section is `## [Unreleased]`, then versions descending as `## [x.y.z] - YYYY-MM-DD`; headings in this order only: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`. Delete empty headings in released sections. Version links sit at the bottom (`[Unreleased]` compares the latest tag with `HEAD`; match existing tag naming).
- Keep the preamble's pinned Keep a Changelog link; change it only if the user asks.
- Entry: one sentence leading with the user-visible effect, interface in code font, who is affected if not everyone. No commit hashes, author names, ticket jargon, or internal module names. Match the file's tense.
- Skip refactors, test-only, formatting, CI, and invisible dependency bumps; "would a user or operator notice?" no means no entry. Record `no change` with the reason.

| Category | Test |
|---|---|
| Added | Was this impossible before? |
| Changed | Was the old behavior intended and we chose to change it? |
| Deprecated | Still works, removal planned; name replacement and removal version |
| Removed | Does it no longer exist? |
| Fixed | Was the old behavior a bug? A fix that breaks reliant clients is also `**Breaking:**` |
| Security | Was it a vulnerability? State affected versions and upgrade path, no exploit detail |

- Breaking: start with `**Breaking:**`, say what breaks and the one-line migration (link a guide if longer). Deprecate in one release, remove in a later one.
- Propose a bump from `Unreleased`: any breaking entry means MAJOR (for `0.y.z` follow the project's policy), else `Added` or `Deprecated` means MINOR, else PATCH. The user decides.
- Release section (only when asked): take the date from the system clock, rename `Unreleased` to the version, add a fresh empty `Unreleased`, update link references, stop. Tagging, pushing, and publishing are gated actions.
- Yanked releases stay, marked `## [x.y.z] - YYYY-MM-DD [YANKED]` with what to use instead. Never rewrite released sections except to fix a factual error minimally and report it.
- If tooling generates the changelog (release-please, Changesets, git-cliff), follow it and do not hand-edit generated text. Do not add a required changelog CI check.

### Impact mapping
| Change signal | Check |
|---|---|
| Behavior visible to users or operators | `CHANGELOG.md`; `README.md` if usage or setup shows it |
| Install, run, test, or build command or tool version | `README.md` Requirements, Setup, Testing |
| Environment variable added, renamed, removed | `.env.example`, README Configuration |
| Endpoint, validation, error, auth, or limit | `docs/API-CONTRACTS.md`, README examples, changelog |
| Table, column, index, migration, retention | `docs/DB.md`; changelog if operators must act |
| Component, dependency, integration, topology | `docs/ARCHITECTURE.md`; README Requirements if installation changes |
| Costly-to-reverse decision | `docs/adr/` (`architecture-planning`) |
| Screen, flow, token, breakpoint | `docs/DESIGN.md` |
| Internal refactor or rename | Usually none; still verify names and paths in `ARCHITECTURE.md`, README, `DB.md` |

### Deciding and disagreeing
- Update a file only when a statement became false, incomplete, or misleading; "no change" names what was compared. Prefer the smallest edit in the file's structure.
- Missing doc file: `no change` ("file not present") unless the change requires it. Generated files: change the source and regenerate.
- Code versus doc: quote both with file and line, say which the acceptance criteria support, give both options with cost, ask, and leave both unchanged.

## Patterns & Pitfalls

```markdown
Bad:  - Fixed bug
      - Refactored auth module (#412)
Good: ### Fixed
      - Login no longer fails when the email address contains a plus sign.
      ### Changed
      - **Breaking:** `PORT` now defaults to `8080`, not `3000`. Set `PORT=3000` to keep the old behavior.
```

| Pitfall | Fix |
|---|---|
| Setup works only on the author's machine | Re-run in a fresh clone |
| Variable documented in README but missing from `.env.example` | Add to both in one change |
| Changelog used as commit log | Rewrite from the reader's side or drop |
| Date guessed in a release section | Read the system clock |

## Checks

- [ ] README commands are classified and proven or labelled; versions come from project files.
- [ ] Changelog entries use correct categories, `**Breaking:**` plus migration where needed, no internal jargon.
- [ ] Impact table walked; each affected file updated, handed to its owner, or recorded `no change` with evidence.

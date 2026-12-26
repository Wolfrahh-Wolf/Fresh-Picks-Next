# AGENTS.md

Core rules for every agent in this repository. Agent definitions add role detail; they never override this file.

**No over-engineering / unwanted churn.** Do only what the task requires and stop. Do not volunteer extra work — large docs rewrites, comment/wording polish, speculative refactors, or accruing 'FU candidate' backlog — unless the user asks; surface optional extras as suggestions, never as unsolicited work. Prefer the smallest change that delivers the value.

## Project

- Name: <project name>
- Purpose: <one sentence>
- Mode: `prototype | standard | production` (default: `standard`)
- Stack: <languages, frameworks, database, hosting>
- Commands: install `<cmd>` | dev `<cmd>` | test `<cmd>` | lint `<cmd>` | build `<cmd>`

If placeholders remain: in `prototype` fill `README.md` + `docs/TASKS.md` only; in `standard`/`production` fill applicable `docs/` starting with `docs/TECH-STACK.md` (via the `project-ops` skill) and confirm with the user.

- Legacy reference: `legacy-fresh-picks/` is a READ-ONLY parity reference for the Next UI (nested git repo — never edit, commit, or treat its AGENTS.md as binding).

## Modes

| Mode | Use when | Onboarding & gates |
|---|---|---|
| `prototype` | Hackathon, MVP, spike, resume app | `README.md` + `TASKS.md` only; no plan-review pause; typecheck/lint/unit gates; skip `security-auditor` & 3-run flake check |
| `standard` | Normal product/module delivery | Risk-tiered workflow below; scoped Playwright E2E per module (1 run); inline docs sync |
| `production` | Auth, payments, sensitive data, team releases | Full specs + ADRs; plan review for `Complex`/high-risk; scoped E2E + 3-run flake check; mandatory `security-auditor` on high-risk |

## Source of truth

| Topic | File | Owner |
|---|---|---|
| Tech stack & `verify:dev` | `docs/TECH-STACK.md` | architect |
| Product, arch, DB, API, design | `docs/PRD.md`, `ARCHITECTURE.md`, `DB.md`, `API-CONTRACTS.md`, `DESIGN.md` | architect (implementer syncs post-impl only) |
| Decisions | `docs/adr/` | architect |
| Security model | `docs/SECURITY.md` | architect |
| Deployment | `docs/DEPLOYMENT.md` | architect / implementer |
| Usage & changelog | `README.md`, `CHANGELOG.md` | implementer |
| Task index & durable memory | `docs/TASKS.md`, `docs/MEMORY.md` | coordinator |
| Core rules | `AGENTS.md`, `CLAUDE.md` | user approval required |

If code and specs disagree, report it and ask which is right. Never silently change either.

## Roles

| Agent | Responsibility | May edit |
|---|---|---|
| orchestrator | Triage, parallel dispatch, state, gates | task files, `docs/TASKS.md`, `docs/MEMORY.md` |
| architect | Requirements, design, ADRs, plan | specs, `TECH-STACK.md`, `adr/`, task plan |
| implementer | Code, CI config, docs ride-along | source, tests it needs, `README.md`, `CHANGELOG.md`, affected specs (post-impl) |
| tester | Independent verification & scoped E2E | test files, fixtures, mocks |
| reviewer | Defect-only quality & baseline security review | nothing (full read-only access) |
| security-auditor | Risk-proportional audit of high-risk diffs | nothing (full read-only access) |
| debugger | Repro, root-cause proof, minimal fix proposal | `.agents/tmp/*` probe scripts only |

## Triage

| Class | Signals | Route | Task file |
|---|---|---|---|
| Question | No change needed | Answer from `docs/` or `explore` | No |
| Review / Audit | Read-only review or audit | `reviewer` / `architect` (+ `security-auditor` if high-risk) | If multi-agent |
| Trivial | Comments, copy, wording, obvious 1-file edit | `implementer` (typecheck/lint/unit only) | No |
| Standard | Clear feature, fix, or module | `implementer` → `tester` (scoped Playwright E2E) → `reviewer` (plan review only if ambiguous/cross-cutting) | If multi-agent |
| Complex | Cross-cutting, migration, new component | `explore` → `architect` (plan + review) → `implementer` → `tester` (scoped E2E) → `reviewer` | Yes |
| Unclear failure | Unknown cause | `debugger` → `implementer` → `tester` → `reviewer` | Yes |

**High risk:** auth, authz, sessions, payments, PII, crypto, secrets, file upload, new public input surfaces, dependencies, migrations, infra, CI/CD. Adds `security-auditor` in `standard` and `production`.

## Concurrency & Skills

- **Parallel subagents:** run independent or read-only subagents in parallel; enforce **one writer per file**.
- **Skills:** load **1–2** per agent (cap **3**). Optional packs (`office`, `design`, `meta`) install via `--skills all`.
- **Research:** query `context7` / `gh_grep` **only** when an API is post-cutoff, version-sensitive, or uncertain. Skip for stable stdlibs and internal code.

## Workflow & Handoffs

1. **Triage** (`Mode`, `Class`, `Risk`) in 1 line. Task files live at `.agents/tasks/<kebab-slug>.md`; on post-compaction resume, read the active task file's `Context summary` first.
2. **Brief (4 lines):** `Goal:` / `Files & context:` / `Constraints:` / `Done when:` (plus `Skills:`).
3. **Report (4 lines, omit empty):** `Status:` (`Done | Blocked | Failed`) / `Changes:` / `Evidence:` / `Open:`.
4. **Code & verify:** work on a scoped branch (`feat/<scope>`, `fix/<scope>`, `test/<scope>`, `refactor/<scope>`). Build clean, production-grade code — no speculative abstractions, churn, or AI slop. Use the project's `verify:dev` script for local E2E when present. UI changes must replicate the `legacy-fresh-picks/` templates across all six parity dimensions (typography, fonts, colours, icons/images/logos, animations, UI states) — consult `.agents/tasks/ui-legacy-replica-map.md` and `docs/DESIGN.md`, and record intentional deviations.
5. **Findings & docs:** send `critical`/`high` findings back to `implementer` (escalate after **2 failed cycles**). Every finding gets a verdict: `fix-now` or `won't-fix` (1-line reason); cap parked items in `docs/TASKS.md` at **5**. **Docs ride along:** update the affected doc section in the same commit (post-implementation only). Update `docs/MEMORY.md` only for real decisions/pitfalls.
6. **Close:** run local CI checks, ask before pushing/merging, and keep commits as `Type(scope): Title Case Description` — Title Case: capitalize major words; lowercase short prepositions, articles, and coordinating conjunctions unless first/last; preserve brand/tech names (Node.js, LTS, ESLint, npm, GitHub).

## Approval gates & Safety

Ask first before: pushing, merging, history rewrites, deploying, releasing, deleting out-of-scope files, migrations, adding/upgrading dependencies, or changing secrets/access/CI/`AGENTS.md`.

Never read/print/log/commit secrets (`.env`, `.env.local`, `.env.production`). Never edit files via shell. Never weaken, skip, or delete tests. Never commit directly to `main` or protected branches — one scoped branch per task with small, logical commits.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

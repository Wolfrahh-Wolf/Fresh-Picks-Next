# Flask → Next.js Full Migration (Fresh Picks)

Status: in-progress
Class: complex
Risk: high

## Goal
Migrate Fresh Picks (legacy Flask grocery e-commerce) to a production-grade Next.js (App Router, TypeScript) + PostgreSQL + Redis app in this repo. Dockerized, fully tested (lint, typecheck, build, unit, integration, Playwright E2E), parity table delivered, zero open critical/high findings.

## Working style (user directive, 2026-12-04)
Work in small logical steps: one small task per delegation (one feature/endpoint-group/doc at a time), verify each before the next, keep app runnable after each step. No large all-at-once handoffs. Plan must decompose into small tasks with own acceptance criteria.

## Constraints
- `legacy-fresh-picks/` is a read-only behaviour reference: never edit, import, or ship it (excluded from Docker image and tests). Static resources (images etc.) and needed scripts may be imported into the new app with permission.
- Keep legacy look, copy, and flows: exact UI, colour, feel replica.
- Server decides prices, totals, stock. Users access only their own data. CSRF, rate limiting, secure headers, safe password hashing. No secrets/PII in code or logs (except seeder data).
- Webhooks signature-verified and replay-safe. Concurrent checkouts never oversell stock.
- Emailer selected by env var (`MAILER_PROVIDER`): SMTP on localhost; cloud uses **Resend** (Part A: legacy mail = SMTP/Resend dual provider; SendGrid is a dead dependency → drop).
- Only Razorpay, email-API and SMTP keys may be copied from legacy `.env` (user-approved). Any other key needs fresh user permission.
- Tests need no live external services; test stubs cannot be enabled in production.
- Clean clone + only `.env` filled → `docker compose up` starts app + DB, migrates and seeds, with automated health check.
- Production image: multi-stage, non-root, pinned base images, health checks, no secrets, legacy folder excluded.
- Remote to add (pending git init approval): https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git
- OpenCode: strictly serial subagents, 1 writer per file.

## Assumptions
- New app lives at repo root (standard Next.js layout), `legacy-fresh-picks/` as sibling.
- Node 22 LTS, PostgreSQL 16, Redis 7 (pinned in compose + Dockerfile).
- Work happens on feature branches; never commit to main; push/merge only with user approval.

## Plan
<Pending architect: modules → submodules → small tasks with acceptance criteria, dependencies, and a migration order that keeps the app runnable after each module. Proposed legacy drops must be listed for user approval.>

## Files in scope
- Entire repo except `legacy-fresh-picks/` (new Next.js app, Docker, tests, docs).
- `legacy-fresh-picks/` read-only; only its static assets/scripts may be copied as new files into the app.

## Acceptance criteria
- [ ] Every legacy route/feature ported, or recorded as deviation with user approval
- [ ] Lint, typecheck, build, unit, integration and Playwright E2E pass (signup → browse → cart → payment → order history; admin manages products, stock, orders)
- [ ] `docker compose up` from clean clone + `.env`: app + DB up, migrated, seeded, health check green
- [ ] Production image multi-stage, non-root, pinned bases, health checks, no secrets, legacy excluded
- [ ] Parity table: every legacy route/feature → new equivalent or recorded deviation
- [ ] Zero open critical/high findings (reviewer + security-auditor)
- [ ] Docs synced; `docs/TASKS.md` and `docs/MEMORY.md` current

## Context summary
2026-12-04: onboarding in progress. Inventory COMPLETE (A: 60 routes/9 models/F1–F14; B: ops + N1–N30, 6 high → both reports in .agents/tasks/). Git scaffolded (main, remote, .gitignore, 0 commits). static/ → public/ imported (74 files + ASSETS.md). Onboarding docs one at a time: 1/10 TECH-STACK.md DONE (versions locked, Drizzle, 4 missing stack-* refs escalated); 2/10 README.md DONE (80 lines, versions cross-checked); 3/10 PRD.md DONE (37 FRs, 12 NFRs, 60/60 route coverage, D1–D4 + OQ-1–6 to user); backfill commits (6 small commits, implementer) in flight; then 4/10 ARCHITECTURE+ADR (Drizzle, pdfkit, Redis pub/sub ADRs land here), DB, API-CONTRACTS, DESIGN, SECURITY, DEPLOYMENT — each its own commit. After docs: architect migration plan (small tasks) → user plan approval → module-by-module build.

## Evidence
- explore Part A: full reads of app/ routes, models, config, mail_service, generate_receipt, gunicorn.conf, render.yaml, requirements.txt, templates/, static/, docs/ → 60 routes, 9 models, 14 findings; report saved at `.agents/tasks/legacy-inventory-part-a.md`.
- explore Part B: config/scripts/migrations/tests/static/deployment + full defect audit of main_routes.py (2076 L) → 30 new findings N1–N30 (6 high: receipt IDOR, per-worker SSE, brute-forceable OTP, plaintext OTP log+DB, oversell, live SendGrid key in scripts); report saved at `.agents/tasks/legacy-inventory-part-b.md`.
- implementer (git setup): init on `main`, remote origin added, `.gitignore` (12 sections incl. `/legacy-fresh-picks/`), 6/6 ACs verified, zero commits, nothing inside legacy touched.
- implementer (static import): 74 files copied `static/` → `public/` byte-identical (0 size mismatches vs pre-copy baseline), `public/ASSETS.md` written (per-dir tables, 17,230,183 bytes total), source unchanged, no commit. Note: VF1001.jpeg==V1013.jpeg and VF1002.jpeg==V1012.jpeg (reused images).
- architect (doc 3/10 PRD.md): 258 lines, 8 template sections intact; 37 FRs (all Must, observable ACs incl. non-happy-path, F/N cross-refs); 12 NFRs (NFR-008 latency target open → user); 60/60 legacy route coverage table; drops D1–D4 (SendGrid, dead `_apply_freebies`, legacy root test scripts, in-process SimpleCache fallback) all marked pending user approval; OQ-1–6 parked for plan gate (webhook payment.failed, rate limits, latency target, order deletion hard/soft, key rotation, TS/Node versions); DoD = verification matrix + offline tests + parity table + Docker end-state + zero open critical/high.
- implementer (doc 2/10 README.md): 80 lines, all 8 sections in order, 21 version/image tokens all cross-checked present in TECH-STACK.md (none invented), "planned" markings verified (quickstart, src/ row, 7 dev commands), secret scan clean (2 false positives), git status unchanged, 0 commits.
- architect (doc 1/10 TECH-STACK.md): 17 layers locked to registry-verified versions — Next 15.5.29, React 19.3.0, TS 5.9.3, Drizzle 0.45.4 + drizzle-kit 0.31.11 on postgres.js 4.2.0 (ORM chosen; ADR deferred to ARCHITECTURE step), ioredis 6.1.1, Razorpay 2.9.8, Resend 6.41.0 + nodemailer 10.6.3, pdfkit 0.21.0, vitest 5.1.2, Playwright 1.65.2, eslint 9.39.5 (forced by eslint-config-next peer range), Bootstrap 5.3.2; images pinned postgres:16.16-alpine / redis:7.4-alpine / node:22.23.5-alpine (multi-stage, non-root). 4 verified missing stack-* refs recorded + escalated to user: stack-redis, stack-razorpay, stack-resend, stack-drizzle. Open questions (default: keep): TS 5.9.3 vs 6.0.3; Node 22 (maintenance) vs 24 (active LTS). Implementation note: ioredis `protocol: 2` wherever legacy RESP2 reply shapes are relied on.

## What failed
(none)

## Failure reason
(none)

## Fix attempts
(none)

## Review findings
| Severity | Source | Finding | Status |
|---|---|---|---|

## Security audit
Required: yes

## Documentation sync
| File | Result |
|---|---|
| docs/TASKS.md | updated (migration row) |
| docs/MEMORY.md | updated (kickoff entry) |

## Handoff notes
- Legacy inventory split into 2 runs (single-session attempt died on output token limit twice; limit since raised). Both DONE: Part A → `.agents/tasks/legacy-inventory-part-a.md` (60 routes, 9 models, F1–F14); Part B → `.agents/tasks/legacy-inventory-part-b.md` (config, scripts, migrations, tests, static 74 files, deployment, N1–N30, 6 high).
- User directive (2026-12-04): work in small logical steps — one small task per delegation, verify between steps, feature by feature. Onboarding docs therefore go one doc per delegation in the locked order.
- Doc 1 (TECH-STACK.md) done; versions are locked there — all later docs/code must match it (no new unverified versions). Missing stack-* refs (redis, razorpay, resend, drizzle) are known gaps: proceed with official docs, mark unverified claims unverified.

## Next step
Backfill commits in flight (implementer), 6 small commits on `main` per user directive: (1) `Chore: Add repo scaffolding...` (agent config, AGENTS/CLAUDE, .gitignore, CHANGELOG, unfilled docs/ templates); (2) `Assets: Import legacy static assets to public/ + ASSETS.md`; (3) `Docs: Fill TECH-STACK.md`; (4) `Docs: Fill README.md`; (5) `Docs: Initialize TASKS.md and MEMORY.md`; (6) `Docs: Fill PRD.md`. No push. Then doc 4/10 (architect): `ARCHITECTURE.md` + ADRs (Drizzle, pdfkit, Redis pub/sub) — own commit. Awaiting user: D1–D4 drop approvals + OQ-1–6 answers (proposals given in PRD; answers feed docs 4–8).

## Decisions and approvals
- 2026-12-04: user approved full migration scope; plan approval pending (user reviews plan).
- 2026-12-04: user approved copying only Razorpay, email-API and SMTP keys from legacy `.env`.
- 2026-12-04: user approved `git init` (branch `main`) + adding remote https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git; NO initial commit yet (first commit after onboarding docs are in place). Push still needs explicit approval.
- 2026-12-04: `legacy-fresh-picks/` stays local-only (untracked) — it goes in `.gitignore`; nested `.git` inside it is never touched.
- 2026-12-04: user approved copying the ENTIRE legacy `static/` dir into the new repo (target: `public/`, structure preserved) + an `ASSETS.md` inventory file documenting contents.
- 2026-12-04 (commit policy, supersedes "NO initial commit yet"): user directed committing in small logical units — each onboarding doc gets its own commit as it completes; backfill commits for work already done (scaffolding, assets, TECH-STACK, README) go in right after the PRD agent finishes. Push/merge still require explicit user approval. Commit style: capitalized type + description (e.g. `Docs: Fill TECH-STACK.md`).

## Open questions
- (asked to user, non-blocking; decide at plan-approval gate) TypeScript: keep 5.9.3 (approved 5.x line) or bump to 6.0.3?
- (asked to user, non-blocking; decide at plan-approval gate) Node: keep 22.23.5 (approved LTS, now maintenance mode) or bump to active LTS 24 before production?
- Missing stack-* refs (redis, razorpay, resend, drizzle) — user notified; proceed with official docs meanwhile.

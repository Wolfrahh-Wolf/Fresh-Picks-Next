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
2026-12-04: onboarding in progress. Inventory COMPLETE (A: 60 routes/9 models/F1–F14; B: ops + N1–N30, 6 high → both reports in .agents/tasks/). Git scaffolded (main, remote, .gitignore, 0 commits). static/ → public/ imported (74 files + ASSETS.md). Onboarding docs one at a time: 1/10 TECH-STACK.md DONE (versions locked, Drizzle, 4 missing stack-* refs escalated); 2/10 README.md DONE (80 lines, versions cross-checked); 3/10 PRD.md DONE (37 FRs, 12 NFRs, 60/60 route coverage, D1–D4 + OQ-1–6 awaiting user); backfill commits DONE (6, HEAD 03ccd50); 4/10 ARCHITECTURE+ADR DONE (5 ADRs proposed; committed 39daed8); 5/10 DB.md (architect) in flight; then API-CONTRACTS, DESIGN, SECURITY, DEPLOYMENT, each own commit (+ sync commit per cycle). D1–D4 + OQ-1–6 ANSWERED by user 2026-12-05 (locked): D1–D4 approved (D2 amended — freebie threshold must be configurable, default ₹500); OQ-1 keep cancel on payment.failed + cart persists; OQ-2 accept rate limits; OQ-3 lock latency (p95 <300 ms API / <1 s pages, industry standard); OQ-4 soft delete (approved deviation from legacy hard delete); OQ-5 no key rotation; OQ-6 user delegated → Node 24 LTS + TS 6.x (Dockerized deployment is host-agnostic). 5/10 DB.md architect was killed by server restart (2026-12-05) before any write — no loss (template intact, HEAD 39daed8). Decision lock DONE (PRD 264 lines — D1–D4 approved, OQ-1–6 resolved, NFR-003/008 locked, FR-018 freebie trigger = env var FREEBIE_TRIGGER_AMOUNT default ₹500, FR-025 payment.failed cancel + cart persists, FR-030 soft delete, approved-deviations section; TECH-STACK — Node 24.23.0 + TS 6.0.3 registry-verified, TS 7.x out of scope). Decision lock COMMITTED (8e653c3 docs + fe150a4 sync, HEAD fe150a4, tree clean, no push). Drift sync COMMITTED (841bcd4 + 1ec377d; HEAD 1ec377d). DB.md COMMITTED (c4dbd93 + a1d4186). API-CONTRACTS.md COMMITTED (667241c docs + 6c3b3cb records); hold marker + OQ-4 decision records committed (5adaf2d, afebae1). Tree clean, no push — current HEAD: verify with `git log -1` (a records-sync commit lands after each cycle). **HOLD LIFTED 2026-12-06 (user go-ahead "Continue"). doc 7/10 DESIGN.md DONE (~470 lines: 60-route mapping, 18 screens + states, tokens, SSE UX, 8 OQs) → consistency fix in flight (DESIGN:177 claimed stock restore on admin DELETE vs API-CONTRACTS:373 no-restore) → then commit. After: user confirmation on DESIGN OQ-1–OQ-8 → SECURITY → DEPLOYMENT → M3 architect migration plan (small tasks) → user plan approval → module-by-module build.

## Evidence
- 2026-12-05: user answered D1–D4 (all approved; D2 amended) + OQ-1–6 (values in Decisions). Server restart killed the in-flight DB.md architect before any write — `docs/DB.md` re-verified as pristine template, HEAD re-verified 39daed8 via `.git/refs/heads/main`; nothing lost.
- architect (decision lock): `docs/PRD.md` 258→264 lines (D1–D4 APPROVED, D2 amendment verbatim; OQ-1–6 RESOLVED; NFR-008 filled; NFR-003 locked; FR-018/FR-025/FR-030 updated; FR-006 cross-ref; new approved-deviations section; A4/A5 reconciled; legacy seed parity spot-checked: seed.py free items min_trigger_amt 500.0) + `docs/TECH-STACK.md` (Node 22.23.5→24.23.0, TS 5.9.3→6.0.3, base image →24.23.0-alpine; all verified live 2026-12-05 via npm dist-tags + manifest/404 probes, nodejs.org/dist/latest-v24.x, Docker Hub tag API; npm `latest`=7.0.2 exists but 6.0.3 = latest stable 6.x per decision, 7.x out of scope). Freebie mechanism = env var (not DB row). Flagged follow-ups (carried in Next step): ARCHITECTURE.md drift (stale assumption markers + old base-image ref ~line 112) → sync in flight; @types/node 22.20.7 vs Node 24 (coordinator: bump to 24.x); DB.md soft-delete + free_items column call; SECURITY carries NFR-003; DEPLOYMENT `.env.example` gets FREEBIE_TRIGGER_AMOUNT.
- implementer (commit): 8e653c3 `Docs: Lock user decisions in PRD + TECH-STACK` (exactly docs/PRD.md + docs/TECH-STACK.md) + fe150a4 `Chore: Sync task record + project memory` (exactly the 3 record files), on top of 39daed8, `git status` empty after, no push (command list in report).
- architect (drift sync): `docs/ARCHITECTURE.md` 11 targeted edits — D1–D4/OQ-1–6 markers → APPROVED/RESOLVED with locked values (L132–142 block), base image → node:24.23.0-alpine (L112), FREEBIE_TRIGGER_AMOUNT in config row (L43) + D2 amendment (L134), cart persistence (L39/L82/L137), soft delete (L140), rate-limit/latency rows synced; grep-verified zero stale markers (2 residual "pending" hits are legitimate order-state/shutdown wording) and zero Node-22/TS-5.9 refs. `docs/TECH-STACK.md`: @types/node 22.20.7 → 24.19.4 (registry-verified: dist-tag latest=26.6.11 out of scope; range `24` → 24.19.4; only L13 + one note bullet changed). ADRs untouched (still `proposed`).
- implementer (commit): 841bcd4 `Docs: Sync ARCHITECTURE.md to locked decisions + bump @types/node` (exactly docs/ARCHITECTURE.md + docs/TECH-STACK.md) + 1ec377d `Chore: Sync task record + project memory` (2 record files — task file + MEMORY.md; docs/TASKS.md had no pending changes, verified last touched in fe150a4, ratified by coordinator), on top of fe150a4, `git status` empty after, no push.
- implementer (commit): c4dbd93 `Docs: Fill DB.md (data model)` (exactly docs/DB.md, 272 insertions) + a1d4186 `Chore: Sync task record + project memory` (exactly the 3 record files), on top of 1ec377d, `git status` empty after, no push.
- implementer (commit): 667241c `Docs: Fill API-CONTRACTS.md` (exactly docs/API-CONTRACTS.md, 532 insertions) + 6c3b3cb `Chore: Sync task record + project memory` (exactly the 3 record files), on top of a1d4186, `git status` empty after, no push. Note: first attempt at commit 2 blocked correctly — TASKS.md had no pending changes until the coordinator added the cycle's follow-ups; re-delegated with all 3 files modified.
- architect (DESIGN.md, doc 7/10): ~470-line exact-replica UI spec — 8 sections, 60/60 route-mapping rows, 18 screens with all fixed states (409 stock + rollback, 429 + retry_after, 15-min expired checkout, payment.failed, soft-deleted excluded from all views, OTP register/verify), tokens from verified legacy CSS, per-template media-query table, a11y gaps flagged, SSE per ADR-0003 (id dedupe, 25 s keepalive, Last-Event-ID resume). 8 open questions OQ-1–OQ-8 need user confirmation. Coordinator verification (2026-12-06): 8 sections + owner line intact, 60 numbered rows, fixed-state greps all present; found one doc conflict — DESIGN:177 claimed stock restore on admin DELETE vs API-CONTRACTS:373 explicit no-restore (FR-021 restore belongs to user cancel/verify) → fix delegated to same architect session.
- architect (API-CONTRACTS.md, doc 6/10): 43 endpoint contracts (41 legacy /api routes + health + webhook) with auth/validation/success/error shapes + conventions (error envelope keeps legacy `status` discriminator, 429 + `Retry-After`, CSRF = same-origin Origin/Referer check + SameSite=Lax, webhook HMAC-exempt, idempotency on razorpay_payment_id) + 60/60 route-mapping table. Key contract decisions: server-authoritative money; atomic stock decrement → 409 (legacy clamped to 0); freebies from DB rows `tiers × free_qty_g` (N24 fix, trigger = FREEBIE_TRIGGER_AMOUNT env); `payment.failed` → cancel + stock restore + cart persists (OQ-1); `payment.succeeded` reconstructs from pending-checkout Redis key (F5 fix); admin DELETE = soft delete (`deleted_at`/`deleted_by`, no stock restore); cancel/verify restores stock once; analytics excludes cancelled + soft-deleted (FR-033); SSE per ADR-0003 + `slot` retained, 25 s keepalive; register/verify split (no pre-verify password persistence); reset token stored hashed, no account enumeration. Every endpoint cross-checked line-by-line against legacy main_routes.py + webhook_routes.py.
- architect (DB.md, doc 5/10): 9 tables full column specs + FK/constraint/index tables + legacy→new mapping + migration strategy + seed parity. Key redesigns: OTP table = salted `otp_hash` (no plaintext) + `expires_at` + `attempts`; orders soft delete `deleted_at`/`deleted_by` (FK admins, NO ACTION) — marker is audit trail, all admin views filter `deleted_at IS NULL`; `session_version` real on users AND admins (legacy read `admin.session_version` at main_routes.py:437 with no column — latent AttributeError fixed); Float→`numeric(12,2)` (4 money columns); `CHECK (stock_g >= 0)` on products+free_items + transactional decrement pattern; `order_items.qty_g` exact stock restoration (N25); ON DELETE CASCADE order_items; `orders.timestamp`→`created_at`; 3 redundant legacy indexes dropped; **`free_items.min_trigger_amt` DROPPED** (read-only, uniformly 500.0, engine uses `FREEBIE_TRIGGER_AMOUNT`) — admin UI will show the global trigger instead of a per-item value (surfaced to user); **single fresh Drizzle baseline migration** (no Alembic replay — no live data, schema deliberately differs); rate limits: OTP-verify 5/flow in DB, others Redis TTL; pending-checkout 15-min session in Redis (no 10th table). Legacy schema re-verified against models.py + all 3 Alembic revisions.
- explore Part A: full reads of app/ routes, models, config, mail_service, generate_receipt, gunicorn.conf, render.yaml, requirements.txt, templates/, static/, docs/ → 60 routes, 9 models, 14 findings; report saved at `.agents/tasks/legacy-inventory-part-a.md`.
- explore Part B: config/scripts/migrations/tests/static/deployment + full defect audit of main_routes.py (2076 L) → 30 new findings N1–N30 (6 high: receipt IDOR, per-worker SSE, brute-forceable OTP, plaintext OTP log+DB, oversell, live SendGrid key in scripts); report saved at `.agents/tasks/legacy-inventory-part-b.md`.
- implementer (git setup): init on `main`, remote origin added, `.gitignore` (12 sections incl. `/legacy-fresh-picks/`), 6/6 ACs verified, zero commits, nothing inside legacy touched.
- implementer (static import): 74 files copied `static/` → `public/` byte-identical (0 size mismatches vs pre-copy baseline), `public/ASSETS.md` written (per-dir tables, 17,230,183 bytes total), source unchanged, no commit. Note: VF1001.jpeg==V1013.jpeg and VF1002.jpeg==V1012.jpeg (reused images).
- implementer (commit): 39daed8 `Docs: Fill ARCHITECTURE.md + ADRs 0001-0005` — exactly the 6 files (+316), clean staging, no push; `docs/adr/0000-template.md` already tracked from scaffolding commit (unchanged). Sync pattern adopted: coordinator-owned files (task file, MEMORY.md, TASKS.md) committed via a small `Chore: Sync task record + project memory` commit at each doc cycle.
- architect (doc 4/10 ARCHITECTURE + ADRs): `docs/ARCHITECTURE.md` 152 lines, all 10 headings, src/ layout table; 5 ADRs `docs/adr/0001–0005` (all `proposed` — user sets `accepted` at plan gate): 0001 Drizzle over Prisma, 0002 pdfkit over @react-pdf (DejaVu/fonts in public/fonts), 0003 Redis pub/sub for admin SSE, 0004 session = signed stateless cookie + session_version (over Redis session store), 0005 mailer abstraction (SMTP/Resend, attachments for receipt email). Full obligation→mechanism coverage (14 rows: OrderService recompute + atomic stock, AuthOtp/AuthReset services, WebhookService HMAC+nonce idempotent, CacheService authz-aware, src/lib/config + instrumentation.ts fail-fast, eager/IN-set queries, logger/health/SIGTERM drain, vitest+Playwright stubs-rejected-in-prod). D1–D4/OQ-1–6 carried as marked working assumptions.
- implementer (backfill commits): 6 commits on `main`, 233 files, clean status, no push — 5ac3626 `Chore: scaffolding` (153: agent config + docs templates + adr/0000-template), f2ac731 `Assets: public/` (75), 2cf0e81 `Docs: TECH-STACK`, 0457f48 `Docs: README`, 8c93ff6 `Docs: TASKS+MEMORY`, 03ccd50 `Docs: PRD`. Identity from existing global config (not invented); `legacy-fresh-picks/` confirmed untracked.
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
| docs/TASKS.md | updated (M1 done, M2/M4 in-progress, follow-ups refreshed 2026-12-05) |
| docs/MEMORY.md | updated (kickoff entry; decision lock 2026-12-05) |
| docs/PRD.md + docs/TECH-STACK.md | decision lock committed 2026-12-05 (8e653c3) |
| docs/ARCHITECTURE.md | 2026-12-05 drift sync committed (841bcd4; @types/node 24.19.4) |
| docs/DB.md | 2026-12-05 committed (c4dbd93; 9 tables, 272 lines) |
| docs/API-CONTRACTS.md | 2026-12-05 committed (667241c; 43 contracts, 60/60 mapping) |
| docs/DESIGN.md | 2026-12-06 done, fix + commit in flight (~470 lines, 60/60 mapping, 8 OQs) |

## Handoff notes
- Legacy inventory split into 2 runs (single-session attempt died on output token limit twice; limit since raised). Both DONE: Part A → `.agents/tasks/legacy-inventory-part-a.md` (60 routes, 9 models, F1–F14); Part B → `.agents/tasks/legacy-inventory-part-b.md` (config, scripts, migrations, tests, static 74 files, deployment, N1–N30, 6 high).
- User directive (2026-12-04): work in small logical steps — one small task per delegation, verify between steps, feature by feature. Onboarding docs therefore go one doc per delegation in the locked order.
- Doc 1 (TECH-STACK.md) done; versions are locked there — all later docs/code must match it (no new unverified versions). Missing stack-* refs (redis, razorpay, resend, drizzle) are known gaps: proceed with official docs, mark unverified claims unverified.

## Next step
In flight (architect): DESIGN.md consistency fix (admin DELETE: NO stock restore per API-CONTRACTS:373; FR-021 restore stays on user cancel/verify). Then commit `Docs: Fill DESIGN.md` + sync → ask user on DESIGN.md OQ-1–OQ-8 → SECURITY.md (NFR-003 limits + hashing algorithm call) → DEPLOYMENT.md (`.env.example` incl. FREEBIE_TRIGGER_AMOUNT; Docker compose; health checks) → doc cycle ends (MEMORY.md + TASKS.md are coordinator-maintained through each sync; README planned-markings unmark at first module ship) → then M3: architect migration plan (small feature-sized tasks, own ACs, app runnable after each) → **mandatory user plan-approval pause** (flips ADRs 0001–0005 to accepted) → module-by-module build (implementer → tester → reviewer + security-auditor).

## Decisions and approvals
- 2026-12-04: user approved full migration scope; plan approval pending (user reviews plan).
- 2026-12-04: user approved copying only Razorpay, email-API and SMTP keys from legacy `.env`.
- 2026-12-04: user approved `git init` (branch `main`) + adding remote https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git; NO initial commit yet (first commit after onboarding docs are in place). Push still needs explicit approval.
- 2026-12-04: `legacy-fresh-picks/` stays local-only (untracked) — it goes in `.gitignore`; nested `.git` inside it is never touched.
- 2026-12-04: user approved copying the ENTIRE legacy `static/` dir into the new repo (target: `public/`, structure preserved) + an `ASSETS.md` inventory file documenting contents.
- 2026-12-04 (commit policy, supersedes "NO initial commit yet"): user directed committing in small logical units — each onboarding doc gets its own commit as it completes; backfill commits for work already done (scaffolding, assets, TECH-STACK, README) go in right after the PRD agent finishes. Push/merge still require explicit user approval. Commit style: capitalized type + description (e.g. `Docs: Fill TECH-STACK.md`).
- 2026-12-05 (user, PRD gate): D1–D4 approved (D2 amended: freebie threshold configurable, default ₹500); OQ-1 keep cancel on payment.failed + cart persists; OQ-2 login 5/15 min per account+IP, OTP verify 5/flow, OTP send 3/hr/email; OQ-3 p95 < 300 ms API / < 1 s pages; OQ-4 admin order deletion = soft delete (approved deviation); OQ-5 no key rotation after cutover; OQ-6 delegated to coordinator → Node 24 LTS + TS 6.x (registry-verified pins land in TECH-STACK.md).

## Open questions
- RESOLVED 2026-12-05 (user answered): D1–D4 all approved — D2 with amendment (freebie trigger amount must be configurable, updatable later; current value ₹500). OQ-1: keep cancel on payment.failed; cart must persist. OQ-2: accept proposed rate limits. OQ-3: accept proposed latency (industry standard). OQ-4: soft delete (user-approved deviation from legacy hard-delete parity). OQ-5: no key rotation after cutover. OQ-6: user delegated to coordinator → coordinator decision: Node 24 (active LTS) + TS 6.x latest stable. Rationale: Dockerized deployment is host-agnostic (pinned base image matters, not host platform support); Render and Railway both fully support Docker; change is cheap before any code exists.
- RESOLVED 2026-12-05 (coordinator, per OQ-6 delegation): @types/node 22.20.7 → latest 24.x to match the Node 24 runtime (architect registry-verifies the exact pin at the ARCHITECTURE-sync task).
- RESOLVED 2026-12-06 (user): OQ-4 PRD wording stays AS-IS — user declined the wording fix (the "deviation from legacy hard-delete" framing is kept); soft-delete decision unchanged, no PRD touch required.
- Missing stack-* refs (redis, razorpay, resend, drizzle) — user notified; proceed with official docs meanwhile.

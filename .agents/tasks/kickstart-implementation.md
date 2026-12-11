# Kickstart prompt — Fresh Picks implementation (M1–M16)

Purpose: paste-ready brief for a coding agent to start and execute the approved 16-module implementation completely, step by step. Requested by the user 2026-12-11.
Authoritative detail (per-module scope, files in scope, acceptance criteria, defect map): `.agents/tasks/flask-to-nextjs-migration.md` § Plan. This file is the kickoff wrapper around it.

## The prompt

```
You are the coding agent for the Fresh Picks repo — migrating the legacy Flask grocery app (legacy-fresh-picks/, read-only reference) to Next.js 15 (App Router, TypeScript) + PostgreSQL + Redis. The 16-module implementation plan (M1–M16) is APPROVED (2026-12-07, mandatory plan-approval gate; ADRs 0001–0005 accepted). Your job: execute the implementation completely, step by step, one module at a time, verifying each module before starting the next.

## Phase 0 — Baseline + first push (do this before any implementation)
1. Verify the repo:
   - branch = main and `git status --porcelain` is empty
   - plan-phase closure is in history: `git merge-base --is-ancestor c3beb481ce98106d12c7d027a9edb741677e1e43 HEAD`
   - `git remote -v`: origin = https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git
   If any check fails: STOP and report — do not work around it.
2. FIRST PUSH TO THE REMOTE REPO: `git push origin main` — plain push only (no force, no tags, no history rewrite); "Everything up-to-date" is success.
3. Read `.agents/tasks/flask-to-nextjs-migration.md` in full — its `## Plan` section is the single source of truth (per-module scope, files in scope, acceptance criteria, milestones, defect map). Skim the locked specs: docs/TECH-STACK.md (pinned versions — use exactly these, nothing new or different), docs/PRD.md (decision lock D1–D4, OQ-1–6), docs/SECURITY.md (4 secrets, rate limits, bcrypt cost 12), docs/DB.md (9 tables), docs/API-CONTRACTS.md (43 contracts), docs/DESIGN.md (18 screens), docs/DEPLOYMENT.md (env/compose/image). These docs are the decision record: do not re-litigate them. If code and a spec ever disagree, stop and ask which is right.

## Ground rules
- One module = one dedicated branch (names in the table below). Small logical commits, capitalized type + description (e.g. `Feat(auth): Add OTP login flow`). Never implement directly on `main` — only completed-module merges + records sync land there.
- Per module, strict order:
  1. implement on the module branch
  2. gates green: lint, typecheck, build, unit (integration from M3 onward)
  3. independent test verification (run the full gate suite + module acceptance criteria)
  4. review + security audit (every module — task risk is high)
  5. fix ALL critical/high findings — max 2 fix-and-verify cycles per root cause, then mark Blocked in the task file and stop
  6. merge module branch to main
  7. sync records (task file Context summary/Evidence/Next step + docs/TASKS.md + docs/MEMORY.md) as `Chore: Sync task record + project memory`
- Start module N+1 ONLY after module N is fully green, merged, and records are synced.
- If your environment provides specialist subagents (implementer / tester / reviewer / security-auditor), delegate per module in exactly this order; if you are a single agent, play all roles yourself in this order.
- legacy-fresh-picks/ is a read-only reference and stays untracked/gitignored: never modify, stage, or commit it.
- No secrets in code, tests, logs, or commits; .env.example carries names only. Approved secrets: SESSION_HMAC_SECRET, Razorpay keys, Resend key, SMTP credentials. No new dependencies (bcrypt 6.0.0 is the only approved addition) and no new secrets — anything else: stop and ask.
- Test-only stubs (mailer transport in M4; Razorpay client + webhook signer in M8) must be impossible to enable in production — config fail-fast rejects them, and tests assert that.
- OQ-2 logout copy ("End your current session.") is the ONLY approved copy deviation; OQ-6's 4 accessibility fixes are hard requirements (M1 + M5).
- Production-grade behavior is binding: server-authoritative prices/totals/stock; users access only their own data (foreign id → 404); atomic conditional stock decrement, 409 on conflict (no oversell); signature-verified replay-safe webhooks; NFR-003 rate limits; bcrypt cost 12; HMAC session cookie + session_version invalidation.

## Module sequence (full scope + acceptance criteria in the task file § Plan)
| #  | Module                      | Branch             | Ships (summary)                                                                                                          | Milestone                          |
|----|-----------------------------|--------------------|--------------------------------------------------------------------------------------------------------------------------|------------------------------------|
| M1 | Scaffold                    | feat/scaffold      | Next 15.5.29 + TS 6.0.3 + vitest + eslint 9.39.5; CI lint→typecheck→build→unit; pages `/` + `/presentation` (copy verbatim); 4 a11y fixes (OQ-6); `.env.example` per DEPLOYMENT.md; README dev-markings unmarked | `next dev` runs                    |
| M2 | Config + health + headers   | feat/config-health | fail-fast env validation; instrumentation.ts; `GET /api/health` (200/503); security headers + CSP baseline                                                        | health endpoint green              |
| M3 | DB + migration + seed       | feat/db            | Drizzle 9-table schema (no `min_trigger_amt`; `session_version` on users AND admins; `otp_hash`+salt; `CHECK (stock_g >= 0)`); single fresh baseline migration; idempotent synthetic seed; dev compose (postgres + redis) | DB boots, migrates, seeds          |
| M4 | Mailer                      | feat/mailer        | SMTP + Resend by `MAILER_PROVIDER`; 4 templates; test-only stub transport (prod fail-fast rejects); zero SendGrid                                                | mail service ready                 |
| M5 | Auth (user+admin, OTP)      | feat/auth          | login/logout; register+OTP (6+ digit, salted hash, 5/flow → 429); reset (no enumeration); password change via OTP; HMAC session cookie + `session_version`; Redis-down fallback; NFR-003 limits; server-side page guards; OQ-2 copy; verify bcrypt.compare timing-safety | login + OTP flows work             |
| M6 | Catalog                     | feat/catalog       | shop page; products API (60 s Redis cache); image route with extension/type + traversal checks; admin inventory + stock/price/promo PATCH                        | shop browsable, inventory editable |
| M7 | Cart                        | feat/cart          | cart CRUD; server-authoritative totals; 409 while checkout pending (15-min Redis lock)                                                                            | cart usable                        |
| M8 | Checkout + payments         | feat/checkout      | Razorpay order + 15-min pending session; verify (HMAC + amount cross-check + idempotent); atomic stock decrement → 409 (no oversell); freebies `tiers × free_qty_g`; webhook (raw-body HMAC, ts+nonce replay window, `payment.succeeded` reconstructs from pending key, `payment.failed` two sub-cases); test-only Razorpay stub; confirm Razorpay CSP subdomains | full purchase flow works (stub)    |
| M9 | Orders + cancel + receipts  | feat/orders        | own-orders-only (foreign id → 404); cancel via OTP → stock restored exactly once; pdfkit receipt with owner-or-admin gate; receipt email                          | FULL SHOP USABLE END-TO-END        |
| M10| Admin orders                | feat/admin-orders  | dashboard shell; order list/page-data/active (30 s); status; promote-slot; agent assignment; soft delete, no stock restore                                        | admin manages orders               |
| M11| Admin users                 | feat/admin-users   | list/search/detail, admin-only, no sensitive fields                                                                       | user management usable             |
| M12| Admin analytics + cache     | feat/admin-analytics | analytics (120 s, excludes cancelled + soft-deleted); cache clear                                                         | admin area complete                |
| M13| Realtime SSE                | feat/sse           | `/api/admin/orders/stream` over Redis pub/sub; 25 s keepalive; Last-Event-ID resume + dedupe; logout mid-stream ends stream; integration test needs 2 app replicas   | live toasts across replicas        |
| M14| Docker                      | feat/docker        | multi-stage non-root image (bcrypt prebuilds, no toolchain); final compose (app ×2 + postgres + redis, 3 healthchecks); SIGTERM drain; scripted boot verification (clean clone + `.env` → up → healthy); README docker quickstart unmarked | dockerized app fully runnable      |
| M15| E2E (Playwright)            | feat/e2e           | 3 flows (full purchase with stubs, admin ops, error paths 409/429/401/replay-reject); network allowlist localhost only; NFR-008 latency smoke recorded             | full verification matrix green     |
| M16| Parity + final docs         | docs/parity        | 60/60 parity table finalized in docs/ (2 recorded deviations: /health→/api/health; F14 image checks); README fully unmarked; CHANGELOG; zero open critical/high    | migration complete                 |

## Definition of done (whole implementation)
- lint, typecheck, build, unit, integration, and Playwright E2E all pass.
- `docker compose up` from a clean clone + filled `.env`: app + DB up, migrated, seeded, health check green.
- Production image: multi-stage, non-root, pinned bases, health checks, no secrets, legacy folder excluded.
- Parity table: every legacy route/feature → new equivalent or recorded deviation.
- Zero open critical/high findings (review + security audit).
- Records current: task file, docs/TASKS.md, docs/MEMORY.md.

## Push + reporting
- Keep the remote current: after each module merge, `git push origin main` (plain push; the baseline first push is explicitly requested — 2026-12-11). Never force-push.
- After each module: compact report — Status, Changes, Verified (evidence), Next step. After M16: final report with the full verification matrix.
- On 2 failed fix cycles on the same root cause, or any permission denial: mark Blocked in the task file and stop. Never spin, never work around a denial.
```

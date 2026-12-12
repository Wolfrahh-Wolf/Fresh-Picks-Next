# Tasks

Owner: coordinator. Module-wise index of work; details live in linked task files.

## Module: flask-to-nextjs-migration

| ID | Task | Class | Status | Task file | Updated |
|---|---|---|---|---|---|
| M1 | Legacy inventory (routes, models, flows, integrations, defects) | complex | done | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-04 |
| M2 | Onboarding docs (TECH-STACK → DEPLOYMENT, serial) | complex | in-progress | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-05 |
| M3 | Migration plan: modules → submodules → tasks w/ acceptance criteria | complex | planned | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-05 |
| M4 | User plan approval + legacy-drop decisions | complex | done | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-12 |
| M5 | Auth (user + admin, OTP) — full flow, pages, rate-limiting, profile | complex | in-progress | .agents/tasks/module-5-auth.md | 2026-12-12 |

## Backlog
- Migration implementation modules: M6 catalog, M7 cart, M8 checkout+payments+webhooks, M9 orders+cancel+receipts, M10 admin orders, M11 admin users, M12 admin analytics+cache, M13 realtime SSE, M14 Docker, M15 E2E, M16 parity+final docs.

## Module: infrastructure

| ID | Task | Class | Status | Task file | Updated |
|---|---|---|---|---|---|
| INFRA-001 | Fix deprecated dependencies and CI to deployment standards | complex | done | .agents/tasks/fix-deprecated-dependencies-ci.md | 2026-12-12 |
| INFRA-002 | Upgrade Next.js 15.x → 16.x to fix postcss vulnerabilities | complex | done | .agents/tasks/upgrade-nextjs-to-16.md | 2026-12-12 |

## Follow-ups
- Push to https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git needs explicit user approval (no pushes so far).
- Missing stack-* skill refs: stack-redis, stack-razorpay, stack-resend, stack-drizzle (user notified; proceed with official docs).
- M4: drops + open questions answered by user 2026-12-05; ADRs 0001–0005 flip to `accepted` only at the M3 plan gate.
- Wording sync (next TECH-STACK/PRD touch): "maps 1:1 off the legacy Alembic history" now means table-level re-expression, not revision replay (DB.md decision: single fresh baseline migration).
- OQ-4 PRD wording: RESOLVED 2026-12-06 — user declined the fix; PRD framing stays as-is (soft-delete decision unchanged).
- Doc cycle: **10/10 docs COMPLETE (2026-12-06)** — SECURITY.md (bcrypt cost 12 per user decision; SESSION_HMAC_SECRET approved; NFR-003 limits; 9 defect rows) + DEPLOYMENT.md (`.env.example` spec, compose, multi-stage non-root image, CI, rollback, health) filled; TECH-STACK.md bcrypt 6.0.0 pin; DB.md L163 fixed; all 8 DESIGN OQs resolved. Commit run DONE (2026-12-07: 0886e57→1bc2d6b, 6 commits on 964f2b3, no push). 10/10 verification pass **DONE 2026-12-07** (existence + cross-doc consistency, all checks passed). M3 plan delivered + **APPROVED by user 2026-12-07 at the mandatory plan-approval gate** (16 modules M1–M16; ADRs 0001–0005 → accepted). **Plan phase COMPLETE 2026-12-07** — ADR acceptance (102b28f) + records sync (8fb3570) committed and **pushed to origin** (first push; local = remote = 8fb3570, tree clean). **Implementation NOT started per user directive** — M1 `feat/scaffold` waits for the user's explicit go-ahead.

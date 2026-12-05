# Tasks

Owner: coordinator. Module-wise index of work; details live in linked task files.

## Module: flask-to-nextjs-migration

| ID | Task | Class | Status | Task file | Updated |
|---|---|---|---|---|---|
| M1 | Legacy inventory (routes, models, flows, integrations, defects) | complex | done | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-04 |
| M2 | Onboarding docs (TECH-STACK → DEPLOYMENT, serial) | complex | in-progress | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-05 |
| M3 | Migration plan: modules → submodules → tasks w/ acceptance criteria | complex | planned | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-05 |
| M4 | User plan approval + legacy-drop decisions | complex | in-progress | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-05 |

## Backlog
- Migration implementation modules: TBD after M3 plan is approved (expected: foundation, DB/migrations, auth, catalog, cart, checkout+payments, orders/receipts, admin, realtime SSE, email, Docker/delivery, E2E, parity).

## Follow-ups
- Push to https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git needs explicit user approval (no pushes so far).
- Missing stack-* skill refs: stack-redis, stack-razorpay, stack-resend, stack-drizzle (user notified; proceed with official docs).
- M4: drops + open questions answered by user 2026-12-05; ADRs 0001–0005 flip to `accepted` only at the M3 plan gate.
- Wording sync (next TECH-STACK/PRD touch): "maps 1:1 off the legacy Alembic history" now means table-level re-expression, not revision replay (DB.md decision: single fresh baseline migration).
- PRD wording fix (after user hold lifts, next PRD touch): OQ-4 "deviation from legacy hard-delete" framing is inaccurate — legacy never hard-deletes (API-CONTRACTS architect verified against code); correct the description, soft-delete decision unchanged.
- Doc cycle paused after API-CONTRACTS.md commit (user hold 2026-12-05): DESIGN.md, SECURITY.md, DEPLOYMENT.md pending user go-ahead.

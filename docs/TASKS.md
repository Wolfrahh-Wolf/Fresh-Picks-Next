# Tasks

Owner: coordinator. Module-wise index of work; details live in linked task files.

## Module: flask-to-nextjs-migration

| ID | Task | Class | Status | Task file | Updated |
|---|---|---|---|---|---|
| M1 | Legacy inventory (routes, models, flows, integrations, defects) | complex | in-progress | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-04 |
| M2 | Onboarding docs (TECH-STACK → DEPLOYMENT, serial) | complex | planned | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-04 |
| M3 | Migration plan: modules → submodules → tasks w/ acceptance criteria | complex | planned | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-04 |
| M4 | User plan approval + legacy-drop decisions | complex | planned | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-04 |

## Backlog
- Migration implementation modules: TBD after M3 plan is approved (expected: foundation, DB/migrations, auth, catalog, cart, checkout+payments, orders/receipts, admin, realtime SSE, email, Docker/delivery, E2E, parity).

## Follow-ups
- git init + remote (https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git) pending user approval.
- Decide whether `legacy-fresh-picks/` is committed as regular files or kept untracked.

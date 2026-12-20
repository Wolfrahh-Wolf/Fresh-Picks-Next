# Fresh Picks

Grocery e-commerce: storefront + cart + Razorpay checkout, OTP-based auth, email and PDF receipts, and an admin portal with live order updates.

Fresh Picks is being migrated from **Flask** to **Next.js (App Router) + TypeScript + PostgreSQL + Redis**, delivered via Docker.

## Status

- Migration is **in progress** — modules M1–M6 and M8 code complete (M9 planned). The repo holds project docs, agent setup, imported static assets, the legacy reference, and the new app source.
- The module-by-module migration plan is **approved** (see [docs/TASKS.md](docs/TASKS.md) for completed work).
- The legacy Flask app lives in `legacy-fresh-picks/` as a **read-only behaviour reference**: it is untracked (gitignored), never modified, and not part of the new app or its Docker image.

## Stack

Locked, registry-verified versions live in [docs/TECH-STACK.md](docs/TECH-STACK.md). Summary:

- **Framework:** Next.js 16.5.1 (App Router) + React 19.3.0 + TypeScript 6.0.3 on Node.js 24
- **Database:** PostgreSQL 16 (`postgres:16.16-alpine`) with Drizzle ORM 0.45.4 + drizzle-kit 0.31.11 on postgres.js 4.2.0
- **Cache + pub/sub:** Redis 7 (`redis:7.4-alpine`) via ioredis 6.1.1
- **Payments:** Razorpay 2.9.8
- **Mail:** Resend 6.41.0 + nodemailer 10.6.3 (provider chosen by env var)
- **PDF receipts:** pdfkit 0.21.0
- **UI:** Bootstrap 5.3.2
- **Testing & lint:** vitest 5.2.0-beta.2 (unit + integration) + Playwright 1.65.2 (E2E); eslint 10.17.0

## Quickstart

Once the app is built, a clean clone plus a filled `.env` is all that is needed:

1. **Prerequisites:** Docker + Docker Compose (all-in-one path); Node.js 24 LTS for local development.
2. Clone the repository.
3. Copy `.env.example` to `.env` and fill in the values — the example file lists variable **names only, never values**.
4. `docker compose up` — starts the app + PostgreSQL + Redis, runs migrations, seeds the database, and runs automated health checks.
5. Open the app at `http://localhost:3000` and the admin portal at `http://localhost:3000/admin/dashboard`.

For local (non-Docker) development, apply the schema and seed manually from a repo checkout with dev dependencies: `npm run db:migrate` (applies committed drizzle migrations; idempotent) then `npm run db:seed`. Schema changes are generated, not hand-written — edit `src/db/schema.ts`, then `npm run db:generate`. Full workflow in [docs/DB.md](docs/DB.md) (Migration workflow) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) (Database migrations).

M5 (auth) is complete; the app supports OTP-based login/logout, registration, password reset, and profile management.

## Repo layout

| Path | Description |
|---|---|
| `public/` | 74 imported legacy static assets (images, CSS, JS, fonts) — inventory in `public/ASSETS.md` |
| `docs/` | Project specs: stack, PRD, architecture, database, API contracts, design, security, deployment |
| `.agents/` | Agent setup and task records (incl. the two legacy inventory reports) |
| `legacy-fresh-picks/` | Untracked, read-only legacy Flask reference — not part of the new app |
| `src/` | New app source; layout defined in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |

## Development

| Task | Command | Status |
|---|---|---|
| Install dependencies | `npm install` | done |
| Dev server | `npm run dev` | done |
| Production build | `npm run build` | done |
| Lint | `npm run lint` | done |
| Type check | `npm run typecheck` | done |
| Unit + integration tests | `npm test` (vitest) | done |
| E2E tests | `npx playwright test` | done |
| Generate migrations | `npm run db:generate` | done |
| Apply migrations | `npm run db:migrate` | done |
| Seed database | `npm run db:seed` | done |

## Docs map

| Doc | Contents |
|---|---|
| [TECH-STACK.md](docs/TECH-STACK.md) | Locked stack versions — filled |
| [PRD.md](docs/PRD.md) | Product requirements — draft |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System architecture + ADRs — draft |
| [DB.md](docs/DB.md) | Data model — draft |
| [API-CONTRACTS.md](docs/API-CONTRACTS.md) | API contracts — draft |
| [DESIGN.md](docs/DESIGN.md) | UI/UX design — draft |
| [SECURITY.md](docs/SECURITY.md) | Security model & rules — draft |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Deployment & release — draft |
| [TASKS.md](docs/TASKS.md) | Module-wise task index |
| [MEMORY.md](docs/MEMORY.md) | Durable project memory |

## Notes

- **No secrets in this repo.** `.env.example` will hold variable names only; actual values live in `.env`, which is gitignored.
- `legacy-fresh-picks/` is **untracked by design** (see `.gitignore`) so the legacy app never enters the new repository, Docker image, or test suite.

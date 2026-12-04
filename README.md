# Fresh Picks

Grocery e-commerce: storefront + cart + Razorpay checkout, OTP-based auth, email and PDF receipts, and an admin portal with live order updates.

Fresh Picks is being migrated from **Flask** to **Next.js (App Router) + TypeScript + PostgreSQL + Redis**, delivered via Docker.

## Status

- Migration is **in progress** — the new app does not exist yet. The repo currently holds project docs, agent setup, imported static assets, and the legacy reference.
- The module-by-module migration plan is **pending user approval** (see [docs/TASKS.md](docs/TASKS.md) and the task file `.agents/tasks/flask-to-nextjs-migration.md`).
- The legacy Flask app lives in `legacy-fresh-picks/` as a **read-only behaviour reference**: it is untracked (gitignored), never modified, and not part of the new app or its Docker image.

## Stack

Locked, registry-verified versions live in [docs/TECH-STACK.md](docs/TECH-STACK.md). Summary:

- **Framework:** Next.js 15.5.29 (App Router) + React 19.3.0 + TypeScript 5.9.3 on Node.js 22 (22.23.5)
- **Database:** PostgreSQL 16 (`postgres:16.16-alpine`) with Drizzle ORM 0.45.4 + drizzle-kit 0.31.11 on postgres.js 4.2.0
- **Cache + pub/sub:** Redis 7 (`redis:7.4-alpine`) via ioredis 6.1.1
- **Payments:** Razorpay 2.9.8
- **Mail:** Resend 6.41.0 + nodemailer 10.6.3 (provider chosen by env var)
- **PDF receipts:** pdfkit 0.21.0
- **UI:** Bootstrap 5.3.2
- **Testing & lint:** vitest 5.1.2 (unit + integration) + Playwright 1.65.2 (E2E); eslint 9.39.5

## Quickstart

**Target state — planned until implementation lands.** Once the app is built, a clean clone plus a filled `.env` is all that is needed:

1. **Prerequisites:** Docker + Docker Compose (all-in-one path); Node.js 22 LTS for local development.
2. Clone the repository.
3. Copy `.env.example` to `.env` and fill in the values — the example file lists variable **names only, never values**.
4. `docker compose up` — starts the app + PostgreSQL + Redis, runs migrations, seeds the database, and runs automated health checks.
5. Open the app at `http://localhost:3000` and the admin portal at `http://localhost:3000/admin/dashboard` (URLs are placeholders until the app exists).

Until the migration is complete, nothing in the new app can be run.

## Repo layout

| Path | Description |
|---|---|
| `public/` | 74 imported legacy static assets (images, CSS, JS, fonts) — inventory in `public/ASSETS.md` |
| `docs/` | Project specs: stack, PRD, architecture, database, API contracts, design, security, deployment |
| `.agents/` | Agent setup and task records (incl. the two legacy inventory reports) |
| `legacy-fresh-picks/` | Untracked, read-only legacy Flask reference — not part of the new app |
| `src/` (**planned**) | New app source; layout to be defined in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |

## Development

Planned commands — each is **planned** until the corresponding tooling exists in the new app:

| Task | Command | Status |
|---|---|---|
| Install dependencies | `npm install` | planned |
| Dev server | `npm run dev` | planned |
| Production build | `npm run build` | planned |
| Lint | `npm run lint` | planned |
| Type check | `npm run typecheck` | planned |
| Unit + integration tests | `npm test` (vitest) | planned |
| E2E tests | `npx playwright test` | planned |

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

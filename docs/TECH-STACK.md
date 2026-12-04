# Tech Stack

Owner: architect (bootstrapped on onboarding).

## Runtime & Frameworks

| Layer | Technology | Locked Version | Source |
|---|---|---|---|
| Language / Runtime | Node.js LTS | 22.23.5 | planned (Dockerfile, `.nvmrc`) |
| Framework (full-stack) | Next.js (App Router) | 15.5.29 | planned (package.json) |
| UI library | React + react-dom | 19.3.0 | planned (package.json) |
| Language | TypeScript | 5.9.3 | planned (package.json) |
| Type definitions | @types/react / @types/react-dom / @types/node | 19.3.3 / 19.3.0 / 22.20.7 | planned (package.json) |
| Database | PostgreSQL (image `postgres:16.16-alpine`) | 16.16 | planned (compose) |
| ORM + migrations | drizzle-orm + drizzle-kit | 0.45.4 / 0.31.11 | planned (package.json) |
| DB driver | postgres (postgres.js) | 4.2.0 | planned (package.json) |
| Cache + pub/sub | Redis (image `redis:7.4-alpine`) | 7.4 | planned (compose) |
| Redis client | ioredis | 6.1.1 | planned (package.json) |
| Payments | Razorpay Node SDK | 2.9.8 | planned (package.json) |
| Email | Resend Node SDK + nodemailer (SMTP fallback) | 6.41.0 / 10.6.3 | planned (package.json) |
| PDF receipts | pdfkit (embeds DejaVu TTF via fontkit) | 0.21.0 | planned (package.json) |
| Styling | Bootstrap + bootstrap-icons | 5.3.2 / 1.11.3 | planned (package.json) |
| Testing | vitest (unit + integration) + @playwright/test (E2E) | 5.1.2 / 1.65.2 | planned (package.json) |
| Lint | eslint + eslint-config-next | 9.39.5 / 15.5.29 | planned (package.json) |
| Container base | node (multi-stage build, non-root runtime) | 22.23.5-alpine | planned (Dockerfile) |

Notes:

- **ORM choice: Drizzle** over Prisma 8 — TypeScript-first schema (no codegen skew), no native engine binary (simpler multi-stage non-root Docker image), SQL-like builder supports the transactional stock-check that fixes legacy defect N9, and the built-in migrator (`drizzle-orm/migrator` + `__drizzle_migrations`) maps 1:1 off the legacy Alembic migration history. Prisma 8 (pure TS) was compared but is mid-major-transition; Drizzle is the simpler, more stable fit. Formal ADR to be recorded in the `docs/ARCHITECTURE.md` step.
- **eslint pinned to 9.39.5** (latest 9.x) because `eslint-config-next@15.5.29` peer-declares `eslint ^7.23.0 || ^8.0.0 || ^9.0.0`; ESLint 10.x is not permitted by the Next 15 config.
- **Next.js locked to the 15.x line** per approved scope (current overall stable is 16.5.0; 16.x is out of scope). `next@15.5.29` engines: `^18.18.0 || ^19.8.0 || >=20.0.0` — Node 22.23.5 satisfies this.
- **ioredis 6.x uses RESP3 by default.** If a command must keep legacy RESP2 reply shapes (`hgetall`, `zrange WITHSCORES`, `xrange`, `keys`, `type`), construct the client with `protocol: 2`.
- **TypeScript pinned to 5.9.3** (latest of the approved 5.x line); the latest stable overall is 6.0.3 — see open questions.
- **Node 22 is in maintenance mode as of Dec 2026** (active LTS is Node 24); Node 22 was explicitly approved — see open questions.
- **pdfkit 0.21.0** chosen over `@react-pdf/renderer` 4.9.2 (which itself bundles pdfkit 0.21.0): a lighter streaming API with no React-runtime coupling inside route handlers. ADR deferred to the `docs/ARCHITECTURE.md` step.
- **Mailer is env-var driven:** local SMTP via nodemailer, Resend in the cloud; the dead legacy SendGrid integration is dropped.
- **Bootstrap 5.3.2 / bootstrap-icons 1.11.3** carried over at legacy parity for the dark theme; the theme decision belongs to `docs/DESIGN.md`.

## Missing `stack-*` Skill References

List any technology above that lacks a `stack-*.md` reference in RelayCrew so it can be added to the framework:

- [ ] `stack-redis` — needed for ioredis 6.x usage: response caching + shared pub/sub (replaces legacy per-worker SSE for admin live updates)
- [ ] `stack-razorpay` — needed for Razorpay order creation, webhook handling, and payment signature verification patterns
- [ ] `stack-resend` — needed for transactional email sending via the Resend Node SDK
- [ ] `stack-drizzle` — needed for Drizzle schema definitions, drizzle-kit migrations, and query-builder patterns

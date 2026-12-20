# Tech Stack

Owner: architect (bootstrapped on onboarding).

## Runtime & Frameworks

| Layer | Technology | Locked Version | Source |
|---|---|---|---|
| Language / Runtime | Node.js 24 LTS (active LTS) | 24.23.0 | planned (Dockerfile, `.nvmrc`) |
| Framework (full-stack) | Next.js (App Router) | 16.5.1 | planned (package.json) |
| UI library | React + react-dom | 19.3.0 | planned (package.json) |
| Language | TypeScript | 6.0.3 | planned (package.json) |
| Type definitions | @types/react / @types/react-dom / @types/node | 19.3.3 / 19.3.0 / 24.19.4 | planned (package.json) |
| Database | PostgreSQL (image `postgres:16.16-alpine`) | 16.16 | planned (compose) |
| ORM + migrations | drizzle-orm + drizzle-kit | 0.45.4 / 0.31.11 | planned (package.json) |
| DB driver | postgres (postgres.js) | 4.2.0 | planned (package.json) |
| Cache + pub/sub | Redis (image `redis:7.4-alpine`) | 7.4 | planned (compose) |
| Redis client | ioredis | 6.1.1 | planned (package.json) |
| Payments | Razorpay Node SDK | 2.9.8 | planned (package.json) |
| Password hashing | bcrypt (NAPI addon, prebuilt binaries — see notes) | 6.0.0 | planned (package.json) |
| Email | Resend Node SDK + nodemailer (SMTP fallback) | 6.41.0 / 10.6.3 | planned (package.json) |
| PDF receipts | pdfkit (embeds DejaVu TTF via fontkit) | 0.21.0 | planned (package.json) |
| Styling | Bootstrap + bootstrap-icons | 5.3.2 / 1.11.3 | planned (package.json) |
| Testing | vitest (unit + integration) + @playwright/test (E2E) | 5.2.0-beta.2 / 1.65.2 | planned (package.json) |
| Lint | eslint + eslint-config-next | 10.17.0 / 16.5.1 | planned (package.json) |
| Container base | node (multi-stage build, non-root runtime) | node:24-alpine | planned (Dockerfile) |

Notes:

- **ORM choice: Drizzle** over Prisma 8 — TypeScript-first schema (no codegen skew), no native engine binary (simpler multi-stage non-root Docker image), SQL-like builder supports the transactional stock-check that fixes legacy defect N9, and the built-in migrator (`drizzle-orm/migrator` + `__drizzle_migrations`) maps 1:1 off the legacy Alembic migration history. Prisma 8 (pure TS) was compared but is mid-major-transition; Drizzle is the simpler, more stable fit. Formal ADR to be recorded in the `docs/ARCHITECTURE.md` step.
- **drizzle-kit pinned to 0.31.11** (was `1.0.0-rc.6`); drizzle-orm unchanged at 0.45.4. User version policy: the latest **stable** supported by GitHub Actions / Vercel / Render / Railway — the npm `latest` dist-tag resolves to 0.31.11 (verified against registry.npmjs.org 2026-12-20); 1.0.0 remains a release-candidate line. The rc.6 pin broke `db:generate` against drizzle-orm 0.45.4 (`cockroach-core` subpath-resolution bug). Aligned on the `fix/test-failures-next16-compat` branch (2026-12-20); the generated-migration workflow is documented in `docs/DB.md` (Migration workflow).
- **eslint pinned to 10.17.0** (latest 10.x); eslint-config-next@16.5.1 peer-declares `eslint ^9.0.0 || ^10.0.0`; flat config uses eslint-config-next/core-web-vitals spread with @eslint/js.
- **Next.js upgraded to 16.5.1 (was 15.5.29) per ADR 0006 to resolve postcss vulnerabilities. Next.js 16.5.1 engines: >=20.9.0 — Node 24.23.0 satisfies this.
- **ioredis 6.x uses RESP3 by default.** If a command must keep legacy RESP2 reply shapes (`hgetall`, `zrange WITHSCORES`, `xrange`, `keys`, `type`), construct the client with `protocol: 2`.
- **TypeScript pinned to 6.0.3** — the latest stable of the approved 6.x line (user-approved 2026-12-05, OQ-6; choice delegated to the coordinator). Registry check 2026-12-05: the npm `latest` dist-tag is 7.0.2 (7.x is out of scope); 6.0.3 is the highest published non-prerelease 6.x (6.0.4 and 6.1.0 do not exist on the registry).
- **Node 24 is the active LTS line** (Node 22 entered maintenance mode in Dec 2026). Pinned to 24.23.0 (user-approved 2026-12-05, OQ-6; choice delegated to the coordinator): the deployment is Dockerized, so the pinned `node:24-alpine` base image is what matters, not host-platform support; Render and Railway both fully support Docker images. 24.23.0 is the latest v24.x per nodejs.org (2026-12-05) and the alpine tag is verified on Docker Hub.
- **@types/node pinned to 24.19.4** — the latest stable 24.x on the npm registry (verified 2026-12-05: semver range `24` resolves to 24.19.4; the `latest` dist-tag is 26.6.11, which tracks Node 26 and is out of scope), matching the Node 24.23.0 runtime locked under OQ-6. Supersedes the earlier 22.20.7 pin, which matched the pre-decision Node 22 runtime.
- **pdfkit 0.21.0** chosen over `@react-pdf/renderer` 4.9.2 (which itself bundles pdfkit 0.21.0): a lighter streaming API with no React-runtime coupling inside route handlers. ADR deferred to the `docs/ARCHITECTURE.md` step.
- **Mailer is env-var driven:** local SMTP via nodemailer, Resend in the cloud; the dead legacy SendGrid integration is dropped.
- **Bootstrap 5.3.2 / bootstrap-icons 1.11.3** carried over at legacy parity for the dark theme; the theme decision belongs to `docs/DESIGN.md`.
- **bcrypt pinned to 6.0.0** — the npm `latest` dist-tag (verified against registry.npmjs.org 2026-12-06); the FR-007 password-hashing library, user-approved 2026-12-06 (OQ-SEC-1 resolved). bcrypt 6.x is a **NAPI native addon, not pure JS**: the tarball ships prebuilt NAPI binaries in `prebuilds/` (built with `prebuildify --napi --tag-libc`, libc-tagged — `prebuilds/linux-x64/` contains both `bcrypt.glibc.node` and `bcrypt.musl.node`, verified 2026-12-06). Install uses `node-gyp-build`, which selects the matching prebuild, so the pinned `node:24-alpine` (musl) base needs **no compile toolchain** in the Docker build. If a target ever lacks a prebuild, install falls back to compiling (needs `python3`, `make`, `g++` in the deps stage) — not expected for the locked base image.

## Missing `stack-*` Skill References

List any technology above that lacks a `stack-*.md` reference in RelayCrew so it can be added to the framework:

- [ ] `stack-redis` — needed for ioredis 6.x usage: response caching + shared pub/sub (replaces legacy per-worker SSE for admin live updates)
- [ ] `stack-razorpay` — needed for Razorpay order creation, webhook handling, and payment signature verification patterns
- [ ] `stack-resend` — needed for transactional email sending via the Resend Node SDK
- [ ] `stack-drizzle` — needed for Drizzle schema definitions, drizzle-kit migrations, and query-builder patterns

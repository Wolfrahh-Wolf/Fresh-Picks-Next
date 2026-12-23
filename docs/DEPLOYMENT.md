# Deployment

Owner: architect / implementer. Status: draft

## Environments

- **Dev:** `docker compose up` on the host — `app` + `db` (PostgreSQL 16) + `redis` (Redis 7) as containers, driven by the reference compose file below.
- **Prod:** the same multi-stage Docker image, host-agnostic (Dockerized end-state per the user's OQ-6 decision — Render, Railway, or any Docker host; no host-specific configuration).
- **`legacy-fresh-picks/` is never shipped:** excluded from the Docker image (`.dockerignore`) and from the test suite — a read-only behaviour reference only (PRD).

### Environment variables (`.env.example` spec)

The `.env.example` file (landed in module 1 by the implementer — this doc specifies its content; the file itself is not created during the docs phase) is normative: it lists **every** variable name the app reads, with names only and empty example values — **values are never committed** (NFR-012; closes legacy N11/N12 per ARCHITECTURE). `.env` is gitignored; the repository ships no `.env`.

```bash
# --- Postgres (db container / external instance) ---
POSTGRES_HOST=db                 # compose service name (dev) / host (prod)
POSTGRES_PORT=5432
POSTGRES_USER=freshpicks         # least-privilege app user (ARCHITECTURE)
POSTGRES_DB=freshpicks
POSTGRES_PASSWORD=               # secret — never commit

# --- Redis ---
REDIS_URL=redis://redis:6379     # compose service name (dev) / host (prod)

# --- Sessions (SECURITY.md) ---
SESSION_HMAC_SECRET=             # secret — 32 random hex bytes (user-approved 4th secret, OQ-SEC-2 resolved 2026-12-06); rotating it forces every session to re-login
SESSION_TTL_HOURS=4              # absolute session expiry in hours, default 4

# --- Business config ---
FREEBIE_TRIGGER_AMOUNT=500       # freebie trigger amount (FR-018), default 500

# --- Mail (FR-035 — provider selected at runtime; an unsupported value fails boot naming the variable) ---
MAILER_PROVIDER=smtp             # smtp | resend
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=                       # secret — never commit
SMTP_FROM=
RESEND_API_KEY=                  # secret — never commit (used when MAILER_PROVIDER=resend)

# --- Razorpay (copied from the legacy .env at cutover; not rotated afterwards — user lock, OQ-5) ---
RAZORPAY_KEY_ID=                 # public key id (test/live)
RAZORPAY_KEY_SECRET=             # secret — never commit
RAZORPAY_WEBHOOK_SECRET=         # secret — never commit
WEBHOOK_REPLAY_WINDOW_SECONDS=300 # optional — webhook `ts` replay window, default 300 (SECURITY.md)

# --- App ---
APP_URL=http://localhost:3000    # base URL used to build reset/receipt links (https://… in prod); no fixed convention existed in the locked docs, so this name is defined here
```

Rules:

- Only the **3 legacy key groups (Razorpay, Resend, SMTP) + `SESSION_HMAC_SECRET`** may be copied from the legacy `.env` (user lock); no other value carries over.
- **No key rotation after cutover** (user lock, OQ-5) — the legacy Razorpay/Resend/SMTP keys keep working as-is.
- Missing or unknown values **fail boot naming the variable** (NFR-004; ARCHITECTURE config integrity).

### Stub flags — dev/E2E only, never production

- **`RAZORPAY_STUB`** (optional, default OFF; documented in `.env.example`): set to exactly `true` (lowercase) — per-session shell export — to activate the Razorpay test stub under `next dev`: no real Razorpay API calls, orders get `test_order_*` ids. Unset or any other value (`false`/`TRUE`/`1`/…) uses the real SDK path (fail-closed). Production builds **structurally disable** the stub: `next build` bakes `NODE_ENV="production"`, the stub branch is compiled out, and it is unreachable under any deployment env even if the flag is set. **Never set this flag in production.**
- **`MAILER_PROVIDER=stub`** (dev recipe; no new flag — the provider read already survives compilation): activates the console-logging mailer stub under `next dev`. A production build bakes `NODE_ENV="production"` → the `sendEmail` guard keeps its fatal throw and the stub send is unreachable; a production deployment with `MAILER_PROVIDER=stub` fails loudly (FATAL) on every send. **Never set in production** — use `smtp` or `resend`.

## Build & CI/CD Pipeline

### Dockerfile (multi-stage)

- Two stages, all on the standard `node:24-alpine` image (TECH-STACK): **builder → runner** (ARCHITECTURE: multi-stage, non-root runtime).
  1. `builder`: `npm ci --ignore-scripts` against the lockfile, then `next build` with `output: "standalone"`.
  2. `runner`: copies the standalone bundle + `public/` + `.next/static`; runs as a **non-root** user (`nextjs`).
- **No secrets are baked into the image** — all secrets are runtime env only (`env_file` / host env); no `.env` ever enters a layer.
- **bcrypt build implication:** bcrypt 6.0.0 is a NAPI native addon with prebuilt binaries in its tarball (`prebuilds/`, libc-tagged — `prebuilds/linux-x64/` contains both `bcrypt.glibc.node` and `bcrypt.musl.node`). `node-gyp-build` selects the musl prebuild on `node:24-alpine` → **no compile toolchain needed in the Docker build**. If a target ever lacks a prebuild, install falls back to compiling (needs `python3`, `make`, `g++` in the deps stage) — not expected for the locked base image.
- `legacy-fresh-picks/` is excluded via `.dockerignore` — never in the image, never in tests.
- **Build command:** `docker build -t fp:<short-sha> .`
- **Run command:** `docker run -p 3000:3000 --env-file .env fp:<short-sha>`

### Compose (reference: dev, and prod baseline)

```yaml
services:
  db:
    image: postgres:16.16-alpine        # pinned (TECH-STACK)
    environment:
      POSTGRES_USER: freshpicks
      POSTGRES_DB: freshpicks
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - pgdata:/var/lib/postgresql/data  # named volume for data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U freshpicks -d freshpicks"]
      interval: 5s
      timeout: 3s
      retries: 10

  redis:
    image: redis:7.4-alpine             # pinned (TECH-STACK)
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10

  app:
    build: .
    env_file: .env                      # runtime env only — never baked in
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_healthy
    ports: ["3000:3000"]
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/api/health"]
      interval: 10s
      timeout: 5s
      retries: 12
      start_period: 30s

volumes:
  pgdata:
```

Boot flow inside the app container (ARCHITECTURE startup): the entrypoint starts the Next standalone server; the `instrumentation.ts` `register()` hook then builds + validates config (fail-fast, naming the variable), connects the pools, **applies drizzle migrations** (`drizzle-orm/migrator` into `__drizzle_migrations`), **seeds synthetic data if the DB is empty**, and only then does the server accept traffic. Shutdown: SIGTERM → stop accepting → drain within 10–30 s → close pools.

### Database migrations

Schema changes are generated, not hand-written: edit `src/db/schema.ts`, then `npm run db:generate` (drizzle-kit diffs the schema and writes `<idx>_<tag>.sql` + journal + snapshot under `src/db/migrations/`). Full workflow and file layout in `docs/DB.md` (Migration workflow).

**Fresh / production environments** must have the schema applied before the app serves traffic (or alongside the first deploy of a new environment):

```bash
npm run db:migrate   # applies journal entries in order; idempotent — applied migrations are tracked in drizzle.__drizzle_migrations
```

- Run it from a repo checkout with dev dependencies (CI job or ops shell): the runtime Docker image is standalone-only and does not carry drizzle-kit.
- `drizzle.config.ts` derives the connection URL from the same `POSTGRES_*` variables the app reads (preferring `DATABASE_URL` when set) via `process.loadEnvFile()` — **no separate `DATABASE_URL` secret is required**; `.env.example` is unchanged.
- The legacy hand-written `src/db/migrations/0001_baseline.sql` is outside the drizzle journal — `db:migrate` never applies it (history only).
- A fresh database starts empty: after `db:migrate`, seed synthetic data with `npm run db:seed` (`docs/DB.md`, Seed parity).

### CI/CD pipeline

- Stages: `lint` → `typecheck` → `build` → unit (vitest) → integration (vitest against a dedicated test Postgres) → E2E (Playwright) — the PRD verification matrix (G5, C5, NFR-011).
- **Zero live external services:** Razorpay and mail run behind interfaces whose stubs exist only in test configuration and are **rejected at production startup** (NFR-011 / ADR-0005).
- The pipeline skeleton is implemented during the build phase — this doc specifies it, the implementer builds it.

## Release & Rollback Procedure

- **Image tags:** per commit/PR, `fp:<short-sha>` (e.g. `fp:a1b2c3d`); the deployed tag is recorded per release.
- **Deploy:** push/publish happens **only with explicit user approval** (AGENTS.md approval gate) — nothing deploys automatically.
- **Rollback:** redeploy the previous tag. The DB baseline is **forward-only**: the new database is freshly seeded with synthetic data (no live production data), so rollback never needs down-migrations.
- **Backups & RPO/RTO (delegated by ARCHITECTURE):** Postgres data lives on the named volume `pgdata`. Prod: nightly `pg_dump` (or volume snapshot) copied off-host; **RPO ≤ 24 h, RTO < 1 h**. Restore = fresh volume + apply dump + forward migrations (idempotent). Dev: none required.

## Health Checks & Monitoring

- **`GET /api/health`** (ARCHITECTURE, NFR-006): liveness (process) + readiness — Postgres `SELECT 1` and Redis `PING`; **503 when unready**. This is the endpoint the Docker/compose healthchecks probe.
- **Automated boot verification (PRD end-state criterion):** from a clean clone + filled `.env`, `docker compose up` ⇒ all three containers healthy: migrations applied, DB seeded with synthetic data, `/api/health` green. This check runs in CI against the built image and gates the Docker end-state acceptance.
- **Monitoring:** structured JSON logs with `request_id` (NFR-005/007); log fields are allow-listed — **no PII, no secrets, no OTP codes/hashes, no token values** (SECURITY.md § Data Classification). Container-level signals: compose health status, `/api/health` 503s, error logs. Alerting thresholds are host-specific and out of scope for this doc.

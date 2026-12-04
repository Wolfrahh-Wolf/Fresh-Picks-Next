# Architecture

Owner: architect. Status: draft

Requirements: `docs/PRD.md` (37 FRs, 12 NFRs). Locked versions: `docs/TECH-STACK.md`. Legacy behaviour reference: `.agents/tasks/legacy-inventory-part-a.md` (F1–F14), `-part-b.md` (N1–N30). System-level detail lives in the linked docs: API shapes → `docs/API-CONTRACTS.md`, schema → `docs/DB.md`, security values → `docs/SECURITY.md`, UI → `docs/DESIGN.md`, operations → `docs/DEPLOYMENT.md`.

## Context and boundaries

Fresh Picks is being migrated from a legacy Flask monolith (2 gunicorn workers on Render) to **one Next.js 15.5.29 App Router application** (TypeScript, React 19.3.0) that serves both the UI (server-rendered page shells + client interactivity) and the API (JSON route handlers). Backends: PostgreSQL 16 (`drizzle-orm 0.45.4` + `postgres.js 4.2.0`, migrations via `drizzle-kit 0.31.11`) and Redis 7 (`ioredis 6.1.1`), delivered as a multi-stage **non-root** image via Docker Compose.

**System style (per level):**

| Level | Style | Rejected (reason) |
|---|---|---|
| System | Modular monolith: one deployable (Docker image), **stateless per instance**, all shared state in Postgres + Redis; scale out by running N containers | Microservices (one team, no independent-release or capacity-isolation need; would create a distributed monolith). Multi-process-per-container (legacy gunicorn model) — the Next.js model is one Node process per container; "two processes" in FR-028 means two containers bridged by Redis (A6). |
| Module | Layered: `src/app` (UI + route handlers) → `src/server` (services, data access) → Postgres / Redis / external APIs | Ports-and-adapters / hexagonal core — over-engineered for one team and a stable, CRUD-heavy, single-consumer domain. |
| Component | Thin route handler → service function → scoped data access; services are plain functions with explicit dependencies | Business logic in route handlers or React components (would make services untestable and duplicate authz). |

**Boundaries:**

- **In scope:** the new app at the repo root (`src/`, `public/`, `tests/`, `e2e/`, config files).
- **Out of scope:** the legacy repo (frozen, read-only reference), hosting infrastructure changes beyond Docker Compose, and any decision owned by a linked doc (API shapes, schema, security values, UI, operations).
- This document stays system-level: every obligation gets a **named mechanism + FR/NFR pointer**; parameter-level detail is delegated to the linked docs.
- Items **D1–D4** and **OQ-1–6** from `docs/PRD.md` are carried below as **working assumptions (pending user approval/answer)** — they are *not* final.

## Quality attributes

| Attribute / obligation | Target | Mechanism (named) | Pointer |
|---|---|---|---|
| Server-authoritative pricing, totals, stock | Client-supplied prices/totals never trusted | `OrderService.placeOrder` recomputes every line total and the grand total from current catalog data before persisting | FR-013, FR-014 |
| No oversell | Stock never negative; no partial orders | One Postgres transaction: conditional atomic `UPDATE ... SET stock = stock - qty WHERE stock >= qty` (row-locked) per line; any failure rolls the whole transaction back | FR-019, N9 |
| Restore stock on cancel | Cancelled orders free stock | Compensating transaction in `OrderService.cancel` | FR-021, N25 |
| Ownership enforcement | User-scoped resources resolve only for the session's own user (or admin) | Service-layer authz on every cart/order/receipt/profile read and write; foreign IDs → 403/404 | FR-022, FR-023, N1 |
| Receipt email reliability | Failures visible, retry offered | `OrderService.emailReceipt` returns the mailer result; failure → error response with retry (never silent success, never 500) | FR-024, N26, F4 |
| OTP integrity | 6+ digits, salted hash at rest, constant-time compare, attempt-limited, indexed expiry (no full-table deletes) | `AuthOtpService` (hash + attempt counter + indexed expiry column) | FR-002, FR-006, N3–N5, N19 |
| Login/OTP rate limiting | 429 past limits, values fixed in SECURITY.md | `AuthLoginService` / `AuthOtpService` limits (thresholds: OQ-2 working assumption) | FR-001, NFR-003 |
| Password reset | Hashed token, 15-min validity, 3-hr cooldown per account | `AuthResetService` | FR-003, FR-004, N4, N5 |
| Uniform session invalidation | All sessions die on change **and** reset | `session_version` bump + signed stateless cookie validation (ADR 0004) | FR-005, N8 |
| Webhook integrity | Tamper-proof, replay-safe, idempotent | `WebhookService`: HMAC-SHA256 signature, `ts`+`nonce` replay window (Redis SETNX), idempotent create on `payment.succeeded`; `payment.failed` behaviour per OQ-1 | FR-025, F5, N11 |
| Live admin orders | Updates reach every admin container | SSE fan-out over Redis pub/sub, per-container subscriber (ADR 0003) | FR-028, N2 |
| Admin list performance | Constant queries regardless of row count | Batched/indexed enrichment (eager joins, IN-sets), ≤ 5 queries per list/page | FR-030, N14, N19 |
| Cache correctness | No stale authz, no divergent state | `CacheService`: caches only serializable/eager-query responses; keys embed role + subject scope; mutations invalidate by key; Redis mandatory (no per-process fallback, D4) | N22, N27 |
| Config integrity | No import-time env snapshot; fail fast | Single config object built once in `src/lib/config` via the `instrumentation.ts` startup hook; unknown/missing values fail boot naming the variable | NFR-004, N10 |
| Structured logging | Machine-parseable, correlated | `src/lib/logger`: one JSON object per line, `request_id` on every line | NFR-005 |
| Health | Liveness + readiness | `GET /api/health` (readiness: Postgres `SELECT 1` + Redis `PING`) | NFR-006 |
| Graceful shutdown | No dropped in-flight requests | SIGTERM → stop accepting, drain within 10–30 s, close pools | NFR-007 |
| Latency | **Open** — target TBD | Hot path bounded by eager queries (1 DB round-trip + 1 Redis round-trip); target to be set by user | NFR-008, OQ-3 |
| Testability | Offline unit + integration; real-browser E2E | vitest (unit + integration against a dedicated test Postgres), Playwright E2E; Razorpay and mail behind interfaces with stubs rejected at production startup (ADR 0005) | NFR-011 |
| ID stability | `U/A/V/VF/D####` never collides after deletes | `src/lib/ids`: max-scan allocation, not `count+1` | FR-036 |

## Components and responsibilities

**`src/` layout (directory level; `README.md` points here):**

| Path | Purpose |
|---|---|
| `src/app/` | App Router. **Pages:** `/login/[role]`, `/register`, `/dashboard`, `/profile`, `/settings/security`, `/reset-password`, `/shop`, `/cart`, `/orders`, `/admin/*`, `/product_images/[filename]` (authenticated image serving). **Route handlers** under `src/app/api/**`: auth (login, OTP send/verify, reset), catalog, cart, orders (+ `GET .../receipt`, `POST .../receipt/email`), payments, `/api/webhook/razorpay`, `/api/admin/orders/stream` (SSE), `/api/health`. |
| `src/server/` | Domain services — plain functions with explicit dependencies; the **only** layer that touches data or external APIs. Subfolders: `auth` (login, OTP, reset, session sign/verify), `catalog`, `cart`, `orders` (transactional stock, cancel/restore, receipt + receipt-email), `payments` (Razorpay client + webhook verify/apply), `mail` (`Mailer` interface + providers, ADR 0005), `receipt` (pdfkit + DejaVu, ADR 0002), `sse` (per-container pub/sub subscriber, ADR 0003), `cache` (`CacheService`, N22/N27), `admin` (live stream + admin queries). |
| `src/db/` | `schema/` — Drizzle table definitions (mirror of `docs/DB.md`); `client.ts` — `postgres.js` pool; `migrations/` — `drizzle-kit` output, applied by `drizzle-orm/migrator` into `__drizzle_migrations` (ADR 0001). |
| `src/lib/` | `config` (single-source startup config + fail-fast validation, NFR-004/N10), `logger` (structured JSON + request id, NFR-005), `errors` (typed errors → HTTP mapping), `ids` (collision-free `####` allocation, FR-036), `security` (HMAC, hashing helpers — algorithms/values in `docs/SECURITY.md`). |
| `src/components/` | React UI components (Bootstrap 5.3.2). No business logic; data access only through thin client-boundary helpers that call `src/app/api/**`. |
| `src/middleware.ts` | Thin edge gate: session-cookie presence on protected paths, role path guard (`/admin/*` → admin role). Full authorization is **always re-checked in services** — middleware never makes an authz decision on its own. |
| `src/instrumentation.ts` | Next.js `register()` startup hook: build + validate config (fail-fast), initialize logger, connect pools, apply migrations before traffic. |

**Test layout:** `tests/` — vitest unit + integration (dedicated test Postgres instance, never the dev DB); `e2e/` — Playwright against the compose stack.

**Responsibility rules (enforced in review):**

- Route handlers are thin: parse → call service → map typed error to status. No SQL, no business rules, no provider calls.
- Services own transactions, authorization, and invalidation (cache keys, `session_version` bumps, SSE publishes).
- Data access is scoped: one module per aggregate; list queries are eager/batched (N14/N19).
- External APIs (Razorpay, mail) are reached only through interfaces with startup-validated implementations (NFR-011).

## Data and control flow

**Request lifecycle:** browser → (middleware gate) → route handler / page → service (authn + authz + business rules) → Drizzle (Postgres) / `CacheService` (Redis) / external APIs → typed result or typed error. Every request carries a `request_id` (NFR-007); every log line references it.

**Key flows (obligation → mechanism):**

1. **Checkout (FR-013/014/019, N9):** `POST /api/orders` → `OrderService.placeOrder`: recompute line totals and grand total server-side from current catalog (freebies applied inline, FR-018) → one Postgres transaction: conditional atomic stock decrement per line, insert order + items (`ORD####` number, unique `razorpay_payment_id`) → create Razorpay order → return payment intent. Any line failing stock rolls back the whole transaction — no partial orders, no oversell.
2. **Cancel (FR-021, N25):** `OrderService.cancel` (customer pre-payment; admin per policy) → transaction restores stock, marks order, publishes an SSE event.
3. **Payment webhook (FR-025, F5, N11):** `POST /api/webhook/razorpay` → `WebhookService`: HMAC-SHA256 verify → `ts` within replay window → `nonce` recorded via Redis SETNX (reject replays) → idempotent apply by event id: on `payment.succeeded` create the order if it does not exist yet (so an order is never lost when the client never calls verify) → status transition in a transaction → publish SSE event. `payment.failed` behaviour per OQ-1 (working assumption: legacy parity, A5).
4. **Login / OTP (FR-001/002/006, N3–N5, N19):** `POST /api/auth/login` → verify credentials → mint 6+ digit OTP, store salted hash with 10-min expiry + attempt counter → send via `Mailer` (ADR 0005, template: OTP register) → verify endpoint consumes the hash (constant-time compare, attempt-limited, indexed expiry) → issue session cookie (ADR 0004).
5. **Password change / reset (FR-003/004/005, N4–N5, N8):** reset token hashed, 15-min validity, 3-hr cooldown per account; on successful change **or** reset, `session_version` increments and cache keys are dropped → every previously issued cookie is invalid on every container.
6. **Admin live stream (FR-028, N2):** SSE route handler → per-container ioredis subscriber (dedicated connection, ADR 0003) → `event: order` / `data: json` with monotonic `id:`; reconnect with `Last-Event-ID` = bounded snapshot + live tail.
7. **Read caching (N22, N27):** `CacheService` caches only responses produced by serializable/eager queries; keys embed role + subject scope (authz-aware — a 403 is never cached and served to another role); mutations invalidate by key; Redis failure = transparent DB fallback.

## External dependencies

| Dependency | Used for | Failure mode & degradation | Notes |
|---|---|---|---|
| PostgreSQL 16 | System of record: all aggregates + `__drizzle_migrations` | Data paths return typed errors (503 when unavailable); readiness flips → container drained from service | Single instance, volume-backed; backups/RPO/RTO in `docs/DEPLOYMENT.md` |
| Redis 7 | SSE fan-out (ADR 0003), response cache (N22/N27), webhook nonce store (FR-025) | Cache: transparent DB fallback. SSE: clients disconnect, `EventSource` auto-reconnects, dashboard falls back to manual refresh. Nonce: webhooks fail **closed** (rejected) until Redis recovers — Razorpay retries | `ioredis 6.1.1`; dedicated subscriber connections; `protocol: 2` where legacy RESP2 reply shapes are relied on (`docs/TECH-STACK.md`) |
| Razorpay | Payment orders + webhooks | Checkout: order stays pending, user retries. Webhook: Razorpay retries; our side is idempotent | API keys env-only, never logged |
| SMTP (nodemailer) / Resend | 4 legacy transactional emails + receipt PDF email (FR-024, FR-035) | Send failure → user-visible error with retry on the triggering flow (never silent success, N26) | Env-selected via `MAILER_PROVIDER` (ADR 0005); stub rejected at production startup (NFR-011) |
| — | No CDN, search engine, or message queue is introduced | — | Deliberate: the compose stack is the whole topology |

## Security model and trust boundaries

Values and parameters (hashing algorithm, rate-limit numbers, cookie attributes, key sizes) are owned by `docs/SECURITY.md` — this doc names mechanisms only.

- **Browser ↔ app:** session cookie (HttpOnly; mechanism in ADR 0004) + `SameSite`/origin checks on mutating routes (CSRF — 18 legacy JSON routes had none). Middleware gates paths; services re-enforce authz (FR-022/023, N1).
- **App ↔ Postgres:** single least-privilege DB user; every query goes through Drizzle parameterization — no string-built SQL outside the migrator.
- **App ↔ Redis:** internal network only, never exposed; cached payloads contain no secrets and are authz-scoped (N27); nonce keys are write-once with TTL.
- **Razorpay ↔ app (webhook):** HMAC-SHA256 signature over the payload, `ts`+`nonce` replay window, event-id idempotency (FR-025, F5, N11).
- **App ↔ mail providers:** credentials from env only; OTP/reset secrets stored **hashed** (salted) and compared in constant time; OTP values never written to logs (FR-006).
- **Secrets:** injected via env, validated once at startup (NFR-004/N10); never in code, logs, or client bundles; `.env.example` carries the complete name set, closing the legacy gaps (N11, N12).
- **Password hashing:** algorithm and parameters are **deliberately deferred to `docs/SECURITY.md`** and are not decided here.

## Deployment topology

- One multi-stage Docker image: build on `node:22.23.5-alpine` → runtime runs **non-root**; `output: 'standalone'` with `public/` and `.next/static` copied in. The image runs the entire app (UI + API).
- Compose services: `app` (**2 replicas** — the two-container requirement, A6/FR-028), `postgres:16.16-alpine` (named volume, healthcheck), `redis:7.4-alpine`. No external load balancer is required by the PRD; if one is placed in front, any rotation policy works (instances are stateless).
- **Startup:** `instrumentation.ts` `register()` → config built + validated (fail-fast, named variable on error) → pools connect → migrations applied (`drizzle-orm/migrator`) → server accepts traffic. **Shutdown:** SIGTERM/SIGINT → stop accepting → drain in-flight requests and pending work within a 10–30 s window → close pools (NFR-007).
- Full runbook (env matrix, ports, volumes, backups, rollout, key-rotation step per OQ-5): `docs/DEPLOYMENT.md`.

## Observability

- **Logs:** structured JSON, one object per line, via `src/lib/logger`; every line carries `request_id` and route; PII/secrets excluded by construction (field allow-list defined in `docs/SECURITY.md`) (NFR-005).
- **Request id:** generated per request, honoured from an inbound `X-Request-Id` when present, propagated into logs and typed error responses (NFR-007).
- **Health:** `GET /api/health` — liveness (process) and readiness (Postgres `SELECT 1`, Redis `PING`; 503 when unready) for container orchestration (NFR-006).
- **Graceful shutdown:** SIGTERM/SIGINT → drain within the 10–30 s window → close pools; no background work beyond in-flight requests exists by design (NFR-007).
- **Metrics:** no external APM in scope; JSON logs + the health endpoint are the observability surface. Revisit when NFR-008 lands (OQ-3).

## Risks and trade-offs

- **Latency target open (NFR-008 / OQ-3):** no numeric SLO yet; hot paths are bounded by eager queries (1 DB round-trip + 1 Redis round-trip). *Working assumption — target pending user answer at the plan gate.*
- **At-least-once SSE (ADR 0003):** duplicates after reconnect and loss while all subscribers are down; compensated by snapshot-on-reconnect; the admin UI must dedupe on order id + status.
- **No per-session revocation (ADR 0004):** documented non-goal; uniform invalidation via `session_version` bump remains available for change/reset/disable.
- **Webhook nonce path fails closed on Redis outage:** legitimate webhooks are rejected until Redis recovers; Razorpay retries make this self-healing.
- **Single Postgres, no replica:** availability follows the volume + backup policy in `docs/DEPLOYMENT.md`; acceptable at this scale.
- **Working assumptions carried from `docs/PRD.md` — pending user approval/answer, none of these is final:**
  - **D1 (proposed drop):** SendGrid provider entries — dead and unsafe (3 scripts hardcode a live key); mail = SMTP/Resend only (F9, N6, N23).
  - **D2 (proposed drop):** dead `_apply_freebies` function; live freebie behaviour is ported inline at checkout (FR-018), the dead code is not (N24).
  - **D3 (proposed drop):** root-level `test_api.py`/`test_db.py`/`test_mail.py` scripts; replaced by the new vitest + Playwright suite (N30).
  - **D4 (proposed drop):** in-process `SimpleCache` fallback — divergent per-process cache is a hazard (N2 class); Redis is **mandatory** in the new app.
  - **OQ-1:** `payment.failed` webhook behaviour — default working assumption: preserve legacy cancellation of still-`Order Placed` orders (parity, A5) pending user decision.
  - **OQ-2:** rate-limit thresholds — working-assumption proposal: login 5/15 min per account+IP; OTP verify 5 attempts per flow; OTP send 3/hour/email; final values land in `docs/SECURITY.md`.
  - **OQ-3:** confirm/set the NFR-008 performance target.
  - **OQ-4:** admin order deletion — default working assumption: hard delete (legacy parity); soft delete + audit is the alternative.
  - **OQ-5:** rotate legacy credentials (committed `.env` in legacy git history, F7) as an explicit cutover step.
  - **OQ-6:** stack versions (TS 5.9.3 vs 6.0.3, Node 22 vs 24) — this architecture assumes the already-locked `docs/TECH-STACK.md` values.

## Related decisions

- **ADRs** (`docs/adr/`, all `proposed` — only the user can set `accepted`):
  - 0001 — Drizzle ORM over Prisma for PostgreSQL access
  - 0002 — pdfkit for order receipts over @react-pdf/renderer
  - 0003 — Redis pub/sub as the fan-out bus for the admin live-order SSE
  - 0004 — Session mechanism: signed stateless cookie + `session_version` over a Redis server-side session store
  - 0005 — Env-selected mailer abstraction (SMTP via nodemailer, Resend) over provider branching in callers
- **Companion docs:** `docs/TECH-STACK.md` (locked versions), `docs/PRD.md` (requirements, D1–D4, OQ-1–6), `docs/API-CONTRACTS.md` (routes and shapes), `docs/DB.md` (schema and migrations), `docs/SECURITY.md` (security values and hashing), `docs/DESIGN.md` (UI), `docs/DEPLOYMENT.md` (operations and runbook).

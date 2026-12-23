# Architecture

Owner: architect. Status: draft

Requirements: `docs/PRD.md` (37 FRs, 12 NFRs). Locked versions: `docs/TECH-STACK.md`. Legacy behaviour reference: `.agents/tasks/legacy-inventory-part-a.md` (F1–F14), `-part-b.md` (N1–N30). System-level detail lives in the linked docs: API shapes → `docs/API-CONTRACTS.md`, schema → `docs/DB.md`, security values → `docs/SECURITY.md`, UI → `docs/DESIGN.md`, operations → `docs/DEPLOYMENT.md`.

## Context and boundaries

Fresh Picks is being migrated from a legacy Flask monolith (2 gunicorn workers on Render) to **one Next.js 16.5.1 App Router application** (TypeScript, React 19.3.0) that serves both the UI (server-rendered page shells + client interactivity) and the API (JSON route handlers). Backends: PostgreSQL 16 (`drizzle-orm 0.45.4` + `postgres.js 4.2.0`, migrations via `drizzle-kit 0.31.11`) and Redis 7 (`ioredis 6.1.1`), delivered as a multi-stage **non-root** image via Docker Compose.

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
- Items **D1–D4** and **OQ-1–6** from `docs/PRD.md` are **resolved and user-approved (2026-12-05)**; the locked values are normative and reflected where they apply below.

## Quality attributes

| Attribute / obligation | Target | Mechanism (named) | Pointer |
|---|---|---|---|
| Server-authoritative pricing, totals, stock | Client-supplied prices/totals never trusted | `OrderService.placeOrder` recomputes every line total and the grand total from current catalog data before persisting | FR-013, FR-014 |
| No oversell | Stock never negative; no partial orders | One Postgres transaction: conditional atomic `UPDATE ... SET stock = stock - qty WHERE stock >= qty` (row-locked) per line; any failure rolls the whole transaction back | FR-019, N9 |
| Restore stock on cancel | Cancelled orders free stock | Compensating transaction in `OrderService.cancel` | FR-021, N25 |
| Ownership enforcement | User-scoped resources resolve only for the session's own user (or admin) | Service-layer authz on every cart/order/receipt/profile read and write; foreign IDs → 403/404 | FR-022, FR-023, N1 |
| Receipt email reliability | Failures visible, retry offered | `OrderService.emailReceipt` returns the mailer result; failure → error response with retry (never silent success, never 500) | FR-024, N26, F4 |
| OTP integrity | 6+ digits, salted hash at rest, constant-time compare, attempt-limited, indexed expiry (no full-table deletes) | `AuthOtpService` (hash + attempt counter + indexed expiry column) | FR-002, FR-006, N3–N5, N19 |
| Login/OTP rate limiting | 429 past limits, values fixed in SECURITY.md | `AuthLoginService` / `AuthOtpService` limits (thresholds locked per resolved OQ-2: login 5/15 min — user key username-only (D4), admin key username + raw XFF (FU candidate) — OTP verify 5/flow, OTP send 3/hr/email) | FR-001, NFR-003 |
| Password reset | Hashed token, 15-min validity, 3-hr cooldown per account | `AuthResetService` | FR-003, FR-004, N4, N5 |
| Uniform session invalidation | All sessions die on change **and** reset | `session_version` bump + signed stateless cookie validation (ADR 0004); cache-backed version check — Redis key `sess:ver:<table>:<subject_id>`, 60 s TTL, one `DEL` per bump, GET failure fails open to a direct DB read (full model: SECURITY § Session model) | FR-005, N8 |
| Webhook integrity | Tamper-proof, replay-safe, idempotent | `WebhookService`: HMAC-SHA256 signature, `ts`+`nonce` replay window (Redis SETNX), idempotent create on `payment.succeeded`; on `payment.failed` cancels still-`Order Placed` orders + restores stock, user's cart persists (resolved OQ-1) | FR-025, F5, N11 |
| Live admin orders | Updates reach every admin container | SSE fan-out over Redis pub/sub, per-container subscriber (ADR 0003) | FR-028, N2 |
| Admin list performance | Constant queries regardless of row count | Batched/indexed enrichment (eager joins, IN-sets), ≤ 5 queries per list/page | FR-030, N14, N19 |
| Cache correctness | No stale authz, no divergent state | `CacheService`: caches only serializable/eager-query responses; keys embed role + subject scope; mutations invalidate by key; Redis mandatory (no per-process fallback, D4) | N22, N27 |
| Config integrity | No import-time env snapshot; fail fast | Config read from env on first mailer access (`src/lib/config`, memoized — no import-time snapshot); there is no `instrumentation.ts` startup hook; `validateEnv()` (missing values fail naming the variable) exists but is not wired to any boot path (FU3 docs alignment — FU candidate); business config such as `FREEBIE_TRIGGER_AMOUNT` (freebie trigger amount, default 500 — FR-018) is part of the same validated object | NFR-004, N10, FR-018 |
| Structured logging | Machine-parseable, correlated | `src/lib/logger`: one JSON object per line, `request_id` on every line | NFR-005 |
| Health | Liveness + readiness | `GET /api/health` (readiness: Postgres `SELECT 1` + Redis `PING`) | NFR-006 |
| Graceful shutdown | No dropped in-flight requests | SIGTERM → stop accepting, drain within 10–30 s, close pools | NFR-007 |
| Latency | **Locked (resolved OQ-3):** API p95 < 300 ms; interactive page loads < 1 s at p95 (single user, compose reference environment, 1,000 seeded rows) | Hot path bounded by eager queries (1 DB round-trip + 1 Redis round-trip) | NFR-008, OQ-3 |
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
| `src/proxy.ts` | Thin edge gate (Next 16 named export `proxy`): CSRF origin check first (mutating request with a disallowed `Origin` → 403 JSON `Forbidden: invalid origin`), then the session gate on protected paths. Response families: page routes → 307 redirects (`/login/user` for unauthenticated user-protected pages, `/login/admin` for unauthenticated admin pages, `/dashboard` for authenticated non-admins on admin pages); API routes → JSON auth errors in the global envelope (`docs/API-CONTRACTS.md`): 401 `Not logged in` for unauthenticated user-protected **and** `/api/admin/*` paths, 403 `Admin only` for authenticated non-admins on `/api/admin/*`. Full authorization is **always re-checked in services** — the proxy never makes an authz decision on its own. |
| `src/instrumentation.ts` | **Does not exist (FU3 docs alignment).** Reality: config is read from env on first mailer access (memoized — no import-time snapshot); connection pools are created on demand; `validateEnv()` exists in `src/lib/config` but is not wired to any boot path (FU candidate); migrations are applied manually via `npm run db:migrate`. |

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
3. **Payment webhook (FR-025, F5, N11):** `POST /api/webhook/razorpay` → `WebhookService`: HMAC-SHA256 verify → `ts` within replay window → `nonce` recorded via Redis SETNX (reject replays) → idempotent apply by event id: on `payment.succeeded` create the order if it does not exist yet (so an order is never lost when the client never calls verify) → status transition in a transaction → publish SSE event. On `payment.failed` (resolved OQ-1, legacy parity A5): cancel any order still in `Order Placed` — status `Cancelled`, stock restored (FR-021 semantics) — **without discarding the user's cart**: cart items persist and a later checkout can reuse them (FR-025).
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
- **Secrets:** injected via env, read on first mailer access — memoized, no import-time snapshot (NFR-004/N10; `validateEnv()` exists but is not wired to any boot path — FU3 docs alignment); never in code, logs, or client bundles; `.env.example` carries the complete name set, closing the legacy gaps (N11, N12).
- **Password hashing:** algorithm and parameters are **deliberately deferred to `docs/SECURITY.md`** and are not decided here.

## Deployment topology

- One multi-stage Docker image: build on `node:24.23.0-alpine` → runtime runs **non-root**; `output: 'standalone'` with `public/` and `.next/static` copied in. The image runs the entire app (UI + API).
- Compose services: `app` (**2 replicas** — the two-container requirement, A6/FR-028), `postgres:16.16-alpine` (named volume, healthcheck), `redis:7.4-alpine`. No external load balancer is required by the PRD; if one is placed in front, any rotation policy works (instances are stateless).
- **Startup:** no startup hook exists — there is no `instrumentation.ts` (FU3 docs alignment): config validation (`validateEnv()`) is not wired to any boot path, pools are created on demand, and migrations are applied manually via `npm run db:migrate`. **Shutdown:** SIGTERM/SIGINT → stop accepting → drain in-flight requests and pending work within a 10–30 s window → close pools (NFR-007).
- Full runbook (env matrix, ports, volumes, backups, rollout; key rotation: none after cutover, resolved OQ-5): `docs/DEPLOYMENT.md`.

## Observability

- **Logs:** structured JSON, one object per line, via `src/lib/logger`; every line carries `request_id` and route; PII/secrets excluded by construction (field allow-list defined in `docs/SECURITY.md`) (NFR-005).
- **Request id:** generated per request, honoured from an inbound `X-Request-Id` when present, propagated into logs and typed error responses (NFR-007).
- **Health:** `GET /api/health` — liveness (process) and readiness (Postgres `SELECT 1`, Redis `PING`; 503 when unready) for container orchestration (NFR-006).
- **Graceful shutdown:** SIGTERM/SIGINT → drain within the 10–30 s window → close pools; no background work beyond in-flight requests exists by design (NFR-007).
- **Metrics:** no external APM in scope; JSON logs + the health endpoint are the observability surface. Revisit if the locked NFR-008 latency targets (resolved OQ-3) are at risk in the load test.

## Risks and trade-offs

- **Latency target (NFR-008 / OQ-3, resolved 2026-12-05):** locked at API p95 < 300 ms and interactive page loads < 1 s at p95 (single user, compose reference environment, 1,000 seeded rows); hot paths are bounded by eager queries (1 DB round-trip + 1 Redis round-trip); the load test at the locked target is the verification (NFR-008).
- **At-least-once SSE (ADR 0003):** duplicates after reconnect and loss while all subscribers are down; compensated by snapshot-on-reconnect; the admin UI must dedupe on order id + status.
- **No per-session revocation (ADR 0004):** documented non-goal; uniform invalidation via `session_version` bump remains available for change/reset/disable.
- **Webhook nonce path fails closed on Redis outage:** legitimate webhooks are rejected until Redis recovers; Razorpay retries make this self-healing.
- **Single Postgres, no replica:** availability follows the volume + backup policy in `docs/DEPLOYMENT.md`; acceptable at this scale.
- **D1–D4 and OQ-1–6 — all resolved and user-approved 2026-12-05 (normative in `docs/PRD.md`):**
  - **D1 (drop, APPROVED):** SendGrid provider entries — dead and unsafe (3 scripts hardcode a live key); mail = SMTP/Resend only (F9, N6, N23).
  - **D2 (drop, APPROVED, amended):** dead `_apply_freebies` function; live freebie behaviour is ported inline at checkout with a configurable trigger amount (`FREEBIE_TRIGGER_AMOUNT` env var via `src/lib/config`, default ₹500 — FR-018), the dead code is not (N24).
  - **D3 (drop, APPROVED):** root-level `test_api.py`/`test_db.py`/`test_mail.py` scripts; replaced by the new vitest + Playwright suite (N30).
  - **D4 (drop, APPROVED):** in-process `SimpleCache` fallback — divergent per-process cache is a hazard (N2 class); Redis is **mandatory** in the new app.
  - **OQ-1 (RESOLVED):** `payment.failed` webhook — legacy parity kept: cancel still-`Order Placed` orders and restore stock, and the user's cart **persists** after the cancellation (FR-025).
  - **OQ-2 (RESOLVED):** rate-limit thresholds accepted as proposed: login 5/15 min — user key username-only (D4), admin key username + raw XFF hop (FU candidate); OTP verify 5 attempts per flow; OTP send 3/hour/email (NFR-003; implementing values in `docs/SECURITY.md`).
  - **OQ-3 (RESOLVED):** NFR-008 locked — API p95 < 300 ms; interactive page loads < 1 s at p95 (single user, compose reference environment, 1,000 seeded rows).
  - **OQ-4 (RESOLVED):** admin order deletion — **soft delete** (user-approved deviation from legacy hard delete): the row is retained and marked, excluded from every admin list, stream, and analytics view; the marked row is the audit trail (FR-030).
  - **OQ-5 (RESOLVED):** legacy key rotation — **no rotation after cutover** (committed `.env` in legacy git history, F7); rotation remains an option when the legacy app is decommissioned.
  - **OQ-6 (RESOLVED):** stack versions — **Node 24 (active LTS) + TypeScript 6.x latest stable**, delegated to the coordinator and pinned in `docs/TECH-STACK.md` (Node 24.23.0 / `node:24.23.0-alpine`; TypeScript 6.0.3); this architecture assumes those locked values.

## Related decisions

- **ADRs** (`docs/adr/`, all `proposed` — only the user can set `accepted`):
  - 0001 — Drizzle ORM over Prisma for PostgreSQL access
  - 0002 — pdfkit for order receipts over @react-pdf/renderer
  - 0003 — Redis pub/sub as the fan-out bus for the admin live-order SSE
  - 0004 — Session mechanism: signed stateless cookie + `session_version` over a Redis server-side session store
  - 0005 — Env-selected mailer abstraction (SMTP via nodemailer, Resend) over provider branching in callers
- **Companion docs:** `docs/TECH-STACK.md` (locked versions), `docs/PRD.md` (requirements, D1–D4, OQ-1–6), `docs/API-CONTRACTS.md` (routes and shapes), `docs/DB.md` (schema and migrations), `docs/SECURITY.md` (security values and hashing), `docs/DESIGN.md` (UI), `docs/DEPLOYMENT.md` (operations and runbook).

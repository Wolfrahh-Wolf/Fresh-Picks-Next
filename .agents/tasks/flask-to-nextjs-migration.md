# Flask → Next.js Full Migration (Fresh Picks)

Status: in-progress
Class: complex
Risk: high

## Goal
Migrate Fresh Picks (legacy Flask grocery e-commerce) to a production-grade Next.js (App Router, TypeScript) + PostgreSQL + Redis app in this repo. Dockerized, fully tested (lint, typecheck, build, unit, integration, Playwright E2E), parity table delivered, zero open critical/high findings.

## Working style (user directive, 2026-12-04)
Work in small logical steps: one small task per delegation (one feature/endpoint-group/doc at a time), verify each before the next, keep app runnable after each step. No large all-at-once handoffs. Plan must decompose into small tasks with own acceptance criteria.

## Constraints
- `legacy-fresh-picks/` is a read-only behaviour reference: never edit, import, or ship it (excluded from Docker image and tests). Static resources (images etc.) and needed scripts may be imported into the new app with permission.
- Keep legacy look, copy, and flows: exact UI, colour, feel replica.
- Server decides prices, totals, stock. Users access only their own data. CSRF, rate limiting, secure headers, safe password hashing. No secrets/PII in code or logs (except seeder data).
- Webhooks signature-verified and replay-safe. Concurrent checkouts never oversell stock.
- Emailer selected by env var (`MAILER_PROVIDER`): SMTP on localhost; cloud uses **Resend** (Part A: legacy mail = SMTP/Resend dual provider; SendGrid is a dead dependency → drop).
- Only Razorpay, email-API and SMTP keys may be copied from legacy `.env` (user-approved). Any other key needs fresh user permission.
- Tests need no live external services; test stubs cannot be enabled in production.
- Clean clone + only `.env` filled → `docker compose up` starts app + DB, migrates and seeds, with automated health check.
- Production image: multi-stage, non-root, pinned base images, health checks, no secrets, legacy folder excluded.
- Remote to add (pending git init approval): https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git
- OpenCode: strictly serial subagents, 1 writer per file.

## Assumptions
- New app lives at repo root (standard Next.js layout), `legacy-fresh-picks/` as sibling.
- Node 22 LTS, PostgreSQL 16, Redis 7 (pinned in compose + Dockerfile).
- Work happens on feature branches; never commit to main; push/merge only with user approval.

## Plan
**Cadence & gates.** One module = one delegation (small task) on its own branch; the app stays runnable after every module (milestone per module). Every module: `lint`+`typecheck`+`build`+`unit` green before merge; M3+ adds `integration` (compose Postgres+Redis); M14 adds docker boot check; M15 adds Playwright E2E. No module contains two independently shippable features. No new legacy drops proposed — D1–D4 already user-approved (2026-12-05); ADRs 0001–0005 stay `proposed` until the mandatory plan-approval gate.

**M1 — Scaffold** · `feat/scaffold`
Scope: Next 15.5.29 App Router + TS 6.0.3 at repo root; eslint 9.39.5 (eslint-config-next); vitest 5.1.2; scripts `dev/lint/typecheck/build/unit`; `.env.example` = normative block DEPLOYMENT.md L15–50 (names only); `.dockerignore` skeleton (excludes `legacy-fresh-picks/`, `.env`, `node_modules`); base layout + public pages `/` and `/presentation` (DESIGN S1/S2, OQ-7 copy verbatim); Bootstrap 5.3.2 dark theme from `public/` css; **4 a11y fixes (OQ-6) in shared components** (navbar, forms); CI `.github/workflows/ci.yml` = lint→typecheck→build→unit (E2E stage added in M15).
Files: `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `.env.example`, `.dockerignore`, `.github/workflows/ci.yml`, `src/app/{layout,page,presentation/page}.tsx`, `src/components/**`.
AC: `npm run dev` serves `/` + `/presentation` with DESIGN copy verbatim; 4 gates green locally and in CI; `.env.example` matches DEPLOYMENT.md L15–50; README unmarks now-true "planned" parts (src/ row, 7 dev-command statuses; docker quickstart note stays planned until M14).
Milestone: `next dev` runs; public pages render.

**M2 — Config + Health + Security Headers** · `feat/config-health`
Scope: `src/lib/config.ts` fail-fast env validation (required vars present + non-empty; `MAILER_PROVIDER` ∈ {smtp,resend}; `FREEBIE_TRIGGER_AMOUNT` default 500); `src/instrumentation.ts` boot hook (config check first; pool/migrate/seed slots arrive in M3); `GET /api/health` (200 ready / 503 unready per DEPLOYMENT.md); security headers via built-in `headers()` (HSTS, X-Content-Type-Options, Referrer-Policy, CSP baseline — Razorpay subdomains confirmed in M8).
Files: `src/lib/config.ts`, `src/instrumentation.ts`, `src/app/api/health/route.ts`, `src/app/layout.tsx`, unit tests.
AC: boot fails naming the missing/invalid var (no partial start); `/api/health` 200 after boot, 503 during; headers on all responses; CSP baseline does not break Bootstrap jsDelivr CDN (unit-verified); fail-fast unit per rule.
Milestone: health endpoint green.

**M3 — DB Schema + Baseline Migration + Seed** · `feat/db`
Scope: Drizzle 0.45.4 schema `src/db/schema.ts` — 9 tables per DB.md: users, admins (both with `session_version`), products, free_items (**`min_trigger_amt` dropped** — trigger = `FREEBIE_TRIGGER_AMOUNT` env), delivery_boys, orders (soft delete `deleted_at`/`deleted_by` FK admins, `numeric(12,2)` money, `created_at`), order_items (CASCADE, `qty_g`), cart_items (unique user+item), otp_verifications (`otp_hash`+`otp_salt`, no plaintext, no payload blob, `full_key` UNIQUE, `attempts`, `expires_at`); drizzle-kit 0.31.11 config + **single fresh baseline migration** (no Alembic replay); postgres.js 4.2.0 pool wired in `instrumentation.ts`; boot order: config → pools → migrate → **seed-if-empty** (fully synthetic data — F12: no legacy PII/hashes; seed passwords bcrypt cost 12); dev `docker-compose.yml` (postgres:16.16-alpine + redis:7.4-alpine; app service added in M14).
Files: `src/db/{schema,client,seed}.ts`, `drizzle.config.ts`, `drizzle/0000_baseline.sql` + journal, `docker-compose.yml`, integration tests.
AC: clean DB → boot migrates + seeds idempotently (2nd boot: no re-seed, no error); all 9 tables, FKs, `CHECK (stock_g >= 0)`, indexes verified from migration SQL + psql; no `min_trigger_amt` column; `session_version` on users AND admins (**N8 schema half**); no plaintext-OTP column (**N5 schema half**); seed grep-clean of legacy emails/hashes; unit + integration green.
Milestone: DB boots, migrates, seeds; health reports db:ok.

**M4 — Mailer Abstraction** · `feat/mailer`
Scope: `src/lib/mail/` provider interface (ADR-0005): SMTP (nodemailer 10.6.3) + Resend (6.41.0) selected by `MAILER_PROVIDER`; 4 email templates (otp_register, otp_password_change, otp_cancel_order, password_reset) per DESIGN email section; **test-only stub transport** (in-memory capture) enabled only under `NODE_ENV=test` — config fail-fast rejects it in prod; **no SendGrid anywhere** (D1/F9: not a dependency, code, or key); OTP codes/tokens never logged (allow-listed logging).
Files: `src/lib/mail/{index,types}.ts`, `src/lib/mail/providers/{smtp,resend,stub}.ts`, `src/lib/mail/templates/*`, unit tests.
AC: 4 templates render with correct copy/links; provider selection unit-tested per env value; stub active only in test (prod config throws); zero `sendgrid` occurrences in `package.json`/source (**N6, F9**); send failure logs structured, no secrets/PII/OTP in logs (**N4**); unit green.
Milestone: mail service ready (stub in tests); app still runnable.

**M5 — Auth (user + admin, OTP)** · `feat/auth`
Scope: login/logout (role user|admin); register + OTP (6+ digit code, salted hash only, TTL 10 min, resend); verify → create user (fresh serial IDs — F13 by construction); password reset (request: no enumeration, 3/hr/email; confirm: hashed single-use token 15 min, `session_version`++); password change via OTP (user + admin); session = `fp_session` HMAC-SHA256 (`SESSION_HMAC_SECRET`), 4 h (`SESSION_TTL_HOURS`), HttpOnly/Secure/SameSite=Lax, validation order signature→expiry→`session_version` (**N8 enforced**); Redis down → auth falls back to direct DB read; rate limits per NFR-003 (login 5/15 min per account+IP Redis; OTP verify 5/flow DB counter; OTP send 3/hr/email; reset 3/hr/email) → 429 + `Retry-After`; Redis down → rate limits fail closed 503; bcrypt 6.0.0 cost 12 async-only; **server-side page guards `requireUser()`/`requireAdmin()` (F1 fix)**; single session middleware replaces legacy double-check (F2 closed by construction); OTP brute-force hardening: attempts counter + lockout, uniform timing (**N3**); pages: `/login/[role]`, `/register`, `/reset-password`, `/profile`, `/settings/security` + **OQ-2 copy: S6 logout card "End your current session."**
Files: `src/lib/{session,rate-limit}.ts`, `src/lib/auth/**`, `src/app/{login/[role],register,reset-password,profile,settings/security}/page.tsx`, `src/app/api/auth/**`, `src/app/api/users/me/{route,patch}`, `src/app/api/users/me/password/**`, tests.
AC: login matrix (success/wrong password/unknown user → identical error); logout clears cookie; register→OTP (hash in DB, plaintext never in DB or logs)→verify creates user; 5th wrong OTP → 429 (**N3**); reset unknown-email response identical to known (no enumeration); password change invalidates other sessions; protected pages redirect to login without session, admin pages reject user role (**F1**); Redis down: login via DB fallback, rate-limited endpoints 503; a11y fixes (OQ-6) present on auth screens; unit + integration green. **Carry-forward: security-auditor verifies bcrypt.compare timing-safety implementation (SECURITY.md L205) during this module.**
Milestone: login works (user + admin); OTP flows end-to-end with stub mailer.

**M6 — Catalog (shop + inventory admin)** · `feat/catalog`
Scope: `GET /api/products` (public, 60 s cache) + shop page (DESIGN S3); `/product_images/[filename]` route with extension/type check + no path traversal (**F14**); admin inventory page (S7) + `GET /api/admin/inventory` (60 s, shows global freebie trigger value); `PATCH /api/products/[id]` (stock/price/validity); `PATCH /api/promo-items/[id]` (free-item stock); CacheService (Redis TTL 60/30/120 per endpoint, authorization-aware keys, write-through invalidation on stock/status change; **no in-proc fallback — D4**).
Files: `src/app/{shop,admin/inventory}/page.tsx`, `src/app/api/products/{route,[id]/route}.ts`, `src/app/api/promo-items/[id]/route.ts`, `src/app/api/admin/inventory/route.ts`, `src/app/product_images/[filename]/route.ts`, `src/lib/cache.ts`, tests.
AC: public shop lists products with images; admin inventory shows products + free items; PATCH persists + invalidates cache (stale data ≤ TTL); image route: valid image 200, bad extension 400, `../` traversal 400 (**F14**); 2nd GET within TTL served from Redis (integration-verified); admin endpoints 401 for user role; unit + integration green.
Milestone: shop browsable; admin can edit inventory.

**M7 — Cart** · `feat/cart`
Scope: cart page (S4); `POST /api/cart/items` (add/update; **409 while checkout pending** — Redis pending key); `GET /api/cart` (items + server-authoritative totals); `PATCH`/`DELETE /api/cart/items/[id]`; persistence in `cart_items` (unique user+item); prices/totals always recomputed server-side (client never computes money); stock displayed but not decremented here (decrement at checkout, M8).
Files: `src/app/cart/page.tsx`, `src/app/api/cart/**`, `src/lib/cart.ts`, tests.
AC: add/update/remove persist per user, other users' carts untouched; totals reflect current DB price × qty on each GET (price change picked up); 409 on add while pending-checkout key present (test sets key directly), released after verify; cart ops 401 without session; unit + integration green.
Milestone: cart usable.

**M8 — Checkout + Payments + Webhooks** · `feat/checkout`
Scope: checkout page (S5); `POST /api/checkout/razorpay-order` (Razorpay 2.9.8 order; pending-checkout session in Redis 15 min → locks cart, M7 409); `POST /api/checkout/verify` (hex-HMAC `order_id|payment_id` with `RAZORPAY_KEY_SECRET` + **API amount cross-check** + idempotent on `razorpay_payment_id`); **atomic conditional stock decrement** `UPDATE … WHERE stock_g >= :qty` → 409 with full rollback of any partial decrement (**N9**); freebies granted at checkout (`tiers × free_qty_g`, total ≥ `FREEBIE_TRIGGER_AMOUNT`; free-item stock also decremented atomically — N24); order creation (status, slot, `price_at_order` snapshot); `POST /api/webhook/razorpay` (raw-body hex-HMAC, no prefix, `RAZORPAY_WEBHOOK_SECRET`; `ts` + `nonce` SETNX replay window `WEBHOOK_REPLAY_WINDOW_SECONDS` default 300; **`payment.succeeded` reconstructs order from pending-checkout key (F5)**; `payment.failed` per API-CONTRACTS two sub-cases: cancel + stock restore + cart persists (OQ-1); 200 for handled AND unknown events); Razorpay client is injected with a **test-only stub** (config fail-fast rejects stub in prod); **carry-forward: confirm Razorpay CSP subdomains in this module.**
Files: `src/app/checkout/page.tsx`, `src/app/api/checkout/**`, `src/app/api/webhook/razorpay/route.ts`, `src/lib/checkout/{order-service,webhook-service}.ts`, `src/lib/payments/razorpay.ts` (+stub), tests.
AC: verify happy path → order with correct totals/freebies; **concurrency: parallel verifies for limited stock → exactly `floor(stock/qty)` succeed, no oversell (N9)**; bad signature → 400, no order; amount mismatch → 400, no order; duplicate verify (same payment id) → idempotent 200, one order; webhook: valid HMAC → order reconstructed without client verify (F5); replayed nonce in window → rejected (still 200); unknown event → 200; bad HMAC → 400, no state change; `payment.failed` sub-cases per API-CONTRACTS L305–307; CSP includes required razorpay.com subdomains (confirmed + recorded in DESIGN/API-CONTRACTS); unit + integration green.
Milestone: payment (stub) completes → order created, stock decremented; full purchase flow works.

**M9 — Orders + Cancel + Receipts** · `feat/orders`
Scope: orders page (S8) + `GET /api/orders` (user's orders, newest first); cancel-order OTP flow (`POST /api/orders/[id]/cancel/send-otp` + `verify` → status `Cancelled`, **stock restored exactly once from `order_items.qty_g` (N25)**); receipts: `GET /api/orders/[id]/receipt` (pdfkit 0.21.0 + DejaVu fonts from `public/fonts`, ADR-0002; **ownership: owner OR admin — N1 IDOR fix, F3 normalized gate**); `POST /api/orders/[id]/receipt/email` (mailer + PDF attachment — **F4 fix**: legacy NameError impossible in new code).
Files: `src/app/orders/page.tsx`, `src/app/api/orders/**`, `src/lib/orders/{cancel-service,receipt}.ts`, tests.
AC: user sees only own orders (foreign id → 404, no enumeration); cancel: stock delta in DB = exact `qty_g` restored, double cancel → idempotent, no double restore (**N25**); receipt PDF: owner 200 valid PDF bytes, foreign user 404, admin 200 (**N1**); receipt email delivered with attachment (stub capture, **F4**); unit + integration green.
Milestone: **full shop usable** — register → browse → cart → pay (stub) → history → cancel → receipt (PDF + email).

**M10 — Admin Orders** · `feat/admin-orders`
Scope: admin dashboard shell (S9; SSE toasts land in M13); `GET /api/admin/me`; `GET /api/admin/orders/page-data` (slot-sorted enriched) + `/api/admin/orders` (newest first) + `/active` (30 s cache); `PATCH /api/admin/orders/[id]/status`; `POST /api/admin/orders/promote-slot`; `PATCH /api/admin/orders/[id]/agent` (delivery boy = active, oldest `last_assigned`); `DELETE /api/admin/orders/[id]` = **soft delete** (`deleted_at`/`deleted_by`, **no stock restore** — approved deviation OQ-4); every admin view filters `deleted_at IS NULL`.
Files: `src/app/admin/{dashboard,orders}/page.tsx`, `src/app/api/admin/me/route.ts`, `src/app/api/admin/orders/**`, `src/lib/orders/admin.ts`, tests.
AC: all endpoints 401 for user role, 200 for admin; status change persists + invalidates cache; promote-slot reorders slots correctly (integration); agent assignment picks active + oldest last-assigned; soft delete: row retained with marker, excluded from list/page-data/active, **stock NOT restored** (deviation verified); unit + integration green.
Milestone: admin can manage orders.

**M11 — Admin Users** · `feat/admin-users`
Scope: admin users page (S10); `GET /api/admin/users` (list), `/search`, `/[id]` (detail); user-management actions per PRD FR-032.
Files: `src/app/admin/users/page.tsx`, `src/app/api/admin/users/**`, tests.
AC: list/search/detail admin-only (401 otherwise); search matches name/email/phone; detail shows only non-sensitive fields (no password hash/OTP data); unit + integration green.
Milestone: admin user management usable.

**M12 — Admin Analytics + Cache Clear** · `feat/admin-analytics`
Scope: analytics page (S11) + `GET /api/admin/analytics` (120 s cache; **excludes Cancelled + soft-deleted orders — FR-033**); `POST /api/admin/cache/clear` (invalidate all cache keys — one-endpoint utility, not an independently shippable feature, hence merged here).
Files: `src/app/admin/analytics/page.tsx`, `src/app/api/admin/analytics/route.ts`, `src/app/api/admin/cache/clear/route.ts`, tests.
AC: analytics numbers exclude cancelled + soft-deleted (fixture-verified); 120 s TTL honored; cache clear → next GET re-queries DB (keys gone, integration-verified); admin-only; unit + integration green.
Milestone: admin area complete except live SSE.

**M13 — Realtime SSE (admin live stream)** · `feat/sse`
Scope: `GET /api/admin/orders/stream` (SSE) over **Redis pub/sub (ADR-0003)** — dedicated ioredis 6.1.1 subscriber connection (never from the pool; `protocol: 2` where RESP2 reply shapes are relied on); publish on order create (M8) and status change (M10); 25 s keepalive; **Last-Event-ID resume + event-id dedupe**; admin re-check at connect and on revocation (logout mid-stream ends the stream); multi-replica safe.
Files: `src/lib/realtime/{sse,publisher}.ts`, `src/app/api/admin/orders/stream/route.ts`, dashboard toast wiring (S9), tests.
AC: with **2 app replicas**, one order create → toast on both replicas' connected admins (**N2 fixed** — per-worker queue replaced); keepalive comment every 25 s observed; reconnect with Last-Event-ID resumes without gap or dupes; admin logout mid-stream → stream terminates; user role → 401; unit + integration (2-replica compose) green.
Milestone: live admin toasts work across replicas.

**M14 — Docker + Delivery** · `feat/docker`
Scope: `Dockerfile` multi-stage (deps → build → runner; `node:24.23.0-alpine`; standalone output; non-root; no secrets baked; bcrypt 6.0.0 prebuilt — no compile toolchain); `.dockerignore` final (legacy excluded); `docker-compose.yml` final: app **2 replicas** + `postgres:16.16-alpine` + `redis:7.4-alpine`, **3 healthchecks**, `service_healthy` ×2 depends_on; boot flow = config fail-fast → pools → drizzle migrate → seed-if-empty → serve; SIGTERM drain 10–30 s; `/api/health` 503-unready during boot; **automated boot verification** (DEPLOYMENT.md end state); release tag convention `fp:<short-sha>` (deploy only on user approval).
Files: `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `scripts/verify-boot.sh`, tests.
AC: **clean clone + only `.env` filled → `docker compose up` → app + DB + Redis up, migrated, seeded, `/api/health` green within DEPLOYMENT timeout** (scripted, recorded); image: non-root user, no `.env`/secret layers, legacy folder absent (image tar listing); both replicas healthy and serving; SIGTERM → drain completes, in-flight request finishes, no orphan process; unit + integration + docker check green.
Milestone: **dockerized app fully runnable from a clean clone.**

**M15 — E2E (Playwright)** · `feat/e2e`
Scope: Playwright 1.65.2 on the compose stack with **test-only stubs** (mailer stub from M4, Razorpay stub from M8); flows: (1) signup (OTP read from stub mailer capture) → browse → cart → checkout (stub Razorpay) → order history → receipt download; (2) admin: login → inventory edit → order status change → agent assign; (3) error paths: 409 stock conflict, 429 rate limit, 401/redirect page gating, webhook replay rejection; CI gains the E2E stage.
Files: `playwright.config.ts`, `tests/e2e/**`, CI workflow E2E stage.
AC: all 3 flows green in CI; no live external service contacted (network-allowlist assertion: only localhost); stub config rejected under prod env (config validation asserted in suite); NFR-008 latency smoke (p95 < 300 ms API / < 1 s pages) recorded.
Milestone: **full verification matrix green** (lint, typecheck, build, unit, integration, E2E).

**M16 — Parity Table + Final Docs** · `docs/parity`
Scope: finalize the parity table below into `docs/` (placement per coordinator); final docs sync (README fully unmarked incl. docker quickstart, CHANGELOG, TASKS/MEMORY by coordinator); close remaining findings; reviewer + security-auditor sign-off (zero open critical/high).
AC: parity table covers 60/60 routes + F1–F14 + named defects with fix/deviation evidence; README has no stale "planned"; every top-level acceptance criterion evidenced.
Milestone: migration complete.

**Test strategy.** No live external services anywhere. Real: Postgres + Redis via compose (app dependencies, not external services). Stubs (test-only, config fail-fast rejects them in prod — stubs impossible to enable in production): mailer stub transport (M4), Razorpay stub client + webhook-signing helper (M8). Playwright (M15) drives the full stack against stubs. ioredis `protocol: 2` wherever legacy RESP2 reply shapes are relied on (TECH-STACK note).

**Defect coverage (named modules).**

| Defect | Sev | Module | Closed by |
|---|---|---|---|
| N1 receipt IDOR | high | M9 | owner-or-admin check → 404 for foreign ids |
| N2 per-worker SSE | high | M13 | Redis pub/sub, multi-replica safe |
| N3 brute-forceable OTP | high | M5 | 5-attempts/flow DB counter → 429, lockout |
| N4 plaintext OTP in logs | high | M5 (M4) | salted hash only; allow-listed logging |
| N5 plaintext OTP in DB | high | M3 schema + M5 enforce | `otp_hash`/`otp_salt`; no plaintext column |
| N6 live SendGrid key in scripts | high | M4 (M1) | no SendGrid dep/code/keys; scripts not ported |
| N8 admin `session_version` AttributeError | high (latent) | M3 column + M5 validation | column on admins; validation reads it |
| N9 concurrent-checkout oversell | high | M8 | atomic conditional decrement → 409 |
| N24 freebie computation | med | M8 | `tiers × free_qty_g` + env trigger |
| N25 cancel never restores stock | high | M9 | exact one-time restore from `order_items.qty_g` |

Remaining N-defects (N7, N10–N23, N26–N30): closed by construction — the new app is written to spec, no legacy code is ported (e.g. N7 payload blob: no such column in M3 schema); reviewer + security-auditor re-verify at M16.

**Feature (F1–F14) coverage.**

| F | Module | Resolution |
|---|---|---|
| F1 no server-side page gating | M5 (guards applied by every page module at build) | `requireUser()`/`requireAdmin()` server-side |
| F2 double session-version check | M5 | by construction — single session middleware |
| F3 nonstandard receipt gate | M9 | normalized owner-or-admin check |
| F4 receipt email NameError | M9 | works in new code, integration-tested |
| F5 webhook payment.succeeded no-op | M8 | reconstructs order from pending-checkout key |
| F6 webhook payment.failed cancels in-flight | M8 | API-CONTRACTS two sub-cases (OQ-1) |
| F7 committed `.env` with live keys | M1/M14 | new repo; `.gitignore` `.env`; no legacy `.env` ported |
| F8 root-level module shadowing | by construction | nothing ported from legacy root |
| F9 SendGrid dead dependency | M4 | not included anywhere |
| F10 render.yaml env omissions | M1/M14 | `.env.example` is the complete normative list |
| F11 docs/code mismatch | N/A | legacy docs not ported |
| F12 seed contains PII/hashes | M3 | fully synthetic seed |
| F13 ID collision risk | by construction | fresh serial PKs, no count-based IDs |
| F14 product image route unchecked | M6 | extension/type check, no traversal |
**Parity table (60/60 legacy routes).** The new app keeps legacy URL paths 1:1; `<param>` becomes a `[param]` dynamic segment. Only deviations: route 1 (path change per DEPLOYMENT.md) and route 18 (F14 checks added).

| Legacy routes (#) | New equivalent | Module | Notes |
|---|---|---|---|
| 1 GET /health | GET /api/health | M2 | deviation: new canonical path, 503-unready |
| 2–3 GET /, /presentation | same | M1 | OQ-7 copy verbatim |
| 4–5 GET /login/<role>, /register | same | M5 | |
| 6 GET /dashboard | same | M5 | server-gated (F1) |
| 7 GET /admin/dashboard | same | M10 | SSE toasts from M13 |
| 8–10 GET /profile, /settings/security, /reset-password | same | M5 | OQ-2 logout-card copy |
| 11–13 GET /shop, /cart, /orders | same | M6/M7/M9 | |
| 14–17 GET /admin/{inventory,users,orders,analytics} | same | M6/M11/M10/M12 | |
| 18 GET /product_images/<filename> | /product_images/[filename] | M6 | F14 extension/type checks |
| 19–25 POST /api/auth/{login,logout,register,register/verify,register/resend-otp,password-reset/request,password-reset/confirm} | same | M5 | |
| 26 GET /api/admin/me | same | M10 | |
| 27–28 GET+PATCH /api/users/me | same | M5 | |
| 29–31 POST/PATCH /api/users/me/password/{send-otp,resend-otp,change} | same | M5 | |
| 32 GET /api/admin/inventory | same | M6 | 60 s cache, global trigger |
| 33 GET /api/products | same | M6 | public, 60 s cache |
| 34–35 PATCH /api/products/<veg_id>, /api/promo-items/<vf_id> | [id] segments | M6 | |
| 36–39 POST/GET /api/cart*, PATCH/DELETE /api/cart/items/<item_id> | [item_id] | M7 | 409 while checkout pending |
| 40–41 POST /api/checkout/{razorpay-order,verify} | same | M8 | |
| 42 GET /api/orders | same | M9 | own orders only |
| 43–44 GET /api/admin/orders{,/page-data} | same | M10 | |
| 45 GET /api/admin/orders/stream | same | M13 | SSE via Redis pub/sub |
| 46 PATCH /api/admin/orders/<order_id>/status | [order_id] | M10 | |
| 47 POST /api/admin/orders/promote-slot | same | M10 | |
| 48–49 POST /api/orders/<order_id>/cancel/{send-otp,verify} | [order_id] | M9 | N25 stock restore |
| 50 DELETE /api/admin/orders/<order_id> | [order_id] | M10 | soft delete, no stock restore (OQ-4) |
| 51 GET /api/admin/orders/active | same | M10 | 30 s cache |
| 52 POST /api/admin/cache/clear | same | M12 | |
| 53 PATCH /api/admin/orders/<order_id>/agent | [order_id] | M10 | |
| 54–55 GET /api/orders/<order_id>/receipt, POST …/receipt/email | [order_id] | M9 | N1 gate; F4 fix |
| 56–58 GET /api/admin/users{,/search,/<user_id>} | [user_id] | M11 | |
| 59 GET /api/admin/analytics | same | M12 | 120 s; excludes cancelled + soft-deleted |
| 60 POST /api/webhook/razorpay | same | M8 | HMAC + replay window |

**M3 module list (compact).** M1 scaffold → M2 config+health+headers → M3 DB+migration+seed → M4 mailer → M5 auth → M6 catalog → M7 cart → M8 checkout+payments+webhooks → M9 orders+cancel+receipts → M10 admin orders → M11 admin users → M12 admin analytics+cache → M13 SSE → M14 Docker+delivery → M15 E2E → M16 parity+final docs. Dependencies are strictly linear (each module builds on the previous); M13 is the only module that needs 2 replicas in its integration test.

## Files in scope
- Entire repo except `legacy-fresh-picks/` (new Next.js app, Docker, tests, docs).
- `legacy-fresh-picks/` read-only; only its static assets/scripts may be copied as new files into the app (static/ already imported to `public/`).
- Per-module union: root config (`package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `playwright.config.ts`, `drizzle.config.ts`, `.env.example`, `.dockerignore`, `Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`); `src/app/**` (18 page shells + API route handlers); `src/components/**`; `src/lib/**` (config, session, auth, rate-limit, mail, cache, cart, checkout, orders, payments, realtime); `src/db/**` (schema, client, seed); `src/instrumentation.ts`; `drizzle/**` (baseline migration); `public/fonts` (existing, used by pdfkit); `scripts/verify-boot.sh`; `tests/**` (unit, integration, e2e, test-only stubs).
- Docs touched at M16: `README.md` (final unmark), `CHANGELOG.md`, parity table placement; `docs/TASKS.md` + `docs/MEMORY.md` are coordinator-owned (not edited by module agents).

## Acceptance criteria
- [ ] Every legacy route/feature ported, or recorded as deviation with user approval
- [ ] Lint, typecheck, build, unit, integration and Playwright E2E pass (signup → browse → cart → payment → order history; admin manages products, stock, orders)
- [ ] `docker compose up` from clean clone + `.env`: app + DB up, migrated, seeded, health check green
- [ ] Production image multi-stage, non-root, pinned bases, health checks, no secrets, legacy excluded
- [ ] Parity table: every legacy route/feature → new equivalent or recorded deviation
- [ ] Zero open critical/high findings (reviewer + security-auditor)
- [ ] Docs synced; `docs/TASKS.md` and `docs/MEMORY.md` current
- [ ] All 16 modules (M1–M16) shipped on dedicated branches with module ACs evidenced; app runnable after each module (milestone verified)
- [ ] Named defect coverage evidenced: N1→M9, N2→M13, N3→M5, N4→M5, N5→M3+M5, N6→M4, N8→M3+M5, N9→M8, N25→M9 (plus N24→M8); F1–F14 resolved per Plan table
- [ ] Carry-forwards done: security-auditor confirms bcrypt.compare timing-safety (SECURITY.md L205) in M5; Razorpay CSP subdomains confirmed in M8; OQ-2 logout copy ("End your current session.") + 4 a11y fixes (OQ-6) present
- [ ] Test-only stubs (mailer, Razorpay) cannot be enabled in production (config fail-fast asserted in tests)
- [ ] README "planned" markings unmarked at M1 (dev parts) and M14 (docker quickstart)

## Context summary
2026-12-07: **PLAN PHASE COMPLETE.** Doc cycle 10/10 (6-commit queue 0886e57→1bc2d6b; A-3 verification pass passed: cross-doc consistency all green). M3 plan (16 modules M1–M16) delivered + **APPROVED at the mandatory plan-approval gate** → ADRs 0001–0005 → `accepted` (commit 102b28f); records synced (commit 8fb3570); **first push to origin/main succeeded** (local = remote = 8fb3570, tree clean, full history on origin).
2026-12-12: **INFRA-001 + INFRA-002 done** (CI/Node 24, Next.js 15→16, eslint 9→10, drizzle-kit 1.0-rc.6, npm audit clean); all merged to main+origin. **M1–M4 code verified complete** in repo (scaffold, config+health, DB+seed, mailer); M5 (Auth) started — task file at `.agents/tasks/module-5-auth.md`. Auth utilities (bcrypt, session, OTP) present; login/register/verify-otp/logout API routes exist but incomplete (OTP email not sent, register doesn't create user). Implementation on `feat/auth` branch.

## Evidence
- 2026-12-05: user answered D1–D4 (all approved; D2 amended) + OQ-1–6 (values in Decisions). Server restart killed the in-flight DB.md architect before any write — `docs/DB.md` re-verified as pristine template, HEAD re-verified 39daed8 via `.git/refs/heads/main`; nothing lost.
- architect (decision lock): `docs/PRD.md` 258→264 lines (D1–D4 APPROVED, D2 amendment verbatim; OQ-1–6 RESOLVED; NFR-008 filled; NFR-003 locked; FR-018/FR-025/FR-030 updated; FR-006 cross-ref; new approved-deviations section; A4/A5 reconciled; legacy seed parity spot-checked: seed.py free items min_trigger_amt 500.0) + `docs/TECH-STACK.md` (Node 22.23.5→24.23.0, TS 5.9.3→6.0.3, base image →24.23.0-alpine; all verified live 2026-12-05 via npm dist-tags + manifest/404 probes, nodejs.org/dist/latest-v24.x, Docker Hub tag API; npm `latest`=7.0.2 exists but 6.0.3 = latest stable 6.x per decision, 7.x out of scope). Freebie mechanism = env var (not DB row). Flagged follow-ups (carried in Next step): ARCHITECTURE.md drift (stale assumption markers + old base-image ref ~line 112) → sync in flight; @types/node 22.20.7 vs Node 24 (coordinator: bump to 24.x); DB.md soft-delete + free_items column call; SECURITY carries NFR-003; DEPLOYMENT `.env.example` gets FREEBIE_TRIGGER_AMOUNT.
- implementer (commit): 8e653c3 `Docs: Lock user decisions in PRD + TECH-STACK` (exactly docs/PRD.md + docs/TECH-STACK.md) + fe150a4 `Chore: Sync task record + project memory` (exactly the 3 record files), on top of 39daed8, `git status` empty after, no push (command list in report).
- architect (drift sync): `docs/ARCHITECTURE.md` 11 targeted edits — D1–D4/OQ-1–6 markers → APPROVED/RESOLVED with locked values (L132–142 block), base image → node:24.23.0-alpine (L112), FREEBIE_TRIGGER_AMOUNT in config row (L43) + D2 amendment (L134), cart persistence (L39/L82/L137), soft delete (L140), rate-limit/latency rows synced; grep-verified zero stale markers (2 residual "pending" hits are legitimate order-state/shutdown wording) and zero Node-22/TS-5.9 refs. `docs/TECH-STACK.md`: @types/node 22.20.7 → 24.19.4 (registry-verified: dist-tag latest=26.6.11 out of scope; range `24` → 24.19.4; only L13 + one note bullet changed). ADRs untouched (still `proposed`).
- implementer (commit): 841bcd4 `Docs: Sync ARCHITECTURE.md to locked decisions + bump @types/node` (exactly docs/ARCHITECTURE.md + docs/TECH-STACK.md) + 1ec377d `Chore: Sync task record + project memory` (2 record files — task file + MEMORY.md; docs/TASKS.md had no pending changes, verified last touched in fe150a4, ratified by coordinator), on top of fe150a4, `git status` empty after, no push.
- implementer (commit): c4dbd93 `Docs: Fill DB.md (data model)` (exactly docs/DB.md, 272 insertions) + a1d4186 `Chore: Sync task record + project memory` (exactly the 3 record files), on top of 1ec377d, `git status` empty after, no push.
- implementer (commit): 667241c `Docs: Fill API-CONTRACTS.md` (exactly docs/API-CONTRACTS.md, 532 insertions) + 6c3b3cb `Chore: Sync task record + project memory` (exactly the 3 record files), on top of a1d4186, `git status` empty after, no push. Note: first attempt at commit 2 blocked correctly — TASKS.md had no pending changes until the coordinator added the cycle's follow-ups; re-delegated with all 3 files modified.
- architect (DESIGN.md, doc 7/10): ~470-line exact-replica UI spec — 8 sections, 60/60 route-mapping rows, 18 screens with all fixed states (409 stock + rollback, 429 + retry_after, 15-min expired checkout, payment.failed, soft-deleted excluded from all views, OTP register/verify), tokens from verified legacy CSS, per-template media-query table, a11y gaps flagged, SSE per ADR-0003 (id dedupe, 25 s keepalive, Last-Event-ID resume). 8 open questions OQ-1–OQ-8 need user confirmation. Coordinator verification (2026-12-06): 8 sections + owner line intact, 60 numbered rows, fixed-state greps all present; found one doc conflict — DESIGN:177 claimed stock restore on admin DELETE vs API-CONTRACTS:373 explicit no-restore (FR-021 restore belongs to user cancel/verify) → fix delegated to same architect session.
- implementer (commit, 2026-12-06): c7baa8d `Docs: Fill DESIGN.md` (exactly docs/DESIGN.md, +449) + 964f2b3 `Chore: Sync task record + project memory` (3 record files), on top of f09ae4a; pre-check matched (4 expected modified files, nothing under gitignored legacy-fresh-picks/); tree clean after; no push (only local git commands run).
- User OQ answers (DESIGN.md OQ-1–OQ-8, 2026-12-06): OQ-1 = PRD holds + clarify contract clause; OQ-2 = FIX the legacy copy bug (user-approved deviation); OQ-3 = approve 404/403 pages as specified; OQ-4 = no UI display confirmed; OQ-5 = 6+ digit inputs approved; OQ-6 = include the 4 a11y fixes; OQ-7 = update /presentation content (user approved coordinator's draft copy); OQ-8 = client-side PDF dropped. (OQ-4–OQ-8 lost to question-tool truncation on first pass; re-asked and all received.)
- implementer (commit attempt, 2026-12-06): BLOCKED — baseline verified (branch main, HEAD 964f2b3, exactly the 5 expected modified files, nothing under legacy-fresh-picks/); staged docs/DESIGN.md + docs/API-CONTRACTS.md for Commit 1; `git commit -m "Docs: Apply OQ-1–OQ-8 decisions"` was DECLINED by the user at the permission layer; no commits made; index still holds the two staged files; Commit 2 not attempted. Escalated to user: decline intentional or accidental.
- User (2026-12-06): confirmed the commit decline was ACCIDENTAL — re-run of both commits approved. Re-run queued after SECURITY.md verification (strict serial: architect in flight).
- architect (SECURITY.md, doc 8/10, 2026-12-06): all 5 sections filled (5 `##` + 27 `###`, ~200 lines; owner line intact). Hashing DECIDED: node:crypto scrypt N=2^17, r=8, p=1, keylen 32, 16-byte random salt, **maxmem 256 MiB required** (Node default 32 MiB throws at 128·N·r), async only, `timingSafeEqual`, self-describing `scrypt$N=…,r=8,p=1$<salt>$<hash>` format (~121 chars fits varchar(256)); PBKDF2 excluded (FR-007 fix clause names legacy pbkdf2:sha256 as the defect); argon2/bcrypt left as **OQ-SEC-1** (new native package → user approval; recommendation: keep scrypt). Sessions: `fp_session` HttpOnly/Secure/SameSite=Lax, 4 h abs (`SESSION_TTL_HOURS`), HMAC-SHA256 via **`SESSION_HMAC_SECRET` = NEW secret → OQ-SEC-2** (user approval; rotation forces all re-logins); validation order signature→expiry→`session_version`; Redis down → auth falls back to direct DB read, rate limits + webhook nonce fail closed (503/reject, Razorpay retries self-heal). NFR-003 exact: login 5/15 min per account+IP (Redis), OTP verify 5/flow (DB counter → 429), OTP send 3/hr/email (Redis), reset 3/hr/email (Redis); 429 = `retry_after` + `Retry-After`. Defect table: exactly 9 rows (F1, N1, N3–N6, N8–N10) with legacy refs. Headers via built-in `headers()` (no helmet); CSP Razorpay subdomains to confirm at implementation. Coordinator verification on disk: owner line L3; scrypt params L9–16; rate-limit table rows L117–120; S2 rule L168; OQ-SEC-1/2 entries L198–199; SESSION_HMAC_SECRET L46/L158. **DB.md L163 drift CONFIRMED on disk:** "salted hash of the 4-digit code" vs locked 6+ digits (FR-002/FR-006) → fix included in the DEPLOYMENT pass (own commit).
- User (2026-12-06, SECURITY gate): OQ-SEC-1 = **USE BCRYPT** (new package approved → TECH-STACK.md pin required; SECURITY.md hashing decision flips scrypt→bcrypt, OQ-SEC-1 RESOLVED); OQ-SEC-2 = **APPROVED** (SESSION_HMAC_SECRET added as the 4th secret — .env only, name in `.env.example`; rotation ⇒ all sessions re-login; OQ-SEC-2 RESOLVED).
- architect (DEPLOYMENT.md + bcrypt pass, 2026-12-06): DEPLOYMENT.md 135 lines, 4 sections filled — environments + normative `.env.example` block (3 legacy key groups + SESSION_HMAC_SECRET + SESSION_TTL_HOURS + FREEBIE_TRIGGER_AMOUNT + MAILER_PROVIDER/SMTP/Resend + Razorpay trio + WEBHOOK_REPLAY_WINDOW_SECONDS + APP_URL; names only; legacy-exclusion + no-rotation + fail-boot rules); Dockerfile multi-stage deps→build→runner on node:24.23.0-alpine, standalone, non-root, no secrets baked, `.dockerignore` excludes legacy, bcrypt 6.0.0 prebuild note (no Docker compile toolchain); compose app + postgres:16.16-alpine + redis:7.4-alpine, 3 healthchecks, service_healthy ×2, boot flow = config fail-fast → pools → drizzle migrate → seed-if-empty → serve, SIGTERM drain 10–30 s; CI lint→typecheck→build→unit→integration→E2E, zero live external services, stubs rejected in prod; release `fp:<short-sha>` tags, deploy only on user approval, forward-only DB baseline, RPO ≤ 24 h / RTO < 1 h; `/api/health` (503 unready) + automated boot verification (PRD end-state) + allow-listed logs (no PII/secrets/OTP/tokens). SECURITY.md: bcrypt cost 12 decision (L9–12: `$2b$` 60-char format, 72-byte truncation, async-only), scrypt demoted to superseded note (grep scrypt = exactly 1 hit), OQ-SEC-1/2 RESOLVED (L197/198), "user approval required" = 0 hits, S1/S14 updated; **L205 audit note: bcrypt.compare comparator not guaranteed timing-safe per v6.0.0 README → security-auditor to confirm implementation detail during build**. TECH-STACK.md: bcrypt 6.0.0 row (L20) + NAPI/prebuild note (L40) — npm `latest` registry-verified 2026-12-06; `prebuilds/linux-x64/` ships glibc+musl `.node` binaries → alpine needs no toolchain. DB.md: L163 only → "6+ digit". Coordinator verification on disk: full DEPLOYMENT.md read + greps on all 4 files; owner lines intact; no TODOs/placeholders; no other files touched.
- coordinator (2026-12-07, post-restart git check via explore): server restart cancelled the first 6-commit run at 0/6 — HEAD still `964f2b3` on `main`, reflog shows no commit entries after baseline (last entry no-op reset → index clean), all 9 expected files remain modified on disk with verified content (bcrypt pin TECH-STACK L20/L40; 8× RESOLVED in DESIGN; SESSION_HMAC_SECRET in DEPLOYMENT; DB.md L163 "6+ digit"); `legacy-fresh-picks/` gitignored and clean. User approved (2026-12-07): re-run the 6-commit queue, then proceed straight to M3 (plan-approval gate still mandatory).
- implementer (commit re-run, 2026-12-07, attempt 2): six commits on top of 964f2b3 — 0886e57 `Docs: Apply OQ-1–OQ-8 decisions` (API-CONTRACTS+DESIGN), 87ffce9 `Docs: Fill SECURITY.md`, b3f6783 `Docs: Fill DEPLOYMENT.md`, d238739 `Docs: Add bcrypt to TECH-STACK`, 1707845 `Docs: Fix DB.md OTP digit wording drift`, 1bc2d6b `Chore: Sync task record + project memory` (3 record files); exact subject + file list per commit verified via `git show --stat`; `git status --porcelain` empty; no push/remote ops; CRLF warnings cosmetic (autocrlf).
- architect (OQ pass, 2026-12-06): applied all 8 user decisions — API-CONTRACTS:305-307 `payment.failed` rewritten to two sub-cases (normal: cart intact + retry; edge verify-then-webhook: cancel + stock restore, no cart to restore) — clarification only, L304/L308 untouched; DESIGN.md: S6 logout card "End your current session." + deviation note, S2 `/presentation` approved paragraph verbatim, a11y section = 4 approved fixes (OQ-6), all 8 OQ entries `RESOLVED 2026-12-06`, stale pointers (G1/G2/S1/principles) aligned. Coordinator verification on disk: grep "admin session" → 1 hit (OQ-2 entry quote only); grep "RESOLVED 2026-12-06" → 8; read DESIGN L195-229 + API-CONTRACTS L296-311; owner lines intact in both files.
- architect (API-CONTRACTS.md, doc 6/10): 43 endpoint contracts (41 legacy /api routes + health + webhook) with auth/validation/success/error shapes + conventions (error envelope keeps legacy `status` discriminator, 429 + `Retry-After`, CSRF = same-origin Origin/Referer check + SameSite=Lax, webhook HMAC-exempt, idempotency on razorpay_payment_id) + 60/60 route-mapping table. Key contract decisions: server-authoritative money; atomic stock decrement → 409 (legacy clamped to 0); freebies from DB rows `tiers × free_qty_g` (N24 fix, trigger = FREEBIE_TRIGGER_AMOUNT env); `payment.failed` → cancel + stock restore + cart persists (OQ-1); `payment.succeeded` reconstructs from pending-checkout Redis key (F5 fix); admin DELETE = soft delete (`deleted_at`/`deleted_by`, no stock restore); cancel/verify restores stock once; analytics excludes cancelled + soft-deleted (FR-033); SSE per ADR-0003 + `slot` retained, 25 s keepalive; register/verify split (no pre-verify password persistence); reset token stored hashed, no account enumeration. Every endpoint cross-checked line-by-line against legacy main_routes.py + webhook_routes.py.
- architect (DB.md, doc 5/10): 9 tables full column specs + FK/constraint/index tables + legacy→new mapping + migration strategy + seed parity. Key redesigns: OTP table = salted `otp_hash` (no plaintext) + `expires_at` + `attempts`; orders soft delete `deleted_at`/`deleted_by` (FK admins, NO ACTION) — marker is audit trail, all admin views filter `deleted_at IS NULL`; `session_version` real on users AND admins (legacy read `admin.session_version` at main_routes.py:437 with no column — latent AttributeError fixed); Float→`numeric(12,2)` (4 money columns); `CHECK (stock_g >= 0)` on products+free_items + transactional decrement pattern; `order_items.qty_g` exact stock restoration (N25); ON DELETE CASCADE order_items; `orders.timestamp`→`created_at`; 3 redundant legacy indexes dropped; **`free_items.min_trigger_amt` DROPPED** (read-only, uniformly 500.0, engine uses `FREEBIE_TRIGGER_AMOUNT`) — admin UI will show the global trigger instead of a per-item value (surfaced to user); **single fresh Drizzle baseline migration** (no Alembic replay — no live data, schema deliberately differs); rate limits: OTP-verify 5/flow in DB, others Redis TTL; pending-checkout 15-min session in Redis (no 10th table). Legacy schema re-verified against models.py + all 3 Alembic revisions.
- explore Part A: full reads of app/ routes, models, config, mail_service, generate_receipt, gunicorn.conf, render.yaml, requirements.txt, templates/, static/, docs/ → 60 routes, 9 models, 14 findings; report saved at `.agents/tasks/legacy-inventory-part-a.md`.
- explore Part B: config/scripts/migrations/tests/static/deployment + full defect audit of main_routes.py (2076 L) → 30 new findings N1–N30 (6 high: receipt IDOR, per-worker SSE, brute-forceable OTP, plaintext OTP log+DB, oversell, live SendGrid key in scripts); report saved at `.agents/tasks/legacy-inventory-part-b.md`.
- implementer (git setup): init on `main`, remote origin added, `.gitignore` (12 sections incl. `/legacy-fresh-picks/`), 6/6 ACs verified, zero commits, nothing inside legacy touched.
- implementer (static import): 74 files copied `static/` → `public/` byte-identical (0 size mismatches vs pre-copy baseline), `public/ASSETS.md` written (per-dir tables, 17,230,183 bytes total), source unchanged, no commit. Note: VF1001.jpeg==V1013.jpeg and VF1002.jpeg==V1012.jpeg (reused images).
- implementer (commit): 39daed8 `Docs: Fill ARCHITECTURE.md + ADRs 0001-0005` — exactly the 6 files (+316), clean staging, no push; `docs/adr/0000-template.md` already tracked from scaffolding commit (unchanged). Sync pattern adopted: coordinator-owned files (task file, MEMORY.md, TASKS.md) committed via a small `Chore: Sync task record + project memory` commit at each doc cycle.
- architect (doc 4/10 ARCHITECTURE + ADRs): `docs/ARCHITECTURE.md` 152 lines, all 10 headings, src/ layout table; 5 ADRs `docs/adr/0001–0005` (all `proposed` — user sets `accepted` at plan gate): 0001 Drizzle over Prisma, 0002 pdfkit over @react-pdf (DejaVu/fonts in public/fonts), 0003 Redis pub/sub for admin SSE, 0004 session = signed stateless cookie + session_version (over Redis session store), 0005 mailer abstraction (SMTP/Resend, attachments for receipt email). Full obligation→mechanism coverage (14 rows: OrderService recompute + atomic stock, AuthOtp/AuthReset services, WebhookService HMAC+nonce idempotent, CacheService authz-aware, src/lib/config + instrumentation.ts fail-fast, eager/IN-set queries, logger/health/SIGTERM drain, vitest+Playwright stubs-rejected-in-prod). D1–D4/OQ-1–6 carried as marked working assumptions.
- implementer (backfill commits): 6 commits on `main`, 233 files, clean status, no push — 5ac3626 `Chore: scaffolding` (153: agent config + docs templates + adr/0000-template), f2ac731 `Assets: public/` (75), 2cf0e81 `Docs: TECH-STACK`, 0457f48 `Docs: README`, 8c93ff6 `Docs: TASKS+MEMORY`, 03ccd50 `Docs: PRD`. Identity from existing global config (not invented); `legacy-fresh-picks/` confirmed untracked.
- architect (doc 3/10 PRD.md): 258 lines, 8 template sections intact; 37 FRs (all Must, observable ACs incl. non-happy-path, F/N cross-refs); 12 NFRs (NFR-008 latency target open → user); 60/60 legacy route coverage table; drops D1–D4 (SendGrid, dead `_apply_freebies`, legacy root test scripts, in-process SimpleCache fallback) all marked pending user approval; OQ-1–6 parked for plan gate (webhook payment.failed, rate limits, latency target, order deletion hard/soft, key rotation, TS/Node versions); DoD = verification matrix + offline tests + parity table + Docker end-state + zero open critical/high.
- implementer (doc 2/10 README.md): 80 lines, all 8 sections in order, 21 version/image tokens all cross-checked present in TECH-STACK.md (none invented), "planned" markings verified (quickstart, src/ row, 7 dev commands), secret scan clean (2 false positives), git status unchanged, 0 commits.
- architect (doc 1/10 TECH-STACK.md): 17 layers locked to registry-verified versions — Next 15.5.29, React 19.3.0, TS 5.9.3, Drizzle 0.45.4 + drizzle-kit 0.31.11 on postgres.js 4.2.0 (ORM chosen; ADR deferred to ARCHITECTURE step), ioredis 6.1.1, Razorpay 2.9.8, Resend 6.41.0 + nodemailer 10.6.3, pdfkit 0.21.0, vitest 5.1.2, Playwright 1.65.2, eslint 9.39.5 (forced by eslint-config-next peer range), Bootstrap 5.3.2; images pinned postgres:16.16-alpine / redis:7.4-alpine / node:22.23.5-alpine (multi-stage, non-root). 4 verified missing stack-* refs recorded + escalated to user: stack-redis, stack-razorpay, stack-resend, stack-drizzle. Open questions (default: keep): TS 5.9.3 vs 6.0.3; Node 22 (maintenance) vs 24 (active LTS). Implementation note: ioredis `protocol: 2` wherever legacy RESP2 reply shapes are relied on.
- architect (M3 migration plan, 2026-12-07): Plan/Files-in-scope/Acceptance-criteria sections filled in task file only — 16 feature-sized modules M1–M16 (scaffold → config+health → DB+baseline migration+seed → mailer → auth/OTP → catalog → cart → checkout+payments+webhooks → orders+cancel+receipts → admin orders/users/analytics → SSE (Redis pub/sub) → Docker → Playwright E2E → parity+final docs), strictly linear, app runnable after each (milestone per module); per-module scope+files+observable ACs+branch; gates lint/typecheck/build/unit (+integration M3+, docker boot M14, E2E M15); test strategy = compose Postgres+Redis real, mailer + Razorpay stubs test-only (prod config fail-fast rejects); defect table N1→M9, N2→M13, N3→M5, N4→M5, N5→M3+M5, N6→M4, N8→M3+M5, N9→M8, N24→M8, N25→M9; F1–F14 table; 60/60 route parity table (2 recorded deviations: /health→/api/health, F14 image checks); carry-forwards embedded (bcrypt.compare timing audit in M5 per SECURITY.md L205; Razorpay CSP in M8; OQ-2 copy + OQ-6 a11y in M1/M5; M13 needs 2 replicas in integration test). Coordinator on-disk verification: read Plan L31–203 + Files-in-scope L205–209 + AC L211–223 — all 16 blocks, 3 tables, section boundaries intact; non-plan sections untouched.

## What failed
(none)

## Failure reason
(none)

## Fix attempts
(none)

## Review findings
| Severity | Source | Finding | Status |
|---|---|---|---|

## Security audit
Required: yes

## Documentation sync
| File | Result |
|---|---|
| docs/TASKS.md | updated (M1 done, M2/M4 in-progress, follow-ups refreshed 2026-12-05) |
| docs/MEMORY.md | updated (kickoff entry; decision lock 2026-12-05) |
| docs/PRD.md + docs/TECH-STACK.md | decision lock committed 2026-12-05 (8e653c3) |
| docs/ARCHITECTURE.md | 2026-12-05 drift sync committed (841bcd4; @types/node 24.19.4) |
| docs/DB.md | 2026-12-05 committed (c4dbd93; 9 tables, 272 lines) |
| docs/API-CONTRACTS.md | 2026-12-05 committed (667241c; 43 contracts, 60/60 mapping) + payment.failed two-subcase clause (OQ-1) → committed 0886e57 |
| docs/DESIGN.md | 2026-12-06 committed (c7baa8d, +449; 60/60 mapping, 18 screens) + OQ-1–OQ-8 pass (8× RESOLVED) → committed 0886e57 |
| docs/SECURITY.md | 2026-12-06 filled + **bcrypt cost 12** (user-approved) + OQ-SEC-1/2 RESOLVED + bcrypt.compare timing-safety audit note → committed 87ffce9 |
| docs/DEPLOYMENT.md | 2026-12-06 filled (135 lines: `.env.example` spec, compose + healthchecks, multi-stage non-root image, CI stages, rollback + RPO/RTO, `/api/health`) → committed b3f6783 |
| docs/TECH-STACK.md | 2026-12-06 bcrypt 6.0.0 pin added (registry-verified; NAPI prebuild note — no Docker toolchain needed) → committed d238739 |
| docs/DB.md | 2026-12-06 L163 fixed to "6+ digit" (FR-002/FR-006 drift) → committed 1707845 |
| Records (task file + docs/MEMORY.md + docs/TASKS.md) | Synced 1bc2d6b (2026-12-07); re-synced after A-3 verification pass (pending commit) |

## Handoff notes
- Legacy inventory split into 2 runs (single-session attempt died on output token limit twice; limit since raised). Both DONE: Part A → `.agents/tasks/legacy-inventory-part-a.md` (60 routes, 9 models, F1–F14); Part B → `.agents/tasks/legacy-inventory-part-b.md` (config, scripts, migrations, tests, static 74 files, deployment, N1–N30, 6 high).
- User directive (2026-12-04): work in small logical steps — one small task per delegation, verify between steps, feature by feature. Onboarding docs therefore go one doc per delegation in the locked order.
- Doc 1 (TECH-STACK.md) done; versions are locked there — all later docs/code must match it (no new unverified versions). Missing stack-* refs (redis, razorpay, resend, drizzle) are known gaps: proceed with official docs, mark unverified claims unverified.
- architect (ADR gate, 2026-12-07): ADRs 0001–0005 status line → `accepted (2026-12-07, M3 plan gate)`, one consistent format, exactly 5 changed lines; 0000-template.md untouched; post-edit grep: 0× `proposed` in 0001–0005, 5× `accepted`.
- implementer (plan-phase commits + push, 2026-12-07): pre-check clean (exactly the 8 expected dirty files, HEAD 1bc2d6b, branch main, origin verified). Commit 1 `102b28f` `Docs: Record M3 plan gate acceptance for ADRs 0001-0005` (exactly the 5 ADR files, 1-line change each); commit 2 `8fb3570` `Chore: Sync task record + project memory` (exactly the 3 record files). `git push origin main` → `[new branch] main -> main`, first attempt, no force. Post-verify: tree clean, `origin/main` = local `main` = 8fb3570; full local history (13 commits) now on origin. `legacy-fresh-picks/` never staged.

## Next step
2026-12-12: **M5 (Auth) implementation in progress.** Task file: `.agents/tasks/module-5-auth.md`. M1–M4 code present in repo. M5 needs: rate-limit service (Redis), OTP email sending, fix existing auth routes (login/register/verify-otp to send email + create user), new routes (password-reset, password-change, resend-otp, profile API), auth pages (login, register, reset-password, dashboard, profile, settings/security), Navbar role-aware wiring, middleware updates. After M5: implementer → tester → reviewer + security-auditor, then M6 catalog.

**Current status (2026-12-12):** M1-M6 completed. M5: task file `.agents/tasks/module-5-auth.md`. M6: task file `.agents/tasks/module-6-catalog.md`. Next: M7 (Cart) - `feat/cart`.

## Decisions and approvals
- 2026-12-04: user approved full migration scope (plan approval completed 2026-12-07 — see below).
- 2026-12-04: user approved copying only Razorpay, email-API and SMTP keys from legacy `.env`.
- 2026-12-04: user approved `git init` (branch `main`) + adding remote https://github.com/Wolfrahh-Wolf/Fresh-Picks-Next.git; NO initial commit yet (first commit after onboarding docs are in place). Push still needs explicit approval.
- 2026-12-04: `legacy-fresh-picks/` stays local-only (untracked) — it goes in `.gitignore`; nested `.git` inside it is never touched.
- 2026-12-04: user approved copying the ENTIRE legacy `static/` dir into the new repo (target: `public/`, structure preserved) + an `ASSETS.md` inventory file documenting contents.
- 2026-12-04 (commit policy, supersedes "NO initial commit yet"): user directed committing in small logical units — each onboarding doc gets its own commit as it completes; backfill commits for work already done (scaffolding, assets, TECH-STACK, README) go in right after the PRD agent finishes. Push/merge still require explicit user approval. Commit style: capitalized type + description (e.g. `Docs: Fill TECH-STACK.md`).
- 2026-12-05 (user, PRD gate): D1–D4 approved (D2 amended: freebie threshold configurable, default ₹500); OQ-1 keep cancel on payment.failed + cart persists; OQ-2 login 5/15 min per account+IP, OTP verify 5/flow, OTP send 3/hr/email; OQ-3 p95 < 300 ms API / < 1 s pages; OQ-4 admin order deletion = soft delete (approved deviation); OQ-5 no key rotation after cutover; OQ-6 delegated to coordinator → Node 24 LTS + TS 6.x (registry-verified pins land in TECH-STACK.md).
- 2026-12-07 (user, M3 plan gate): **M3 migration plan APPROVED** (16 modules M1–M16 as planned) → ADRs 0001–0005 flip to `accepted`. **DO NOT start implementation** — complete the plan phase only (ADR flip, record sync, commits) and then **push `main` to origin** (this push explicitly approved by the user). M1 (`feat/scaffold`) starts only on the user's explicit go-ahead.

## Open questions
- RESOLVED 2026-12-05 (user answered): D1–D4 all approved — D2 with amendment (freebie trigger amount must be configurable, updatable later; current value ₹500). OQ-1: keep cancel on payment.failed; cart must persist. OQ-2: accept proposed rate limits. OQ-3: accept proposed latency (industry standard). OQ-4: soft delete (user-approved deviation from legacy hard-delete parity). OQ-5: no key rotation after cutover. OQ-6: user delegated to coordinator → coordinator decision: Node 24 (active LTS) + TS 6.x latest stable. Rationale: Dockerized deployment is host-agnostic (pinned base image matters, not host platform support); Render and Railway both fully support Docker; change is cheap before any code exists.
- RESOLVED 2026-12-05 (coordinator, per OQ-6 delegation): @types/node 22.20.7 → latest 24.x to match the Node 24 runtime (architect registry-verifies the exact pin at the ARCHITECTURE-sync task).
- RESOLVED 2026-12-06 (user): OQ-4 PRD wording stays AS-IS — user declined the wording fix (the "deviation from legacy hard-delete" framing is kept); soft-delete decision unchanged, no PRD touch required.
- Missing stack-* refs (redis, razorpay, resend, drizzle) — user notified; proceed with official docs meanwhile.

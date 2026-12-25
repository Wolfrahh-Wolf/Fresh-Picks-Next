# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **M6 Catalog** — shop page (DESIGN S9), product image route with path traversal prevention (F14), admin inventory page (S7), CacheService (Redis-backed, TTL 60/30/120 per endpoint), GET /api/products (public, 60s cache), GET /api/admin/inventory (admin, 60s cache), PATCH /api/products/[id] (stock/price/validity), PATCH /api/promo-items/[id] (free-item stock), CacheService invalidation on PATCH
- **Drizzle migration pipeline** — committed generated baseline migration (9 tables; journal + snapshot under `src/db/migrations/`); schema changes are generated with `npm run db:generate` and applied with `npm run db:migrate` (docs/DB.md "Migration workflow", docs/DEPLOYMENT.md "Database migrations"); fresh-DB migrate verified idempotent
- **Redis connection regression tests** — 6 tests proving idempotent-connect behavior (deterministic fail-before/pass-after)
- Unit test for multi-field `PATCH /api/users/me` contract
- **OTP id allocation module** — `src/lib/ids`: numeric-aware max-scan over the text `user_id` column (FR-036), username/email family guard, in-transaction allocation, PK-scoped conflict retry (acts only on `users_pkey` violations) (2026-12-21)
- **OTP flow test hardening** — cookie-attribute pins (HttpOnly/Path/SameSite on issue and clear) and SUBSTRING lookup SQL-shape pin (2026-12-21)
- **Boot-time env validation** — environment validation wired to the Next.js boot hook (`src/instrumentation.ts`); production fails fast naming the missing variable, dev/test warns and continues (2026-12-24)
- **M9 Orders, Cancellation & Receipts** — user orders list API (`GET /api/orders`, owner-only, newest-first, soft-deleted excluded); OTP-based order cancellation (send-OTP + verify endpoints, `fp_flow` cookie scoped `Path=/api/orders`, transactional stock restore inside one `pool.begin`, exactly-once Order-Placed guard; SSE deferred to M13); PDF receipt library (pdfkit + DejaVu fonts, legacy-faithful layout) with download (`GET /api/orders/[order_id]/receipt`, owner-or-admin) and email (`POST .../receipt/email`, user-role-only; mailer `attachments` extension; mailer failure → 502, never silent success); My Orders page per DESIGN S11/U4 (status badges, 3-step delivery tracker with delivered pulse, items-invoice modal, cancel-OTP modal with fee notice, receipt actions, legacy-mirrored empty state) (2026-12-25)

### Changed

- Middleware updated to exclude all image extensions (.jpeg/.jpg/.gif/.webp) and /product_images/* from session gate
- **Next 16 compat** — `middleware.ts` migrated to `proxy.ts` (export `proxy`, no `runtime: "edge"`); auth redirects verified cookieless (307 → `/login/user`)
- **CSP** — `'unsafe-inline'` added to `script-src` as user-approved interim (inline scripts blocked hydration); `'unsafe-eval'` dev-only; nonce/strict-dynamic hardening is a scheduled follow-up
- **drizzle-kit** 1.0.0-rc.6 → 0.31.11 (stable line; rc.6 broke `db:generate` via the `cockroach-core` subpath bug); `drizzle.config.ts` derives the connection URL from `POSTGRES_*` (`DATABASE_URL` optional)
- **Shop page** — server-side fetch now uses an absolute URL (`NEXT_PUBLIC_API_BASE` || `APP_URL`); silent catch replaced with `console.error`
- **Unit test infrastructure** — Node 24-compatible env stubbing (`vi.stubEnv` instead of `process.env` descriptor writes), Next 16 async `cookies()` mocks, ESM stub imports, webhook header casing; **E2E specs** aligned to current UI (heading targets, empty-cart heading role, cookieless contexts via `clearCookies`, shared accordion/sticky-offset helper in `tests/e2e/shop-helpers.ts`)
- **Playwright config** — project-level `timeout` moved out of the `use:` block (fixed TS2769 typecheck error)
- Versions verified aligned: Node 24 (`.nvmrc` / engines / CI / Dockerfile), Next 16.5.1, @playwright/test 1.65.2, drizzle-orm 0.45.4
- `.gitignore` — added `test-results/` so Playwright artifacts no longer dirty `git status` (2026-12-22)
- **GET /api/users/me** — code aligned to API-CONTRACTS/DESIGN: admin-role sessions now get the documented 403 (`Admins must use /api/admin/me`) before any DB lookup; +7 unit tests (2026-12-22)
- **Checkout order-ID allocation** — legacy in-route `generateOrderId` migrated to `nextOrderId` in `src/lib/ids`: numeric max-scan over ALL retained rows (no soft-delete filter — `ORD####` is never reused, DB.md), in-transaction per-attempt allocation, retry-once scoped to `orders_pkey` conflicts (2026-12-22)
- **E2E infrastructure** — `auth.setup.ts` honors `DATABASE_URL` (matching `src/db`); `globalSetup`/`globalTeardown` wired into `playwright.config.ts`; `global-setup.ts` refreshed to the real 10-column `users` schema (idempotent fixed-id `U-E2E-001` seed, bcrypt cost 12); `pool.end()` added to global teardown to prevent hangs (2026-12-22)
- **Spec docs aligned** — API-CONTRACTS/SECURITY/DESIGN updated to the implemented users/me 200 shape and the generic checkout 409 message per push-gate owner decision (F6/F9) (2026-12-22)
- **Razorpay stub gate → explicit runtime flag** — the 4 compile-time-baked `NODE_ENV === "test"` gates in `src/lib/razorpay.ts` replaced with `RAZORPAY_STUB === "true" && NODE_ENV !== "production"` (fail-closed: exactly lowercase `"true"` enables; default OFF; `next build` bakes production → stub branch compiled out) — activates the stub under `next dev` with zero real Razorpay API calls (closes the RES R9 runtime-allocation named gap); `.env.example` + `docs/DEPLOYMENT.md` document the flag (2026-12-23)
- **CSS architecture foundation (ADR-0007, UI-replica B0)** — design tokens consolidated into the single canonical `:root` in `src/app/globals.css`: removed the duplicate `:root` / `--bg-main` scheme from `public/css/dark-theme.css` (its three `--bg-main` consumers rewritten to `--bg-primary` — identical `#1e1e1e` values, zero visual delta); duplicate `@keyframes spin` deduplicated to one definition; the misleading `--text-muted` a11y comment corrected to record the OQ-7 ruling (legacy `#858585` kept; the `#9e9e9e` alternative noted, not adopted) (2026-12-25)

### Fixed

- GET /api/products made public per API-CONTRACTS (removed incorrect session gate)
- Product image URLs fixed from .jpg to .jpeg to match actual filenames
- PATCH /api/products/[id] removed non-existent updated_at column
- Middleware regex changed to non-capturing group for Turbopack compatibility
- Lint error removed (unused variable in PATCH route)
- **Redis (deploy risk)** — ioredis 6.1.1 `connect()` is not idempotent on the shared `lazyConnect` singleton (first connect succeeds, later ones reject "already connecting/connected") → `/api/health` 503 and false fail-closed rate-limit triggers; fixed with status-aware `ensureConnected()` / `waitForReady()` in `src/lib/redis.ts` (11 call-site swaps + 8 robustness sites)
- **PATCH /api/users/me** — SQL parameter-binding bug: postgres.js binds tagged-template interpolations as `$n` VALUES; now builds whitelisted SET fragments and passes params via `pool.unsafe(query, params)`
- **verify-otp** — session cookie `set` → `append` (the old `set()` dropped `fp_session`)
- **Cart** — explicit `FALSE` writes for `is_free` until the live dev DB receives the column default (DDL is a scheduled follow-up)
- **Register OTP flow** — completes end-to-end: `user_id` allocated via `src/lib/ids` max-scan (FR-036) replacing the missing-PK insert; verify-otp account query bound via explicit `pool.unsafe` SQL; phantom `created_at` ORDER BY (500) replaced with `ORDER BY user_id DESC` (2026-12-21)
- **Login OTP flows (user + admin)** — complete end-to-end: `fp_flow` cookie now issued at login; `Path=/api/auth` on all issuers and clears so browsers store, send, and clear it (RFC 6265) (2026-12-21)
- **Admin product stock PATCH** — SQL parameter-binding fix: SET clause built as whitelisted fragments with `$n` params (2026-12-21)
- **Malformed JSON request bodies** — 15 API routes (auth login/register/verify-otp/change-password/reset/password-reset trees, users/me patch + password, cart items + item PATCH, products admin PATCH) now return **400** `Invalid request body` with the standard error envelope instead of 500 from an uncaught `SyntaxError` on `req.json()`; one negative unit test per route (295/295) (2026-12-21)
- **Razorpay stub** — `order` → `orders` (plural) to match the real SDK client interface; call sites updated and real-assertion + SDK shape-pin tests added (2026-12-22)
- **Checkout stock check** — the affected-row count of the no-RETURNING stock UPDATE was read via result `.length` (always empty for such statements → 0), so **every purchase 409'd "items are no longer available" against a real DB — checkout could never succeed**; now reads the driver's `result.count ?? 0`; test doubles made faithful to the real driver shape and a mutation-proven regression test pins the read (2026-12-22)
- **Mailer stub guard** — the `sendEmail` guard's inner condition `NODE_ENV !== "test"` is compile-time-baked under Turbopack: under `next dev` NODE_ENV bakes `"development"` → the FATAL throw fired unconditionally → the stub return was unreachable → the documented `MAILER_PROVIDER=stub` dev recipe broke every send. Polarity flipped to `NODE_ENV === "production"` → throw (message byte-identical; zero routing changes; `checkMailerHealth` untouched); first direct `sendEmail` coverage added (pins P1–P5) (2026-12-23)
- **Proxy API auth responses (F5)** — the proxy (`src/proxy.ts`) now returns JSON auth errors for API paths instead of 307 redirects: unauthenticated user-protected `/api/*` **and** `/api/admin/*` → 401 `{"status":"ERROR","message":"Not logged in"}`; authenticated non-admins on `/api/admin/*` → 403 `{"status":"ERROR","message":"Admin only"}` (global envelope per `docs/API-CONTRACTS.md`); CSRF 403 `Forbidden: invalid origin` unchanged; page routes keep the 307 family (`/login/user`, `/login/admin`, `/dashboard`); response-shape only — the rejected request set is provably unchanged (gate conditions byte-identical, `src/lib/session.ts` untouched); +29 unit tests (`tests/unit/proxy.test.ts`; suite 355) (2026-12-23)
- **Freebie trigger default** — `getFreebieTriggerAmount()` default corrected 5000 → 500 per user ruling (2026-12-24): docs (PRD FR-018/A4/D2, ARCHITECTURE, DB, DEPLOYMENT) and all other trigger readers already specify ₹500 — unit-test default assertions aligned (2026-12-24)
- **users.email uniqueness** — `users.email` now carries a `UNIQUE` constraint (migration `0001_warm_xavin` swaps `ix_users_email` → `uq_users_email`), closing duplicate-email registration (2026-12-24)
- **E2E global teardown** — FK-safe cleanup order (cart_items → order_items → orders → users, scoped to the test user) so leftover cart rows no longer FK-block the users-delete between runs (2026-12-24)
- **Landing page styles ported (UI-replica B1, D-1/D-24)** — legacy `index.html` per-template style block (~26 `lp-*` classes + `lp-float`/`lp-bounce` keyframes + eng-card accent variants + 1024/768 responsive rules) ported 1:1 into the first CSS module `src/app/page.module.css` (ADR-0007 layer 4; convention-setter) — hero/features/engineering sections had been rendering unstyled; user-portal icon entity corrected from U+1F6F4 (scooter) to U+1F6D2 (cart) matching legacy `index.html:503` (2026-12-25)
- **Presentation page styles ported (UI-replica B2, D-2)** — legacy `presentation.html:8-204` style block (`presentation-*` hero classes, `@keyframes float`, section/pres-grid/unified-card rules + 1024/768 responsive) ported 1:1 into `src/app/presentation/presentation.module.css`; hero CTA restored to legacy inline sizing; OQ-5/S2 sanctioned content reduction stands — rules of dropped sections ported inert (2026-12-25)
- **Auth card styles + icons restored (UI-replica B3, D-8/D-12)** — legacy auth family CSS (`login.html:8-38`, `register.html:7-38`) ported 1:1 into `src/app/auth.module.css` + colocated `login.module.css` (440px card + tablet/mobile) / `register.module.css` (520px card + mobile) (ADR-0007 layer 4; shared-first import order so per-page media overrides win equal-specificity ties); login page restored role-emoji header (🛡️/🛒), all 6 bi icons, legacy alert copy + `spinner-sm` button states; register page restored ~15 bi icons, the 4-segment strength bar (`sb1`–`sb4` + missing-requirements label), the static-backdrop OTP modal (React-state overlay, house pattern) and fixed the resend request to send the required `"{}"` body (previously bodyless → 400 `Invalid request body`); client-side `validatePassword`/`validateEmail` gates removed (legacy delegates complexity to the server, `register.html:432`; strength bar gives the same guidance); hardcoded hex replaced with CSS-var tokens (D-12); internal nav links via `next/link` (lint rule; renders identical `<a>`) (2026-12-25)

### Security

- Anti-enumeration: login returns identical message for unknown user vs wrong password
- Role escalation prevention: derive role from DB OTP record, never trust client body
- OTP: 6-digit salted hash, 10-min TTL, 5-attempt brute-force protection (DB counter)
- Session: HMAC-SHA256, 4h TTL, HttpOnly/Secure/SameSite=Lax
- `session_version` bump removed from `PATCH /api/users/me` — the bump belongs to credential-change routes only (SECURITY.md / ADR-0004); all 6 credential routes still bump
- **Per-request `session_version` validation (ADR-0004)** — 8 authenticated cart/checkout/admin/product/promo routes verify the session cookie's `session_version` on every request (Redis-cached `sess:ver:*`, 60s TTL, fail-open to direct DB read); bumped/stale sessions get 401 before business logic; all 6 credential bump sites carry the mandatory cache-invalidation DEL hook (2026-12-24)
- **CSRF exemption narrowed** — state-changing (POST/PATCH/DELETE) requests are Origin-checked with Referer fallback; ONLY the Razorpay webhook is exempt (own HMAC-SHA256 auth); public paths are no longer CSRF-exempt; production requires a real `APP_URL` (missing → empty allowlist, fail-closed 403) (2026-12-24)
- **`fp_flow` cookie signing** — HMAC-SHA256 via SESSION_HMAC_SECRET (domain-separated `fp_flow|<token>:<expiry>`, timing-safe compare); tampered or unsigned flow cookies rejected (2026-12-24)
- **User-login rate-limit key** — normalized to username-only (`rl:login:user:<username>`); X-Forwarded-For rotation can no longer reset the 5/15-min budget (2026-12-24)
- **Admin-login rate-limit key** — normalized to username-only (`rl:login:admin:<username>`); raw X-Forwarded-For component removed (mirrors the D4 user-login fix; FU3 auditor finding F1); limiter contract unchanged — 5/15-min, 429 + Retry-After, fail-closed 503 (2026-12-24)
- **Change-password OTP attempts** — failed attempts now counted; capped at 5 per flow → 429 until a new OTP is requested (2026-12-24)
- **Password-reset request token** — 24 random bytes → 48 hex chars, fits `client_token varchar(48)` (was 64 chars → guaranteed insert failure/500) (2026-12-24)
- **Password-reset token hashing** — reset tokens are now stored hash-only (SHA-256); the raw token is never persisted (2026-12-24)

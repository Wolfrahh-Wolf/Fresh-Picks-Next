# Security

Owner: architect (reviewed with security-auditor). Status: draft

## Authentication & Sessions

### Password hashing (decision)

- **Algorithm: `bcrypt` (npm `bcrypt` 6.0.0 — user-approved 2026-12-06, OQ-SEC-1 resolved; pin + build note in TECH-STACK.md).** Cost factor **12**: OWASP's minimum for bcrypt is 10; cost 12 (2^12 rounds) ≈ 2–3 hashes/sec on a 2 GHz core, i.e. ~0.3–0.5 s per hash (bcrypt 6.0.0 README rounds table) — meaningfully stronger offline brute-force resistance at an acceptable login latency (login is rate-limited to 5/15 min anyway). The cost is fixed in code; raising it later rehashes on the next successful login — no migration.
- Hash: `bcrypt.hash(password, 12)` → self-describing output `$2b$<cost>$<22-char salt><31-char hash>` (60 chars total — fits `users.password` / `admins.password` `varchar(256)`); the random 16-byte salt is generated and embedded by the library. bcrypt uses only the first 72 **bytes** of the password (longer input is truncated by the algorithm).
- Verification: `bcrypt.compare(plain, stored)` — re-derives with the stored salt, returns a boolean (format mismatch → `false`, nothing thrown to the client). See the audit note on the comparator's timing safety.
- **Async API only in server code** (`bcrypt.hash` / `bcrypt.compare` — the async path runs on a thread pool); never the `*Sync` variants (they block the event loop). No memory-cap (`maxmem`-style) concern.
- **Why not PBKDF2:** FR-007 names the legacy `pbkdf2:sha256` pattern explicitly as the defect being fixed — PBKDF2 is excluded even at high iteration counts.
- Superseded candidate: the pre-decision built-in candidate was `node:crypto` scrypt (zero dependencies); struck through by user choice 2026-12-06 in favour of bcrypt.
- Legacy (informational): werkzeug `generate_password_hash(…, method="pbkdf2:sha256", salt_length=16)` → `pbkdf2:sha256:1000000$<salt-hex>$<hash-hex>` (`legacy-fresh-picks/app/main_routes.py:132`). The new database is freshly seeded — no legacy password rows are imported, so **no hash migration or compatibility layer is required**.

### Login (FR-001)

- `POST /api/auth/login` — request `{username, password, role: "user"|"admin"}`.
- `role` is a **table-lookup hint only** (which of `users`/`admins` to check). The session role is derived server-side from which table authenticated — the field can never grant a role.
- Success → session minted + the account's `session_version` is bumped. Failure → `401 Invalid username or password` (uniform — no account enumeration); no session cookie set.
- Rate limit: 5 attempts / 15 min → `429 Too many login attempts. Try again later.` (NFR-003). Key: **user login** is username-only — `rl:login:user:<username>` (FU3 D4: the raw `X-Forwarded-For` key component was removed); **admin login** is username-only — `rl:login:admin:<username>` (route-local limiter in `src/app/api/auth/login/admin/route.ts`, mirroring D4 — FU3 auditor F1, fixed 2026-12-24, commit `46341ce`).

### Registration (email OTP — FR-002)

- `POST /api/auth/register`: server-side form validation, username-uniqueness check, create the `users` row (`U####` id allocated inside the register transaction — the pre-verify insert stands, FU3 D9), mint a 6+ digit OTP stored **only** as a salted hash, send the email, and issue a signed short-lived flow cookie: `fp_flow` (10-min TTL, carries the flow's token + expiry), signed HMAC-SHA256 via `SESSION_HMAC_SECRET` under a domain-separated label (`src/lib/flow-cookie.ts`, FU3 D8). The OTP gates **flow completion, not account creation**. The schema has no `is_verified` column.
- OTP hash formula: `otp_hash = hex(SHA-256(otp_salt || ":" || code))` with a per-code random `otp_salt` (`otp_verifications`, DB.md). (DB.md L163's digit wording was legacy residue — fixed 2026-12-06 to 6+ digits per FR-002/FR-006.)
- `POST /api/auth/verify`: the full form is re-submitted with the OTP. Recomputed hash compared in constant time against `otp_hash`; success completes the flow (the account row already exists — FU3 D9: created at register). Wrong → `400 Incorrect OTP. Please try again.`; expired/missing → `400 OTP expired or not found. Please request a new OTP.`; **attempts exceeded → `429 Too many attempts. Please request a new OTP.`** (5-attempt cap per flow, `otp_verifications.attempts` DB counter; the OTP row is kept and further attempts stay 429 until expiry — FU3 commit 3). Resend re-issues the code and invalidates the old one.
- Send limit: 3 sends / hour / email (Redis). OTPs are **never logged** (fixes N4) and **never stored plaintext** (fixes N5).

### Password reset (FR-003)

- `POST /api/auth/reset/request`: keyed by email; **always `200`** with the identical body `If your email is registered, a password reset link has been sent.` for known and unknown emails (anti-enumeration). Limit: 3 requests / hour / email (Redis).
- The token is an opaque random string that appears **only in the reset-link URL** (never a cookie, never logged). Stored on the account row: `reset_token_hash = hex(SHA-256(token))` + `reset_token_expires` — 15-minute TTL, single-use.
- `POST /api/auth/reset/confirm`: recompute the token hash, constant-time compare, check expiry and unused → set the new bcrypt hash, clear the token fields, and bump `session_version` (every existing session dies — FR-005, fixes N8). Expired or already-used token → 4xx.

### Password change (FR-004)

- While logged in: old password + new password + a fresh email OTP (flow `password_change:{role}:{user_id}`, flow cookie as for registration). Wrong old password or OTP → 4xx and the password is unchanged. Success → new bcrypt hash + `session_version` bump → all existing sessions 401. Works for `user` and `admin` accounts.

### Session model (mechanism locked by ADR-0004; details owned by this doc)

- Cookie: name **`fp_session`**; attributes `HttpOnly=True`, `Secure=True` (always — no dev-mode bypass), `SameSite=Lax` (API-CONTRACTS baseline). Absolute expiry: **4 hours**, env-configurable (`SESSION_TTL_HOURS`, default 4) — ADR-0004 locks no duration.
- Payload: `subject_id`, `role`, `session_version`, absolute expiry; signed with HMAC-SHA256 using `SESSION_HMAC_SECRET`.
- `SESSION_HMAC_SECRET`: 32 random bytes (hex) from `.env` — the 4th approved secret (user-approved 2026-12-06, OQ-SEC-2 resolved); per ADR-0004, rotating it forces every session to re-login.
- Per-request validation order: **signature → expiry → `session_version` vs DB** — the version check is **cache-backed** (`src/lib/session-version.ts`, FU3 D10): key `sess:ver:<table>:<subject_id>` (e.g. `sess:ver:users:U0001`) = the current integer version; 60 s TTL; one `DEL` per bump invalidates every cookie of that subject (hook at all 6 increment sites). Redis GET failure → **fail-open to a direct DB read** (correct + logged, never 503); SET/DEL failure → noop; worst-case staleness ≤ 60 s. Hybrid state: 8 routes use the cached check, 5 legacy `users/me/*` routes still read the DB directly — migrating them is an FU backlog item.
- **Redis down: authentication falls back to a direct DB read** (ADR-0004) — auth never fails closed. Only Redis-only protections fail closed: rate limits → 503, webhook nonce path → rejected until Redis recovers (Razorpay retries make it self-healing).
- `session_version` is bumped on **login, password change, and password reset** (API-CONTRACTS) → every older cookie becomes 401. (Legacy bumped it only on reset, and the column was ORM-only with a latent `AttributeError` at `main_routes.py:437` — N8.)
- Logout: `POST /api/auth/logout` deletes the cookie (same attributes, zero max-age) → the next authenticated call gets 401.

## Authorization & Access Control

### Roles

- Two roles: `user` and `admin`. The role is carried in the session-claim payload and is **always re-checked server-side in the service layer**. The edge proxy (`src/proxy.ts`, Next 16 named export `proxy`) is a thin gate only (CSRF origin check, then session-cookie presence; `/admin/*` path → admin role) — it never makes an authorization decision on its own (ARCHITECTURE § Components).
- The `role` field in the login request is a table-lookup hint, never an authorization input (§ Authentication → Login).

### Page-level gate (fixes F1)

- All 12 protected page routes are server-gated: **no session → 307 redirect to login** (`/login/user` or `/login/admin` by path family); authenticated non-admin on `/admin/*` pages → **307 redirect to `/dashboard`**. Legacy enforced these pages only with client-side JS over `localStorage`.
- Role rendering is server-side: the navbar is rendered from the session cookie, never from client storage.

### Data ownership (fixes N1; FR-022/FR-023)

- User-scoped resources (cart, orders, receipts, profile) resolve **only** for the session's own user. A foreign id → `403 Order does not belong to this user` (or 404) with no data leaked; the same request by the owner → 200. Admin access is per-endpoint and explicit.
- **Both** receipt endpoints — PDF download **and** receipt email resend — are ownership-checked in the service before any rendering/sending (legacy checked only the email path; the PDF path was the IDOR).

### Admin scope

- Every `/api/admin/*` endpoint: no session → 401; `role=user` → 403 (`Admin only` / `Admin access required`), re-checked in the service on every request.
- `GET /api/admin/orders/stream` (SSE, ADR-0003) is admin-only — the role is re-checked at connection time.
- Client-supplied privilege and money fields (`role`, `is_admin`, prices, totals, stock) are **never read** by the server (see § Trust Boundaries → Server-authoritative values).

### 401 vs 403 (NFR-002)

- Missing, invalid, or expired session → **401**. Authenticated but not permitted → **403**. Both use the uniform error envelope (`{"status":"ERROR","message":…}`).

## Trust Boundaries & Input Validation

### Boundaries

| Boundary | Untrusted input | Controls |
|---|---|---|
| Browser → Next.js API | bodies, cookies, headers, query strings | allow-list validation (§ Input validation), CSRF origin check, rate limits, server-authoritative values |
| Browser → Razorpay checkout widget → API | postback fields (`razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`) | cryptographic signature + amount cross-check (§ Payment verification) |
| Razorpay → `POST /api/webhook/razorpay` | raw body, `X-Razorpay-Signature` header | HMAC verification, `ts`+`nonce` replay window, idempotency (§ Webhook) |
| App → mailer (Resend/SMTP) | outbound only | config read from env on first mailer access (memoized — no import-time snapshot; N10); `validateEnv()` exists but is not wired to boot (FU3 docs alignment); failures surfaced, never silent |
| Postgres / Redis → app | data rows | typed Drizzle queries; data is never evaluated as code |

### Server-authoritative values (FR-013/FR-014; fixes N9)

- Prices, line totals, and the grand total are **always recomputed from current database data** in `OrderService.placeOrder`; client-supplied prices/totals are ignored. Money is integer paise (`amount = round(cart_total * 100)`).
- **No oversell:** stock is decremented per line by conditional atomic `UPDATE … SET stock_g = stock_g - :qty WHERE stock_g >= :qty` inside one Postgres transaction; 0 affected rows → `409 One or more items are no longer available in the requested quantity.` and the whole transaction rolls back. Never clamp to 0, never a partial order (legacy decremented without a check and clamped at 0).
- Identity: the acting user id always comes from the verified session — never from the request body.

### Input validation (locked stack has no zod)

- Validation helpers live in `src/lib` and are the single place all route handlers validate: explicit enum allow-lists (`delivery_slot ∈ {Morning, Afternoon, Evening}`; known filter values — unknown values are **rejected** with `400`, legacy ignored them), `Number.isInteger` + range checks for quantities and amounts, email/phone/username format checks, and string length caps matching the DB columns.
- Any violation → `400` with the exact message from `docs/API-CONTRACTS.md`.

### CSRF (NFR-002)

- No CSRF token is used (the PRD's "without a valid token" phrasing is already flagged to the coordinator; the observable control below satisfies NFR-002).
- Every state-changing request (POST/PATCH/DELETE) requires `Origin` (fallback `Referer`) to equal the site origin — otherwise **403**. A request with **neither** header (curl/scripts) is allowed through (documented D3 allowance — browsers always send `Origin` on mutating requests, so the allowance does not weaken browser CSRF protection). Production requires a real `APP_URL`: without it the allowlist is empty and every presented `Origin`/`Referer` fails closed (blanket 403s surface the misconfiguration). `SameSite=Lax` is the baseline defense.
- Exempt: `POST /api/webhook/razorpay` only (it is HMAC-verified). `POST /api/checkout/verify` is **not** exempt — the Razorpay widget posts from our own origin, so the origin check applies (API-CONTRACTS compatibility note).

### Secure headers (Next.js built-in `headers()` — no helmet, C1)

- `Content-Security-Policy`: `default-src 'self'; script-src 'self' https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com; frame-ancestors 'none'` (exact Razorpay subdomains confirmed at implementation).
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security` (production HTTPS only).

### Rate limits (NFR-003 — the implementing limits)

| Limit | Window | Scope | Store |
|---|---|---|---|
| Login | 5 per 15 min | user: username only (`rl:login:user:<username>`, D4); admin: username only (`rl:login:admin:<username>`, F1 fix 2026-12-24) | Redis |
| OTP verify | 5 per flow | per flow | DB (`otp_verifications.attempts`) |
| OTP send | 3 per hour | per email | Redis |
| Password reset request | 3 per hour | per email | Redis |
| Change password | 1 per hour | per authenticated user id (`rl:change-password:<user_id>`) | Redis |

- Exceeding a limit → **429** with `retry_after` (seconds) added to the uniform error body **and** a `Retry-After` header.
- Redis unavailable → rate-limited endpoints **fail closed with 503** (Redis is mandatory, NFR-004).

### Webhook (Razorpay)

- `X-Razorpay-Signature` must equal the hex `HMAC-SHA256(raw_body, RAZORPAY_WEBHOOK_SECRET)` — **no prefix** (API-CONTRACTS § Webhook). Mismatch → `400`; no state change.
- Replay protection: `ts` within a short configured replay window (default ≤ 5 min, `WEBHOOK_REPLAY_WINDOW_SECONDS`) + `nonce` recorded via Redis SETNX (write-once keys with TTL) — replays are rejected; application is idempotent by event/payment id regardless.
- `200 {"status":"ok","message":"Event acknowledged"}` for every handled **and** unknown event (Razorpay retries on non-2xx). `400` invalid signature / malformed JSON / `Missing payment ID`; `500` unexpected internal error (Razorpay retries).
- Redis down → the nonce path **fails closed** (webhooks rejected) until Redis recovers; Razorpay retries make this self-healing (ARCHITECTURE).

### Payment verification (distinct scheme from the webhook)

- `POST /api/checkout/verify`: `razorpay_signature` must equal hex `HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)` → else `400 Payment verification failed - invalid signature`.
- Amount cross-check via the Razorpay API: API error → **warn and continue**; mismatch > 1 paise → `400 Payment amount mismatch. Please contact support.`
- Idempotent on `razorpay_payment_id` (unique `uq_orders_razorpay_payment_id`): a replay returns `200` with the existing order, never a second order; an order-id mismatch → `400 Order ID mismatch - possible replay attempt`.

### Caching (FR-034)

- Admin cache keys include the authorization context so **401/403 responses are never served from cache**; cached payloads contain no secrets and are authz-scoped; `POST /api/admin/cache/clear` invalidates keys.

## Data Classification & Secrets

### PII

- PII fields: `users.email`, `users.phone`, `users.address`, and the delivery-boy phone shown in admin order views.
- Access is strictly per `docs/API-CONTRACTS.md` (own profile endpoints; admin order views). PII is **never written to logs**.
- **Log field allow-list** (referenced by ARCHITECTURE for `src/lib/logger`; PII/secrets excluded by construction):
  - *Allowed:* `request_id`, timestamp, route, method, status, duration, actor id (user/admin id), business ids (order id, product id), error type/code.
  - *Excluded:* email, phone, address, passwords in any form, OTP codes **and** hashes, tokens (session / reset / flow / webhook), Razorpay payment details beyond `razorpay_payment_id`, raw request/response bodies.

### Secrets

- The new app has exactly **four** secrets:
  1. Razorpay: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` — the group is copied from the legacy `.env` at cutover.
  2. Resend API key.
  3. SMTP credentials.
  4. `SESSION_HMAC_SECRET` — 32 random bytes (hex); user-approved 4th secret (OQ-SEC-2 resolved 2026-12-06); required by locked ADR-0004; rotating it forces every session to re-login.
- The three legacy key groups are copied from the legacy `.env` at cutover and are **not rotated afterwards** (user-approved OQ-5).
- `.env.example` contains **names only** (NFR-012). No secret value ever appears in code, scripts, tests, logs, images, or the database. (Legacy N6: a live SendGrid key was hardcoded in three script files; legacy F7: a `.env` with live credentials was committed — both closed by construction here; the new repository ships no `.env`.)
- Seed data is synthetic — no real PII.

## Security Rules & Audit Notes

### Rules

- **S1 — Passwords:** stored only as bcrypt (cost 12) per § Authentication → Password hashing; never logged, never returned by any endpoint; verified with `bcrypt.compare` (async; comparator timing safety per the audit note).
- **S2 — OTPs:** 6+ digits; stored only as salted hash (`otp_hash` + `otp_salt`); constant-time compare; 5 verify attempts per flow → 429 and flow invalidated; 3 sends per hour per email; 10-minute TTL; never logged.
- **S3 — Sessions:** HMAC-SHA256-signed `fp_session` cookie, `HttpOnly`/`Secure`/`SameSite=Lax`, 4-hour absolute expiry; `session_version` bumped on login, password change, and password reset; on Redis outage, authentication falls back to a direct DB read (never fails closed).
- **S4 — Authorization:** decided only in the service layer; all user-scoped resources are owner-only; all 12 protected pages are server-gated; every admin endpoint re-checks the role; the login `role` field is a lookup hint only.
- **S5 — Rate limits:** exactly the NFR-003 table; 429 carries `retry_after` (seconds) and a `Retry-After` header; fail closed (503) when Redis is unavailable.
- **S6 — CSRF:** origin check on every state-changing request (403 on mismatch); only the HMAC-verified webhook is exempt.
- **S7 — Server-authoritative values:** prices, totals, stock, and identity always come from the database / verified session; client-supplied money and privilege fields are ignored; atomic conditional stock decrement with 409 on shortage.
- **S8 — Webhook:** hex HMAC-SHA256 over the raw body (no prefix) + `ts`/`nonce` replay window + idempotent apply; 200 for handled and unknown events; fails closed while Redis is down.
- **S9 — Payment verification:** HMAC-SHA256 over `order_id|payment_id` with `RAZORPAY_KEY_SECRET` (distinct from the webhook scheme) + Razorpay-API amount cross-check; idempotent per payment.
- **S10 — Headers:** CSP (including Razorpay checkout/api origins), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and HSTS (production HTTPS) on all HTML responses via Next.js built-in `headers()` — no helmet.
- **S11 — Secrets:** exactly four, all env-only; `.env.example` names only; no secret value in code, tests, logs, images, or DB.
- **S12 — PII in logs:** never — enforced by the log field allow-list in `src/lib/logger` (§ Data Classification).
- **S13 — Caching:** 401/403 never served from cache; admin cache keys include the authorization context (FR-034).
- **S14 — Dependencies:** security uses Node built-ins plus `bcrypt` for password hashing (OQ-SEC-1 resolved 2026-12-06: the user approved the new dependency; pinned in TECH-STACK.md); no other security-specific dependency.

### Legacy defect fixes (every listed defect → mechanism)

| Defect | Sev. | Legacy behaviour (reference) | Fix in the new app | Mechanism in this doc |
|---|---|---|---|---|
| F1 | high | All 12 protected page routes ungated server-side; access enforced only by client JS over `localStorage` (inventory A, L138) | Proxy gate (`src/proxy.ts`) + service re-check; anonymous → 307 login redirect; non-admin on `/admin/*` → 307 `/dashboard` | § Authorization → Page-level gate |
| N1 | high | Receipt PDF IDOR — any logged-in user could download any order's PDF (name, phone, email, address); `main_routes.py:1890-1907` | Ownership checked in the service before PDF render **and** before email send; foreign id → 403/404, no data leak | § Authorization → Data ownership |
| N3 | high | 4-digit OTP, no verify attempt counter, non-constant-time compare; all OTP send/verify and login unlimited (`main_routes.py:275-276, 388-396`) | 6+ digit OTP; salted hash; 5 verify attempts per flow (DB counter) → 429; constant-time compare; account row created at register (FU3 D9 — the pre-verify insert stands; verify gates flow completion, not row creation) | § Authentication → Registration |
| N4 | high | Plaintext OTP written to the log on every flow start (`main_routes.py:350-353`) | OTPs never logged; log field allow-list excludes codes and hashes | § Data Classification → PII |
| N5 | high | Plaintext OTP stored in DB (`otp_code varchar(10)`, `models.py:236`) | `otp_hash` + `otp_salt` only (DB.md) | § Authentication → Registration |
| N6 | high | Live SendGrid key hardcoded in three script files | No secrets in code or scripts; env-only; `.env.example` names only | § Data Classification → Secrets |
| N8 | medium | `session_version` bumped only on password reset; change left old sessions valid; column was ORM-only with a latent `AttributeError` (`main_routes.py:437`) | Real `session_version` columns on `users` and `admins`; bumped on login, change, **and** reset → every older cookie 401 | § Authentication → Session model |
| N9 | medium | No stock check on cart add or checkout; decrement clamped at 0 (oversell) (`main_routes.py:1237-1265, 1495-1556`) | Atomic conditional decrement in one transaction; 0 rows → `409 One or more items are no longer available in the requested quantity.`; never clamp, never partial order | § Trust Boundaries → Server-authoritative values |
| N10 | medium | Mail config snapshotted from `os.environ` at import (two sources of truth) + placeholder fallback sender (`mail_service.py:21-32, 129`) | Config read from env on first mailer access (memoized — no import-time snapshot); stub mailer hard-blocked in production (fatal throw); `src/lib/config` exports `validateEnv()` (missing values fail naming the variable) but it is not wired to any boot path — there is no `instrumentation.ts` (FU3 docs alignment; wiring it is an FU candidate); migrations applied manually via `npm run db:migrate` (NFR-004) | ARCHITECTURE → Config integrity (NFR-004) |

### Open questions

- **OQ-SEC-1 (hashing alternative): RESOLVED 2026-12-06 (user): bcrypt.** The user approved adding `bcrypt` (npm 6.0.0 — NAPI addon with prebuilt binaries, pinned in TECH-STACK.md) as the FR-007 hashing library; the decision is recorded in § Authentication → Password hashing (cost 12, `$2b$` format, `bcrypt.compare`).
- **OQ-SEC-2 (new secret): RESOLVED 2026-12-06 (user): approved.** `SESSION_HMAC_SECRET` (32 random hex bytes, `.env`-only, name in `.env.example`) is the 4th approved secret; it is required by the locked ADR-0004 session mechanism. Consequence of rotation: all sessions must re-login.

### Audit notes

- This area is high-risk (authentication, sessions, payments, secrets): `security-auditor` reviews during implementation alongside `reviewer` (AGENTS.md triage).
- FR-006's acceptance criterion ("repeated wrong verifications past the limit in docs/SECURITY.md → 429") resolves to the rate-limit table in § Trust Boundaries.
- Drift resolved 2026-12-06: DB.md L163 now reads "salted hash of the 6+ digit code" (matches FR-002/FR-006).
- bcrypt comparator timing safety: the upstream README (v6.0.0) states that the `bcrypt.compare` raw comparator is **not guaranteed timing-safe**; the `security-auditor` must confirm the implementation detail (e.g. a timing-safe compare of re-derived hashes) — `bcrypt.compare` alone must not be treated as a timing-safe guarantee.

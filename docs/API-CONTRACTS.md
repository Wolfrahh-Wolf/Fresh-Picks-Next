# API Contracts

Owner: architect. Status: draft

Scope: complete API contract for the Fresh Picks Flask → Next.js migration. Every legacy
route (`.agents/tasks/legacy-inventory-part-a.md`, 60 routes) maps to an endpoint below or to
the final route-mapping table. Requirements cited as FR-*/NFR-* are locked in `docs/PRD.md`;
schema and Redis state in `docs/DB.md`; session and SSE mechanics in `docs/adr/0004` and
`docs/adr/0003` (both `proposed` — this document does not change their status). No secrets
are recorded here; environment variable names are referenced only.

## Conventions

- **Base path & versioning.** Same-origin `/api` prefix; **no version prefix** — all 41 legacy
  `/api/*` paths are preserved unchanged. Legacy `GET /health` (main_routes.py:608, no prefix)
  moves to `GET /api/health` (FR-037; drives the Docker healthcheck, NFR-006). Legacy page
  routes 1–18 become Next.js app routes and keep their paths; they are not API endpoints and
  appear only in the route-mapping table.
- **Content type.** All requests and JSON responses are `application/json; charset=utf-8`.
  Exceptions: `GET /api/admin/orders/stream` → `text/event-stream`;
  `GET /api/orders/<order_id>/receipt` → `application/pdf` attachment
  (`filename="{order_id}_{user_id}.pdf"`).
- **Server-authoritative money (PRD D-decisions).** Cart and checkout accept **item ids and
  quantities only** — never client-side prices or totals. All totals are computed server-side
  from `numeric(12,2)` columns (`price_per_1000g` per kg, `qty_g` in grams; item total =
  `qty_g / 1000 * price_per_1000g`, rounded to 2 dp). Money leaves the API as INR with 2
  decimals; the Razorpay integration works in paise internally (`* 100`).
- **Authentication.** Stateless signed session cookie (ADR-0004). Claims: `subject_id`,
  `role` (`user` | `admin`), `session_version`, absolute expiry; HMAC-SHA256 with a server
  secret. Per-request validation: signature → expiry → `session_version` compared with the
  current DB value (read through Redis cache; cache keys include user id + version).
  `session_version` is bumped on login, password change and password reset — every cookie
  carrying an older version then gets **401** (FR-005/N8: uniform invalidation on both change
  and reset; legacy bumped only on reset). Cookie name and attributes are owned by
  `docs/SECURITY.md` (ADR-0004 does not pin them); this document references, not redefines,
  them. Role guard: `/api/admin/*` requires `role=admin`, else **403** (`Admin only` /
  `Admin access required`).
- **CSRF / cross-origin.** No CSRF token. State-changing routes (`POST`/`PATCH`/`DELETE`)
  reject cross-origin requests: `Origin` (or `Referer` fallback) must equal the site origin,
  else **403**; cookies are `SameSite=Lax` as a baseline. The Razorpay webhook
  (`/api/webhook/razorpay`) is exempt — it is HMAC-verified (NFR-002, FR-025). Note: NFR-002
  describes the rejected request as "without a valid token"; the observable requirement
  (cross-origin state-changing request → 403) is met by the origin check — flagged to the
  coordinator.
- **Error envelope.** Every JSON response carries the legacy discriminator
  `{"status": "SUCCESS" | "ERROR", "message": string}`. Unlike legacy, error responses use
  correct HTTP codes (legacy returned HTTP 200 + `status:"ERROR"` — fixed): 400 validation,
  401 unauthenticated, 403 forbidden, 404 not found, 409 conflict, 429 rate-limited, 500/502
  server/dependency. A malformed JSON body is a transport parse failure, not field validation: routes
  answer **400** + the standard envelope — never 500 (message varies by route; `Invalid request
  body` is the majority). Optional fields on 400: `field` (offending input), `errors` (field-level
  list). 429 bodies add `retry_after` (seconds) and a `Retry-After` header.
- **Rate limits (NFR-003, locked).** Login: 5 attempts / 15 min per account+IP. OTP verify:
  5 attempts / flow (counter in `otp_verifications.attempts`). OTP send: 3 / hour per email.
  Password-reset request: 3 / hour per email (FR-003). All limits are Redis TTL keys
  (DB.md, Redis state); exceeding → **429** + `Retry-After`.
- **Time format.** ISO-8601 UTC (e.g. `2026-12-04T12:30:00Z`) from the new `timestamptz`
  columns. Legacy rendered `"%Y-%m-%d %H:%M:%S"` — client code must not depend on it.
- **Order status vocabulary (locked, legacy strings exact).** `Order Placed`, `Out for
  Delivery`, `Delivered`, `Cancelled`.
- **Caching (N22, D4).** Redis is mandatory; the app fails fast at startup if `REDIS_URL` is
  missing (NFR-004). Legacy TTLs preserved: products/inventory 60 s, active orders 30 s,
  analytics 120 s. Cache keys include the auth context (role + id); **401/403 responses are
  never served from cache** (FR-034). Mutations invalidate the affected keys (legacy
  `_invalidate_cache` behaviour).
- **Idempotency.** Checkout verify and the webhook are idempotent on `razorpay_payment_id`
  (unique `uq_orders_razorpay_payment_id`, DB.md). A duplicate verify of the same payment
  returns the existing order (200), never a second order.
- **OTP design.** OTPs are 6+ digits, stored only as salted hash + salt (never plaintext,
  never logged), 10-min TTL (`DEFAULT_OTP_TTL_MINUTES`), 5 verify attempts per flow. Flow
  identity is `full_key = {client_token}:{flow_key}` (DB.md); `client_token` travels in a
  short-lived signed cookie, not a server session.

### Common shapes

- `Product`: `{veg_id: int, category: string, name: string, stock_g: int, price_per_1000g: number, tag: string|null, validity_days: int}`
- `FreeItem`: `{vf_id: int, name: string, stock_g: int, free_qty_g: int}` (legacy `min_trigger_amt` dropped — the trigger is the env `FREEBIE_TRIGGER_AMOUNT`)
- `CartItem`: `{item_id: int, name: string, qty_g: int, price_per_1000g: number, item_total: number, is_free: bool}`
- `User`: `{user_id: int, username: string, full_name: string, email: string, phone: string, address: string}`
- `Admin` (as returned by `GET /api/admin/me`): `{user_id: int, username: string, name: string, email: string}`
- `OrderItem`: `{item_id: int, name: string, qty_g: int, price_at_order: number, is_free: bool}`
- `Order`: `{order_id: "ORD####", user_id: int, total_amount: number, delivery_slot: string, delivery_boy_id: int|null, status: string, created_at: ISO-8601 UTC, items: OrderItem[]}`
- Enriched admin order = `Order` + `boy_name: string` + `boy_phone: string` (legacy
  `_enrich_order`; `Unknown` / `N/A` when no boy is assigned).

## Endpoints

### `GET /api/health`
- Purpose: liveness/readiness probe for the Docker healthcheck (NFR-006); reports dependency state (FR-037).
- Auth and permissions: none.
- Request: none.
- Success response: `200` `{"status":"ok","timestamp":"<ISO-8601 UTC>","version":"1.0.0","database":"ok","redis":"ok"}` — `database`/`redis` are `"ok"` or `"error"`.
- Errors: `503` with the same body when either dependency check fails (the health endpoint reports, it does not throw).
- Compatibility notes: legacy `GET /health` returned only `status`/`timestamp`/`version` with no dependency check and no `/api` prefix. New path and body per FR-037.

### Login (two-step): `POST /api/auth/login/<role>` → `POST /api/auth/verify-otp`
- Purpose: sign in a user or an admin. Step 1 verifies the credentials and emails a login OTP; step 2 verifies the OTP and issues the session cookie. There is **no** single-step `POST /api/auth/login` route — the role is a path segment with exactly two credential routes (`/api/auth/login/user`, `/api/auth/login/admin`).
- Auth and permissions: none (public) for both steps; step 2 additionally requires the signed flow cookie issued by step 1.
- **Step 1 — credentials:** `POST /api/auth/login/user` or `POST /api/auth/login/admin`.
  - Request: `{username: string, password: string}` — both required; no `role` field (the path segment selects the account table: `users` vs `admins`).
  - Success response: `200` `{"status":"SUCCESS","message":"OTP sent. Check your email.","role":"user"|"admin","redirect":"/login/user"|"/login/admin"}` + `Set-Cookie: fp_flow=<signed flow token>` (HMAC-signed, `Path=/api/auth`, HttpOnly, Secure, SameSite=Lax, 10-min TTL). **No session cookie yet.** Side effects: a 6-digit OTP is stored as a salted hash (`otp_verifications`, purpose `login`, flow_key `login:{role}:{account_id}`, 10-min TTL) and emailed to the account's registered email (user route: mailer failure is non-fatal — the flow proceeds; admin route: the result is ignored); the account's `session_version` is bumped, so every existing session for that account is invalidated at this step, even if the OTP is never completed (ADR-0004).
  - Errors: `400` `Invalid request body` (malformed JSON) / `Required fields missing`; `401` `Invalid username or password` (unknown username and wrong password share one message; the bcrypt compare always runs, against a dummy hash for unknown usernames — anti-enumeration timing); `429` `Too many login attempts. Try again later.` + `retry_after` + `Retry-After` header (5 attempts / 15 min per username — Redis TTL counter, keys `rl:login:{role}:<username>`; username-only key per D4/F1, no IP/XFF component; the user route reports a fixed 900 s, the admin route the remaining TTL); `503` fail-closed when Redis is unavailable (`Service temporarily unavailable`).
- **Step 2 — OTP verification:** `POST /api/auth/verify-otp`.
  - Request: `{otp: string, role?: "user"|"admin"}` — `otp` required; `role` optional, but when present must equal the role derived from the flow cookie's `login:{role}:{account_id}` flow_key, else `403` `Forbidden: role mismatch` (the role is derived server-side, never trusted from the body — prevents escalation).
  - Success response: `200` `{"status":"SUCCESS","message":"Authentication successful","role":"user"|"admin","redirect":"/dashboard"|"/admin/dashboard"}` + `Set-Cookie` session cookie (signed with the account's current `session_version`) + the `fp_flow` cookie cleared (same `Path=/api/auth` as the issuer, RFC 6265). The OTP record is deleted on success (single-use).
  - Errors: `400` `OTP is required` / `Missing flow cookie. Please login first.` (no cookie) / `Invalid flow cookie. Please start over.` (forged, tampered or expired cookie) / `OTP expired or not found. Please request a new OTP.` / `Incorrect OTP. Please try again.` (attempts counter incremented; constant-time comparison); `403` role mismatch as above; `404` `Account not found.` (account row gone); `429` `Too many attempts. Please request a new OTP.` (5 verify attempts per flow — `otp_verifications.attempts`, NFR-003); `500` on unexpected failure.
  - The endpoint also routes the other OTP purposes (register, password-reset, password-change, cancel-order) off the same flow cookie; login is the purpose-`login` flow described above.
- Compatibility notes: legacy had a single-step `POST /api/auth/login` (role in the body; session cookie set immediately on password success). The new app splits it — credentials → emailed OTP → verification — and issues the session cookie only at step 2. Legacy returned HTTP 200 + `status:"ERROR"` on bad credentials — now 401. Login bumps `session_version` (ADR-0004) — at the credential step, before the OTP. Client call sites: `src/app/login/[role]/page.tsx` (step 1 `POST /api/auth/login/${role}`, step 2 `POST /api/auth/verify-otp` with `{otp, role}`).

### `POST /api/auth/logout`
- Purpose: end the current session.
- Auth and permissions: any authenticated session.
- Request: none.
- Success response: `200` `{"status":"SUCCESS","redirect":"/"}` + session cookie cleared.
- Errors: `401` `Not logged in` if no valid session cookie.
- Compatibility notes: legacy `session.clear()` killed only the current session and returned 200 unconditionally. The new app is stateless: logout deletes the cookie and **other devices stay signed in** (ADR-0004 — there is no server-side session store to revoke).

### `POST /api/auth/register`
- Purpose: start registration — validate the form, check username uniqueness, send the registration OTP, issue the signed flow cookie.
- Auth and permissions: none (public).
- Request: `{username, password, full_name, email, phone, door, street, area, pincode}` — all strings, all required (`address` is composed server-side as `"{door},{street},{area},{pincode}"`).
- Success response: `200` `{"status":"SUCCESS","message":"Registration OTP created. Complete verification to finish signup.","user_email":"<email>","otp_sent":true,"otp_message":"Verification OTP sent to your registered email."}` + signed flow cookie (10-min TTL, carries the flow's `client_token`). On mailer failure: same body with `"otp_sent":false,"otp_message":"Could not send OTP email. Use resend OTP."`.
- Errors: `400` `All fields required` / `A valid email is required` / `Password must be 8+ chars with uppercase, lowercase, digit, and special character.`; `409` `Username already exists`; `429` OTP send 3/hr per email.
- Compatibility notes: legacy stored the full account data in the OTP `payload` (N7) and verify accepted `{otp}` only. The new app never persists a password before verification, so verify re-submits the form (below). OTP: 6+ digit, salted-hash, 10-min TTL, 5 attempts (replaces the legacy 4-digit, unlimited-attempt OTP).

### `POST /api/auth/register/verify`
- Purpose: verify the registration OTP and create the account (single transaction: OTP consumed + `users` row inserted).
- Auth and permissions: none (public); requires the signed registration flow cookie (10-min TTL) issued by `POST /api/auth/register`.
- Request: `{otp, username, password, full_name, email, phone, door, street, area, pincode}` — all strings, all required; re-validates email format, password strength and username uniqueness.
- Success response: `200` `{"status":"SUCCESS","message":"Registration completed successfully"}`.
- Errors: `400` `OTP is required` / `Incorrect OTP. Please try again.` / `OTP expired or not found. Please request a new OTP.` / `Registration session expired. Please register again.` (the last two also carry `restart_required:true` when the flow cookie is missing/expired or form fields are incomplete); `409` `Username already exists`; `429` after 5 failed verify attempts on one flow (flow invalidated, NFR-003).
- Compatibility notes: legacy accepted `{otp}` only and built the account from the OTP `payload` (N7); the new app re-submits the form because no password hash may exist before verification (OTP flow identity `register`, DB.md).

### `POST /api/auth/register/resend-otp`
- Purpose: resend the registration OTP within the same flow (new code, same recipient).
- Auth and permissions: none (public); requires the valid registration flow cookie.
- Request: none (flow identifies the recipient email).
- Success response: `200` `{"status":"SUCCESS","message":"OTP resent successfully","user_email":"<email>"}`.
- Errors: `400` `Registration OTP session expired. Please register again.`; `429` OTP send 3/hr per email (NFR-003).
- Compatibility notes: same behaviour as legacy (main_routes.py:860).

### `POST /api/auth/password-reset/request`
- Purpose: start a password reset — if the email is registered, issue a signed reset token and email it.
- Auth and permissions: none (public).
- Request: `{email: string}` — required, must be a valid email (lower-cased server-side).
- Success response: `200` `{"status":"SUCCESS","message":"If your email is registered, a password reset link has been sent."}` — **always 200 for valid input** (no account enumeration, FR-003); the token is stored only as `reset_token_hash` (SHA-256) + `reset_token_expires` (DB.md), 15-min TTL.
- Errors: `400` `Email is required` / `Invalid email format`; `429` 3 requests/hr per email (NFR-003, FR-003).
- Compatibility notes: identical to legacy (main_routes.py:882), including the anti-enumeration response and per-email Redis TTL key.

### `POST /api/auth/password-reset/confirm`
- Purpose: consume the reset token and set the new password.
- Auth and permissions: none (public); the token authenticates the request.
- Request: `{token: string, new_password: string}` — both required; `new_password` must satisfy the strength policy.
- Success response: `200` `{"status":"SUCCESS","message":"Password reset successful. You can now log in."}` — token cleared, `session_version` bumped → **every pre-reset session cookie for that user now gets 401** (FR-005; legacy already bumped, main_routes.py:976).
- Errors: `400` `Reset token is required` / `New password is required` / `Password must be 8+ chars with uppercase, lowercase, digit, and special character.` / `Invalid or already-used reset link.` / `Reset link expired. Please request a new one.`
- Compatibility notes: token is a signed opaque string carried in the reset link (not a cookie); verification is timing-safe hash comparison (legacy behaviour preserved).

### `GET /api/admin/me`
- Purpose: current admin's profile.
- Auth and permissions: admin session (401 if none, 403 `Admin only`).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","user_id":int,"username":string,"name":string,"email":string}`.
- Errors: `404` `Admin not found` (row deleted mid-session).
- Compatibility notes: unchanged from legacy (main_routes.py:988).

### `GET /api/users/me`
- Purpose: current customer's profile.
- Auth and permissions: user session (401 if none; 403 `Admins must use /api/admin/me` for admin sessions).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","data":{user_id, username, full_name, email, phone, address, session_version}}` — `data` is the caller's own profile row (password excluded); `session_version` is the caller's own session-cookie counter.
- Errors: `401` `Not authenticated` (no session) / `Session expired. Please log in again.` (cookie `session_version` stale — FU3 D1/D2); `404` `User not found`.
- Compatibility notes: legacy performed no role check — an admin session hit the `users` table with `admin_id` and got `User not found`; the new app rejects admin sessions explicitly.

### `PATCH /api/users/me`
- Purpose: update the authenticated user's profile — a **partial multi-field** update of name / email / phone / address.
- Auth and permissions: user session — `401` `Not authenticated` without a valid session; `401` `Session expired. Please log in again.` when the session's `session_version` no longer matches `users.session_version` (stale session, e.g. password changed on another device). The route reads and updates only the session's own `users` row; there is no separate admin-role branch.
- Request: `{full_name?, email?, phone?, address?}` — any subset of the four profile fields; **at least one** must be present (unrecognized keys are ignored). `email` must be a valid address; it is lower-cased before storing and checked against the other accounts' emails.
- Success response: `200` `{"status":"SUCCESS","message":"Profile updated"}`. `session_version` is deliberately **not** bumped — the bump belongs to login, password change and password reset only (SECURITY.md, ADR-0004) — so the caller's own session cookie stays valid after the update.
- Errors: `401` as above; `400` `A valid email is required` (invalid `email` format) / `No fields to update` (no recognized field present); `409` `Email already in use` (another account already holds that email — app-level check; the `users.email` column itself is UNIQUE (`uq_users_email`, FU3 D7 — DB.md); the app-level 409 remains the friendly path); `500` on unexpected failure. **Never `404`** — the target is always the session's own row.
- Compatibility notes: legacy updated **one field per request** (`{field, new_value}`, main_routes.py:1021) and wrote it unvalidated; the implemented contract accepts a partial multi-field body, format-validates `email`, and enforces email uniqueness at the app level.

### `POST /api/users/me/password/send-otp`
- Purpose: start a password change — send the change-OTP to the account's registered email.
- Auth and permissions: any authenticated session (user or admin; flow key `password_change:{role}:{user_id}`, DB.md).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","otp_sent":true,"otp_message":"OTP sent to your registered email."}` — on mailer failure the same body with `"otp_sent":false,"otp_message":"Could not send OTP email. Use resend OTP."`.
- Errors: `401` `Not logged in`; `404` `Account not found` / `No valid email found for this account`; `429` OTP send 3/hr per email.
- Compatibility notes: same as legacy (main_routes.py:1050); OTP: 6+ digit, salted-hash, 10-min TTL, 5 attempts.

### `POST /api/users/me/password/resend-otp`
- Purpose: resend the password-change OTP in the same flow.
- Auth and permissions: any authenticated session; requires the valid change-OTP flow.
- Request: none.
- Success response: `200` `{"status":"SUCCESS","message":"OTP resent successfully"}`.
- Errors: `400` `OTP session expired. Please try again.`; `429` OTP send 3/hr per email.
- Compatibility notes: same as legacy (main_routes.py:1084).

### `PATCH /api/users/me/password`
- Purpose: complete the password change (old password + new password + OTP).
- Auth and permissions: any authenticated session; requires the valid change-OTP flow.
- Request: `{old_password: string, new_password: string, otp: string}` — all required; `new_password` must satisfy the strength policy.
- Success response: `200` `{"status":"SUCCESS","message":"Password changed successfully"}` — `session_version` bumped → **all pre-change session cookies (all devices) now get 401** (FR-005; new — legacy did not bump on change, ADR-0004).
- Errors: `401` `Not logged in`; `400` `All fields required` / `Password must be 8+ chars with uppercase, lowercase, digit, and special character.` / `Incorrect OTP. Please try again.` / `OTP expired or not found. Please request a new OTP.` / `Old password is incorrect`; `404` `Account not found`; `429` after 5 failed verify attempts on the flow.
- Compatibility notes: OTP flow is consumed on success (legacy behaviour preserved, main_routes.py:1099).

## Catalog & inventory

### `GET /api/admin/inventory`
- Purpose: full inventory for the admin inventory page — every product and free item.
- Auth and permissions: admin only (401 if no session, 403 `Admin only`).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","vegetables":Product[],"free_items":FreeItem[]}`.
- Errors: 500 on database failure.
- Compatibility notes: 60 s cache; cache key includes the admin id (FR-034); invalidated on stock/promo writes.

### `GET /api/products`
- Purpose: public product list for the shop page.
- Auth and permissions: none (public; anonymous or any role).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","products":Product[]}`.
- Errors: 500 on database failure.
- Compatibility notes: 60 s cache (legacy keyed on query string but read no query — the new key is constant per app).

### `PATCH /api/products/<veg_id>`
- Purpose: admin updates a product's stock, price and validity.
- Auth and permissions: admin only (401; 403 `Admin only`).
- Request: `{stock_g: int, price: number, validity: int}` — `stock_g >= 0`, `price > 0`, `validity >= 1` (days).
- Success response: `200` `{"status":"SUCCESS","message":"Stock updated successfully"}` + product-cache invalidation.
- Errors: `400` `Stock cannot be negative` / `Price must be greater than zero` / `Validity must be at least 1 day`; `404` `Vegetable ID not found`.
- Compatibility notes: legacy returned HTTP 200 + `status:"ERROR"` for all of these; codes corrected.

### `PATCH /api/promo-items/<vf_id>`
- Purpose: admin updates a free item's stock.
- Auth and permissions: admin only (401; 403 `Admin only`).
- Request: `{stock_g: int}` — `>= 0`.
- Success response: `200` `{"status":"SUCCESS","message":"Promo stock updated successfully"}`.
- Errors: `400` `Promo stock cannot be negative`; `404` `Promo item ID not found`.
- Compatibility notes: PATCH-only in legacy (main_routes.py:1196); no other methods exist.

## Cart

Cart state is per user in Postgres (`cart_items`, unique `uq_cart_user_item`). All money is server-computed: item total = `qty_g / 1000 * price_per_1000g`, 2 dp.

### `POST /api/cart/items`
- Purpose: add a product to the cart, or replace its quantity if already present (upsert).
- Auth and permissions: any authenticated session (401 `Not logged in`); intended for `role=user` — the admin UI has no cart (legacy applied no role check; preserved).
- Request: `{veg_id: string, qty_g: int}` — `veg_id` a `V###` product id, `qty_g > 0`.
- Success response: `200` `{"status":"SUCCESS","message":"Item added to cart"}`.
- Errors: `400` `Invalid veg_id or qty_g`; `404` `Product not found`; `409` `Cart locked: checkout in progress` (a pending checkout state exists — FR-015).
- Compatibility notes: the 409 lock existed in legacy via the Flask session (`_has_pending_checkout`); in the new app it is the per-user pending-checkout Redis key (DB.md, 15-min TTL).

### `GET /api/cart`
- Purpose: current cart with the server-computed total and freebie applicability (FR-018).
- Auth and permissions: any authenticated session (401 `Not logged in`).
- Request: none.
- Success response: `200`
  ```json
  {"status":"SUCCESS","total":123.45,
   "items":CartItem[],
   "freebie":{"applicable":true,"trigger_amount":500.0,"paid_total":123.45}}
  ```
  `total` includes free items (2 dp); `freebie.applicable` = `paid_total >= FREEBIE_TRIGGER_AMOUNT` (env via `src/lib/config`, default ₹500, D2); `paid_total` excludes `is_free` rows.
- Errors: 500 on database failure.
- Compatibility notes: `freebie` block is new — legacy exposed nothing here and injected hardcoded freebies at checkout (N24).

### `PATCH /api/cart/items/<item_id>`
- Purpose: change the quantity of a cart line.
- Auth and permissions: any authenticated session (401 `Not logged in`).
- Request: `{qty_g: int}` — `> 0`.
- Success response: `200` `{"status":"SUCCESS","message":"Cart updated"}`.
- Errors: `400` `Invalid qty_g`; `404` `Item not in cart`; `409` `Cart locked: checkout in progress`.
- Compatibility notes: legacy returned 200 + `status:"ERROR"` for `Item not in cart`; now 404.

### `DELETE /api/cart/items/<item_id>`
- Purpose: remove a cart line.
- Auth and permissions: any authenticated session (401 `Not logged in`).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","message":"Item removed"}`.
- Errors: `404` `Item not in cart`; `409` `Cart locked: checkout in progress`.
- Compatibility notes: same code corrections as PATCH.

## Checkout & Razorpay

Pending-checkout state: one Redis key per user, 15-min TTL, carrying `{slot, razorpay_order_id, created_at, amount_paise}` (the legacy Flask session keys `pending_slot` / `pending_rzp_order` / `pending_rzp_time` / `pending_rzp_amount` — DB.md). It powers the cart 409 lock (FR-015) and lets the webhook reconstruct a checkout without the client.

### `POST /api/checkout/razorpay-order`
- Purpose: price the cart server-side and create a Razorpay order for it.
- Auth and permissions: any authenticated session (401 `Not logged in`); intended for `role=user`.
- Request: `{delivery_slot: "Morning"|"Afternoon"|"Evening"}`.
- Success response: `200` `{"status":"SUCCESS","razorpay_order_id":"order_…","amount":<int paise>,"currency":"INR","key_id":"<RAZORPAY_KEY_ID>","slot":"<slot>"}` + pending-checkout key written (15-min TTL). `amount = round(cart_total * 100)`.
- Errors: `400` `Invalid delivery slot` / `Minimum order amount is ₹100` (includes empty cart); `502` `Razorpay order creation failed. Please try again later.` (dependency failure — legacy returned 200 + `status:"ERROR"`).
- Compatibility notes: re-POST while a pending checkout exists replaces the pending state (legacy session overwrite). Amounts are computed from `cart_items` × current `products` prices, never from the client (D decision).

### `POST /api/checkout/verify`
- Purpose: verify the Razorpay checkout response and create the order. Idempotent per payment.
- Auth and permissions: any authenticated session (401 `Not logged in`).
- Request: `{razorpay_order_id: string, razorpay_payment_id: string, razorpay_signature: string}` — all required.
- Success response: `200` `{"status":"SUCCESS","order_id":"ORD####","total":<number 2dp>,"slot":"<slot>","boy_name":"<name>","boy_phone":"<phone>","items":OrderItem[]}` with header `X-Cache: MISS`. `boy_name`/`boy_phone` are `Unknown`/`N/A` when no active delivery boy exists.
- Errors: `400` `Incomplete payment response` / `Checkout session expired. Please start over.` (no pending state or > 15 min) / `Order ID mismatch - possible replay attempt` / `Payment verification failed - invalid signature` / `Payment amount mismatch. Please contact support.` / `Session slot missing` / `Cart is empty`; `409` `One or more items are no longer available in the requested quantity.` (atomic decrement failed, see below). A replay of an already-verified payment returns `200` with the existing order (idempotent on `razorpay_payment_id`, unique `uq_orders_razorpay_payment_id`) — never a second order.
- Order creation (single Postgres transaction): validate signature (`HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)`) → amount cross-check via Razorpay API (API error → warn and continue; mismatch > 1 paise → 400) → freebie injection: `tiers = floor(paid_total / FREEBIE_TRIGGER_AMOUNT)`, each `free_items` row contributes `tiers * free_qty_g` grams capped by its `stock_g` (new — legacy hardcoded VF1001/VF1002 × 50 g per ₹500 tier, N24) → least-recently-assigned active boy (may be null) → `ORD####` id (max scan + 1; never reused — soft-deleted rows stay) → stock decrement via `UPDATE … SET stock_g = stock_g - :qty WHERE stock_g >= :qty`, 0 rows → 409 (new — legacy clamped to 0) → insert `orders` + `order_items` (cart rows + freebie rows) → delete the user's cart rows.
- Side effects (best effort, never fail the request): receipt PDF emailed to the customer (legacy behaviour); cache invalidation for active orders + analytics; order event published to Redis `orders:events` (ADR-0003).
- Compatibility notes: CSRF-exempt in legacy because the Razorpay SDK posts directly; the new app relies on the origin check + `SameSite=Lax` (conventions) — the payment response fields are still cryptographically verified.

## Webhook

### `POST /api/webhook/razorpay`
- Purpose: Razorpay webhook — final safety net for order creation (`payment.succeeded`) and failed-payment cancellation (`payment.failed`).
- Auth and permissions: no session; **HMAC-verified** — `X-Razorpay-Signature` must equal the hex `SHA-256(raw_body, RAZORPAY_WEBHOOK_SECRET)` (no prefix). Exempt from the origin check because it is HMAC-verified (NFR-002, FR-025).
- Request: raw JSON from Razorpay; `event` ∈ `payment.succeeded` | `payment.failed`.
- Success response: `200` `{"status":"ok","message":"Event acknowledged"}` for every handled **and** unknown event (Razorpay retries on non-2xx; idempotency makes replays safe — legacy also ack'd unknown events, webhook_routes.py:90).
- Errors: `400` invalid signature / malformed JSON / `Missing payment ID`; `500` unexpected internal error (Razorpay retries).
- `payment.succeeded`: look up `orders` by `razorpay_payment_id`. If found: confirm consistency (amount within 1 paise of `total_amount * 100`; mismatch → warn only). If not found (verify was never processed — F5): reconstruct the checkout from the pending-checkout Redis key via `payment.entity.order_id` and run the same order-creation transaction as `POST /api/checkout/verify` (idempotent either way). Pending state already gone (expired) → log and ack; no order is invented.
- `payment.failed` — the cart is consumed **only** when checkout verify succeeds (cart rows are deleted inside the verify order-creation transaction above), so two subcases apply (OQ-1, resolved 2026-12-06 — clarification only, no behaviour change):
  - **Normal case — no order created yet** (verify failed or was never processed): nothing to cancel or restore; the cart is **intact** and the user retries checkout.
  - **Edge case — verify already succeeded** (order created, cart consumed) and this webhook arrives: if the order is still `Order Placed` → set `Cancelled` and restore stock from its `order_items` (FR-021 semantics); the cart was already deleted, so there is no cart to restore — the user re-adds the items.
- Compatibility notes: signature scheme confirmed against Razorpay official docs (context7 unavailable in this environment — see report). Replay-safe on event/payment id.

## Orders (user)

### `GET /api/orders`
- Purpose: the logged-in customer's own orders, newest first, with line items.
- Auth and permissions: any authenticated session (401 `Not logged in`); **owner-only** — the query is always filtered to the session's `user_id` (N1).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","orders":Order[]}` (soft-deleted orders never appear).
- Errors: 500 on database failure.
- Compatibility notes: same as legacy (main_routes.py:1627); `created_at` now ISO-8601 UTC.

## Orders (admin)

All endpoints in this section require an admin session: 401 if none, 403 (`Admin only` or `Admin access required` as in legacy) if `role=user`.

### `GET /api/admin/orders/page-data`
- Purpose: order list for the admin orders page — all orders, sorted by slot priority (`Morning` → `Afternoon` → `Evening`, `SLOT_PRIORITY`), then timestamp.
- Request: none.
- Success response: `200` `{"status":"SUCCESS","orders":EnrichedOrder[]}`.
- Errors: 500 on database failure.
- Compatibility notes: same as legacy (main_routes.py:1644).

### `GET /api/admin/orders`
- Purpose: all orders, timestamp descending (API consumer list).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","orders":EnrichedOrder[]}`.
- Errors: 500 on database failure.
- Compatibility notes: kept as a distinct route from `page-data` (different ordering); legacy main_routes.py:1657.

### `GET /api/admin/orders/stream`
- Purpose: live SSE feed of order events for the admin dashboard (ADR-0003: Redis pub/sub, channel `orders:events`).
- Request: optional header `Last-Event-ID` to resume.
- Success response: `200` `Content-Type: text/event-stream`.
  - Per event: `event: order`, `id: <monotonic: timestamp + sequence>`,
    `data: {"order_id":"ORD####","number":<int>,"status":"Order Placed","total":<number 2dp>,"vendor":"<ordering customer full_name>","slot":"Morning","ts":"<ISO-8601 UTC>"}`.
    Fields follow ADR-0003's compact event `(order id, number, status, total, vendor, ts)`; `number` is the numeric part of `order_id`; `vendor` is the ordering customer — the ADR field has no matching entity in this app, so it is mapped to the customer (documented mapping decision); `slot` is retained from the legacy payload.
  - Keepalive: `: keepalive` comment every 25 s (legacy cadence).
  - Resume: on `Last-Event-ID`, the handler re-sends a bounded snapshot of recent orders as `order` events, then tails the live channel.
  - Delivery is **at-least-once**: the client dedupes on `order_id` + `status` and treats events as hints — on any mismatch it re-reads state from `GET /api/admin/orders/active`.
- Errors: 401/403 on connect; `503` `Live stream unavailable` when the Redis subscriber cannot connect — the EventSource auto-reconnects and the UI falls back to manual refresh/polling.
- Compatibility notes: legacy was an in-process `SimpleQueue` broadcast (`data:`-only JSON `{order_id,total,slot}`, no `id:`, no `event:` name, single-process only). The new contract follows ADR-0003: publisher sends after the order transaction commits; each container keeps one dedicated ioredis subscriber (protocol 2, shared per process, not per client).

### `PATCH /api/admin/orders/<order_id>/status`
- Purpose: manually set an order's status.
- Request: `{status: "Order Placed"|"Out for Delivery"|"Delivered"|"Cancelled"}`.
- Success response: `200` `{"status":"SUCCESS","message":"Status updated"}` + active-orders/analytics cache invalidation.
- Errors: `400` `Invalid status: <value>`; `404` `Order not found` (includes soft-deleted).
- Compatibility notes: status vocabulary is the locked legacy set; legacy 200 + `status:"ERROR"` codes corrected.

### `POST /api/admin/orders/promote-slot`
- Purpose: promote every `Order Placed` order in a slot to `Out for Delivery`.
- Request: `{slot: "Morning"|"Afternoon"|"Evening"}`.
- Success response: `200` `{"status":"SUCCESS","promoted":<int>}`.
- Errors: `400` `Invalid slot`.
- Compatibility notes: same as legacy (main_routes.py:1713).

### `GET /api/admin/orders/active`
- Purpose: dashboard list — orders in `Order Placed` or `Out for Delivery`, enriched.
- Request: none.
- Success response: `200` `{"status":"SUCCESS","orders":EnrichedOrder[]}`.
- Errors: 500 on database failure.
- Compatibility notes: 30 s cache (legacy TTL preserved); cache key includes the admin id.

### `DELETE /api/admin/orders/<order_id>`
- Purpose: admin cancels and soft-deletes an order.
- Request: none.
- Success response: `200` `{"status":"SUCCESS","message":"Order cancelled"}` — sets `deleted_at`/`deleted_by` (DB.md) and, if the status is `Order Placed`, sets it to `Cancelled`. **No stock restore** (the goods may already be packed; stock was deducted at order creation).
- Errors: `404` `Order not found`; `400` `Only Order Placed orders can be cancelled` (guard: an in-transit order cannot be deleted, only re-assigned/re-statused).
- Compatibility notes: **discrepancy flagged** — legacy (main_routes.py:1818) only set `status="Cancelled"` with the same guard: no row deletion, no stock restore. The PRD's OQ-4/FR-030 wording says "hard-deletes"; this contract adopts soft-delete per DB.md (the schema has no hard delete and `ORD####` ids must never be reused). Coordinator to reconcile with the PRD.

### `PATCH /api/admin/orders/<order_id>/agent`
- Purpose: assign (re-assign) a delivery boy to an order.
- Request: `{boy_id: int}`.
- Success response: `200` `{"status":"SUCCESS","message":"Agent assigned"}`.
- Errors: `400` `boy_id is required`; `404` `Order not found` / `Delivery boy not found`.
- Compatibility notes: same as legacy (main_routes.py:1864).

### `POST /api/admin/cache/clear`
- Purpose: manually invalidate all cached data.
- Request: none.
- Success response: `200` `{"status":"SUCCESS","message":"Cache cleared"}`.
- Errors: 500 on Redis failure.
- Compatibility notes: same as legacy (main_routes.py:1853).

## Order cancellation (customer flow)

Both endpoints are owner-only for `role=user` (403 `Order does not belong to this user` on a foreign order — N1) and allow **any admin** (an admin cancelling on the customer's behalf; the OTP goes to the admin's own email). Flow identity: `cancel_order:{role}:{order_id}` (DB.md), flow cookie as for registration.

### `POST /api/orders/<order_id>/cancel/send-otp`
- Purpose: start the cancel flow — send the cancellation OTP to the order's contact email.
- Auth and permissions: session required (401 `Login required`); user must own the order (403) or be admin.
- Request: none (order id in the path).
- Success response: `200` `{"status":"SUCCESS","message":"Cancellation OTP sent successfully","user_email":"<email>"}` — recipient is the order's stored customer email for user role, the admin's own email for admin role.
- Errors: `400` `Only Order Placed orders can be cancelled` / `No valid email found for this order`; `404` `Order not found`; `403` `Order does not belong to this user`; `429` OTP send 3/hr per email.
- Compatibility notes: same as legacy (main_routes.py:1735); OTP: 6+ digit, salted-hash, 10-min TTL, 5 attempts.

### `POST /api/orders/<order_id>/cancel/verify`
- Purpose: verify the cancellation OTP and cancel the order.
- Auth and permissions: as send-otp; requires the valid cancel-flow cookie for this order.
- Request: `{otp: string}`.
- Success response: `200` `{"status":"SUCCESS","message":"Order cancelled"}` — status set to `Cancelled` and **stock restored** from the order's `order_items.qty_g` (FR-021; new — legacy cancelled without restoring stock). Restore happens once: the `Order Placed` guard makes a double-cancel fail.
- Errors: `400` `OTP is required` / `Incorrect OTP. Please try again.` / `OTP expired or not found. Please request a new OTP.` / `Only Order Placed orders can be cancelled`; `404` `Order not found`; `403` `Order does not belong to this user`; `429` after 5 failed attempts on the flow.
- Compatibility notes: the stock restore is the new FR-021 behaviour; everything else mirrors legacy (main_routes.py:1781).

## Receipts

### `GET /api/orders/<order_id>/receipt`
- Purpose: render the order receipt as a PDF.
- Auth and permissions: session required (401 `Not logged in`); **owner or admin** (403 `Order does not belong to this user` otherwise — the legacy IDOR N1 is closed).
- Request: none.
- Success response: `200` `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="{order_id}_{user_id}.pdf"` — receipt built from the stored order (items, totals, slot, customer).
- Errors: `404` `Order not found` (includes soft-deleted); 500 on PDF generation failure.
- Compatibility notes: legacy served the PDF to **any** logged-in user for any order id (N1); ownership is now enforced.

### `POST /api/orders/<order_id>/receipt/email`
- Purpose: email the receipt PDF to the order's contact email.
- Auth and permissions: **user role only** (admin → 403; legacy main_routes.py:1915) and owner-only (403 `Order does not belong to this user`).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","message":"Email sent","user_email":"<email>"}`.
- Errors: `401` `Not logged in`; `403` `Order does not belong to this user` (user role) — admin sessions are also rejected with `403` (user-role-only); `400` `No valid email found for this order`; `404` `Order not found`; `502` on mailer failure.
- Compatibility notes: same as legacy except the admin rejection is now an explicit 403 with a message (legacy: bare 403 `role != "user"`).

## Admin users

### `GET /api/admin/users`
- Purpose: list all customer accounts with computed activity status.
- Auth and permissions: admin only (401; 403 `Admin only`).
- Request: optional query `filter=active|inactive` — `active` = password set (can log in), `inactive` = password never set (OTP-registered only).
- Success response: `200` `{"status":"SUCCESS","users":[{"**User","status":"Active"|"Inactive"}],"total":<int>}`.
- Errors: `400` `Invalid filter` for any other value (legacy ignored unknown filters — now rejected); 500 on database failure.
- Compatibility notes: same as legacy (main_routes.py:1961).

### `GET /api/admin/users/search`
- Purpose: search customers by exact id or name substring.
- Auth and permissions: admin only (401; 403 `Admin only`).
- Request: query `q` — required, non-empty.
- Success response: `200` `{"status":"SUCCESS","users":[{"**User","status":"Active"|"Inactive"}],"total":<int>}` — an exact `user_id` match wins (single result); otherwise `full_name ILIKE '%q%'` (case-insensitive).
- Errors: `400` `q is required`.
- Compatibility notes: same as legacy (main_routes.py:1983).

### `GET /api/admin/users/<user_id>`
- Purpose: one customer account.
- Auth and permissions: admin only (401; 403 `Admin only`).
- Request: none.
- Success response: `200` `{"status":"SUCCESS","user":User}`.
- Errors: `404` `User not found`.
- Compatibility notes: same as legacy (main_routes.py:2008).

## Analytics

### `GET /api/admin/analytics`
- Purpose: dashboard statistics.
- Auth and permissions: admin only (401; 403 `Admin only`).
- Request: none.
- Success response: `200`
  ```json
  {"status":"SUCCESS","stats":{
    "total_revenue":0.00,"total_orders":0,"avg_order_value":0.00,
    "orders_placed":0,"orders_out":0,"orders_delivered":0,"orders_cancelled":0,
    "slot_morning":0,"slot_afternoon":0,"slot_evening":0,
    "total_stock_kg":0.00,"low_stock_items":0,
    "total_users":0,"active_delivery_boys":0,"inactive_delivery_boys":0}}
  ```
  Revenue/order aggregates (`total_revenue`, `total_orders`, `avg_order_value`) count **non-cancelled, non-soft-deleted** orders only (FR-033 — legacy included `Cancelled` orders; documented divergence); the status counters include cancelled. `total_stock_kg = sum(stock_g)/1000` (2 dp); `low_stock_items` = products with `stock_g < 5000` g (`LOW_STOCK_THRESHOLD_G`).
- Errors: 500 on database failure.
- Compatibility notes: 120 s cache (legacy TTL preserved), key includes the admin id; invalidated on order status changes.

## Route mapping (legacy → new)

All 60 legacy routes (`.agents/tasks/legacy-inventory-part-a.md`). Pages become Next.js app routes (dynamic segments in `[brackets]`); every `/api` path is unchanged except `GET /health` → `GET /api/health`.

| # | Legacy (Flask) | New (Next.js) | Notes |
|---|---|---|---|
| 1 | `GET /health` | `GET /api/health` | moved under `/api`; DB+Redis state reported (FR-037) |
| 2 | `GET /` | `GET /` | page |
| 3 | `GET /presentation` | `GET /presentation` | page |
| 4 | `GET /login/<role>` | `GET /login/[role]` | page; unknown role falls back to `user` |
| 5 | `GET /register` | `GET /register` | page |
| 6 | `GET /dashboard` | `GET /dashboard` | page |
| 7 | `GET /admin/dashboard` | `GET /admin/dashboard` | page |
| 8 | `GET /profile` | `GET /profile` | page |
| 9 | `GET /settings/security` | `GET /settings/security` | page |
| 10 | `GET /reset-password` | `GET /reset-password` | page |
| 11 | `GET /shop` | `GET /shop` | page |
| 12 | `GET /cart` | `GET /cart` | page |
| 13 | `GET /orders` | `GET /orders` | page |
| 14 | `GET /admin/inventory` | `GET /admin/inventory` | page |
| 15 | `GET /admin/users` | `GET /admin/users` | page |
| 16 | `GET /admin/orders` | `GET /admin/orders` | page |
| 17 | `GET /admin/analytics` | `GET /admin/analytics` | page |
| 18 | `GET /product_images/<filename>` | `GET /product_images/[filename]` | static product images |
| 19 | `POST /api/auth/login` | `POST /api/auth/login` | sets signed session cookie (ADR-0004) |
| 20 | `POST /api/auth/logout` | `POST /api/auth/logout` | cookie delete only; other devices stay signed in |
| 21 | `POST /api/auth/register` | `POST /api/auth/register` | issues signed flow cookie |
| 22 | `POST /api/auth/register/verify` | `POST /api/auth/register/verify` | body re-submits the form (N7 fix) |
| 23 | `POST /api/auth/register/resend-otp` | `POST /api/auth/register/resend-otp` | |
| 24 | `POST /api/auth/password-reset/request` | `POST /api/auth/password-reset/request` | anti-enumeration 200 |
| 25 | `POST /api/auth/password-reset/confirm` | `POST /api/auth/password-reset/confirm` | bumps `session_version` |
| 26 | `GET /api/admin/me` | `GET /api/admin/me` | |
| 27 | `GET /api/users/me` | `GET /api/users/me` | user role only |
| 28 | `PATCH /api/users/me` | `PATCH /api/users/me` | email now format-validated |
| 29 | `POST /api/users/me/password/send-otp` | `POST /api/users/me/password/send-otp` | |
| 30 | `POST /api/users/me/password/resend-otp` | `POST /api/users/me/password/resend-otp` | |
| 31 | `PATCH /api/users/me/password` | `PATCH /api/users/me/password` | bumps `session_version` (new) |
| 32 | `GET /api/admin/inventory` | `GET /api/admin/inventory` | 60 s cache |
| 33 | `GET /api/products` | `GET /api/products` | 60 s cache |
| 34 | `PATCH /api/products/<veg_id>` | `PATCH /api/products/<veg_id>` | |
| 35 | `PATCH /api/promo-items/<vf_id>` | `PATCH /api/promo-items/<vf_id>` | |
| 36 | `POST /api/cart/items` | `POST /api/cart/items` | 409 while checkout pending |
| 37 | `GET /api/cart` | `GET /api/cart` | + `freebie` block (FR-018) |
| 38 | `PATCH /api/cart/items/<item_id>` | `PATCH /api/cart/items/<item_id>` | |
| 39 | `DELETE /api/cart/items/<item_id>` | `DELETE /api/cart/items/<item_id>` | |
| 40 | `POST /api/checkout/razorpay-order` | `POST /api/checkout/razorpay-order` | pending state in Redis, 15-min TTL |
| 41 | `POST /api/checkout/verify` | `POST /api/checkout/verify` | one transaction; idempotent; freebies from DB (N24 fix) |
| 42 | `GET /api/orders` | `GET /api/orders` | owner-only |
| 43 | `GET /api/admin/orders/page-data` | `GET /api/admin/orders/page-data` | slot-priority sort |
| 44 | `GET /api/admin/orders` | `GET /api/admin/orders` | timestamp desc |
| 45 | `GET /api/admin/orders/stream` | `GET /api/admin/orders/stream` | SSE per ADR-0003 (`event:`, `id:`, `Last-Event-ID`) |
| 46 | `PATCH /api/admin/orders/<order_id>/status` | `PATCH /api/admin/orders/<order_id>/status` | |
| 47 | `POST /api/admin/orders/promote-slot` | `POST /api/admin/orders/promote-slot` | |
| 48 | `POST /api/orders/<order_id>/cancel/send-otp` | `POST /api/orders/<order_id>/cancel/send-otp` | owner or admin |
| 49 | `POST /api/orders/<order_id>/cancel/verify` | `POST /api/orders/<order_id>/cancel/verify` | + stock restore (FR-021) |
| 50 | `DELETE /api/admin/orders/<order_id>` | `DELETE /api/admin/orders/<order_id>` | soft delete + cancel (PRD OQ-4 wording flagged) |
| 51 | `GET /api/admin/orders/active` | `GET /api/admin/orders/active` | 30 s cache |
| 52 | `POST /api/admin/cache/clear` | `POST /api/admin/cache/clear` | |
| 53 | `PATCH /api/admin/orders/<order_id>/agent` | `PATCH /api/admin/orders/<order_id>/agent` | |
| 54 | `GET /api/orders/<order_id>/receipt` | `GET /api/orders/<order_id>/receipt` | owner-or-admin (N1 fix) |
| 55 | `POST /api/orders/<order_id>/receipt/email` | `POST /api/orders/<order_id>/receipt/email` | user role only |
| 56 | `GET /api/admin/users` | `GET /api/admin/users` | `filter=active|inactive` |
| 57 | `GET /api/admin/users/search` | `GET /api/admin/users/search` | `q` required |
| 58 | `GET /api/admin/users/<user_id>` | `GET /api/admin/users/<user_id>` | |
| 59 | `GET /api/admin/analytics` | `GET /api/admin/analytics` | revenue excludes cancelled (FR-033); 120 s cache |
| 60 | `POST /api/webhook/razorpay` | `POST /api/webhook/razorpay` | HMAC-verified; origin check exempt (NFR-002) |

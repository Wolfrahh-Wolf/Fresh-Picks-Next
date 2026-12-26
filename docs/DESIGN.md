# Design

Owner: architect. Status: draft

## Design principles

1. **Exact replica, no redesign.** This spec reproduces the legacy Flask UI (`legacy-fresh-picks/templates/` + `legacy-fresh-picks/static/css/dark-theme.css` + the inline `<style>`/`<script>` blocks of each template) 1:1: same layout sections, same components, same icons, same user-visible copy. No new design decisions are made here. Where a locked normative doc (`docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/API-CONTRACTS.md`, `docs/adr/`) mandates a behaviour change, the legacy UI is kept and the new behaviour is layered onto it, marked **new-app change**.
2. **Two sources, strict roles.** Pixels and copy: the legacy templates are the source of truth. Behaviour and data flow: the locked normative docs are the source of truth. Where the two conflict, the locked doc wins and the conflict is listed under Open questions — never resolved silently.
3. **Server-authoritative data.** All money (cart/checkout totals), stock, order state, freebie eligibility and the caller's role come from the server (API-CONTRACTS). The client renders; it never computes money or stock. (Legacy computed cart totals client-side — a documented change, not a design choice.)
4. **Dark-only theme.** One theme, the legacy `dark-theme.css` palette. No light theme, no theme toggle.
5. **Bootstrap 5.3.2 + bootstrap-icons 1.11.3, no CDN.** Legacy loads both from CDN (`base.html` L12–17); the new app serves the same pinned versions locally (ARCHITECTURE: "No CDN … is introduced"). No other UI library is added; no Chart.js (analytics bars are pure CSS, as in legacy). The legacy client-side PDF dependency (html2pdf.js 0.10.1 CDN) does not carry over — receipts are server-generated (ADR-0002); the UI (download button) is unchanged.
6. **Exact copy preservation.** User-visible strings (headings, buttons, toasts, alerts, modal text, emoji) are carried over verbatim from legacy, including known legacy copy bugs, which are preserved as-is and flagged under Open questions rather than silently "fixed" (a user-approved fix is recorded as an explicit deviation — OQ-2, 2026-12-06).
7. **Uniform error surface.** All API errors render the uniform envelope `{"status":"ERROR","message":<string>}` (API-CONTRACTS conventions) into the page's existing alert box or toast, using the exact contract strings. HTTP codes are now meaningful (legacy sent 200 + `ERROR`); 429 bodies add `retry_after` (seconds) and a `Retry-After` header.
8. **Every screen specifies its states.** Each screen below specifies loading, empty, error, success and permission-denied states, including the fixed states mandated for this spec: 409 insufficient stock, 429 rate limiting, expired pending checkout (15 min), `payment.failed` webhook outcome, admin soft-deleted orders, and the register/verify OTP split (account row created at register — FU3 D9; verify gates flow completion).
9. **Responsive and accessibility as documented, not invented.** Legacy responsive rules and ARIA usage are documented verbatim in their sections. Anything legacy does not do is an open question, not a new requirement (all open questions were resolved by the user on 2026-12-06 — see Open questions; OQ-6 made four a11y gaps approved fixes).

## Information architecture

The site is 16 page routes + 1 static-file route + 44 API routes. Full mapping below (verbatim from API-CONTRACTS § Route mapping; all 60 legacy routes — none dropped).

### Roles and visibility

Three roles: **anonymous**, **user** (logged-in customer), **admin** (store operator).

| Route group | Anonymous | User | Admin |
|---|---|---|---|
| `/`, `/presentation`, `/login/[role]`, `/register`, `/reset-password` | ✅ | ✅ | ✅ |
| `/shop`, `/cart`, `/orders`, `/dashboard`, `/profile`, `/settings/security` (user pages) | → redirect `/login/user` | ✅ | → 403 |
| `/admin/dashboard`, `/admin/inventory`, `/admin/users`, `/admin/orders`, `/admin/analytics` | → redirect `/login/admin` | → 307 `/dashboard` | ✅ |

- **New-app change (legacy gap F1):** legacy had no server-side gate on any of the 12 protected page routes — access was enforced only by client JS over `localStorage` (`base.html`). The new app gates all 12 via the edge proxy (`src/proxy.ts`, Next 16 named export `proxy`; CSRF origin check first, then session-cookie presence + role path guard; `/admin/*` → admin role) with full authorization re-checked in services (ARCHITECTURE § Components). Wrong-role on `/admin/*` pages → 307 redirect to `/dashboard`; no session → 307 login redirect (`/login/user` or `/login/admin` by path family).
- **Role rendering is server-side now.** Legacy decided which navbar to show from `localStorage` (`user_id`/`role`); the new app server-renders the role from the session cookie. Same markup, same links.

### Navigation (legacy `base.html` L96–174, verbatim copy/icons)

- **Brand:** `bi-basket3-fill` (accent) + "FreshPicks". Brand `href` by role: anonymous → `/`, user → `/dashboard`, admin → `/admin/dashboard`.
- **Anonymous links:** Login (`bi-box-arrow-in-right` → `/login/user`), Register (`bi-person-plus` → `/register`).
- **User links:** Shop (`bi-shop`), Cart (`bi-cart3`), Profile (`bi-person-circle`), My Orders (`bi-box-seam`), Dashboard (`bi-speedometer2`), Logout (`bi-box-arrow-right`, red `#dc3545`).
- **Admin links:** Inventory (`bi-box-seam`), Orders (`bi-receipt`), Users (`bi-people`), Analytics (`bi-bar-chart-line`), Dashboard (`bi-speedometer2`), Logout.
- Navbar: Bootstrap `navbar expand-lg sticky-top`, min-height 58px; links hover → accent + weight 700; collapses to toggler below 992px.
- **Logout:** link to `/logout` intercepted by JS → `POST /api/auth/logout`, clear session, redirect `/`. **New-app change (ADR-0004):** cookie delete only — other devices stay signed in.
- **Footer (every page):** "FreshPicks — A Fresh Take on Grocery Shopping" / "© 2026 CodeCrafters. All rights reserved."
- **Mid-session 401 (new-app change):** login, password change and password reset each bump `session_version`; any subsequent API 401 redirects the UI to the appropriate login page.

### Route mapping (legacy → new)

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

### Mapping gaps (recorded, none silently dropped)

- **G1 — no legacy 404/403/error page.** The 17 legacy templates contain no error template. The new app needs `not-found` and a 403/error surface; no legacy design exists, so a minimal token-consistent design is required (OQ-3, resolved 2026-12-06 — approved as specified).
- **G2 — `/presentation`: structure kept, content replaced.** Static marketing page; the legacy content named legacy-only technology (C binaries, SHA-256, self-signed X.509, intranet `0.0.0.0`). Resolved (OQ-7, user-approved 2026-12-06): the page structure/layout is kept, its content is replaced with the approved project summary (S2).
- **G3 — legacy `GET /logout` page route** (client-driven redirect page) is folded into the navbar logout flow (`POST /api/auth/logout`); no standalone logout page in the new route table.
- **G4 — legacy page routes were unauthenticated** (F1); gating is a new-app addition (see Roles and visibility).
- **G5 — `GET /health` → `GET /api/health`** is the only path change among the 60 routes.

## User flows

### U1 — Registration (new-app change: OTP split, no account before verify)

1. `/register`: the user fills the **full form up front** (username, email, password, confirm password) — legacy behaviour, kept.
2. `POST /api/auth/register` validates (400 `All fields required` / `A valid email is required` / `Password must be 8+ chars with uppercase, lowercase, digit, and special character.`; 409 `Username already exists`; 429 OTP send 3/hr per email) → issues a **signed flow cookie (10-min TTL)** and sends the OTP email → the response opens the **static-backdrop OTP modal**.
3. Modal actions: **Resend OTP** (`POST /api/auth/register/resend-otp`, 429 3/hr) and **Verify & Complete** (`POST /api/auth/register/verify` — the body **re-submits the full form**, N7 fix).
4. **Success:** "Verified! Redirecting to login..." → `/login/user` after 1800 ms. The account row was created **at register** — the pre-verify insert stands (FU3 D9); verify gates flow completion, not row creation.
5. **Failure states:** 400 `OTP is required` / `Incorrect OTP. Please try again.` / `OTP expired or not found. Please request a new OTP.`; `restart_required:true` (missing/expired flow cookie or incomplete form) → **hide the modal** and show the form error "Please register again" (message `Registration session expired. Please register again.` / `Registration OTP session expired. Please register again.`); 429 after 5 failed verify attempts on one flow (flow invalidated, NFR-003); mailer failure → `otp_sent:false` with `otp_message` "Could not send OTP email. Use resend OTP."
6. **New-app change (N7):** legacy created the account row on `register` and then verified; the new app creates it only on `verify`. UI flow shape (form → modal) is legacy.

### U2 — Login

1. `/login/user` (🛒 "User Login", "Welcome back! Sign in to your account.") or `/login/admin` (🛡️ "Admin Login", "Sign in to the administrator dashboard.").
2. `POST /api/auth/login` → success alert → redirect after 800 ms: user → `/dashboard`, admin → `/admin/dashboard`. Sets the signed session cookie (ADR-0004) and bumps `session_version`.
3. **Errors:** 400 `Required fields missing` / `Invalid role`; 401 `Invalid username or password`; 429 `Too many login attempts. Try again in <n> minutes.` (5/15 min lockout per account+IP, NFR-003) — the UI shows the message; `retry_after` (seconds) is available for a countdown.
4. **Mid-session:** any later API 401 (stale `session_version` after login elsewhere / password change / reset) → UI redirects to the login page.

### U3 — Checkout and payment

1. `/shop` → add item (toast feedback) → totals in navbar/cart from `GET /api/cart` (server-authoritative).
2. `/cart` → **step 1 "My Cart"** (items, qty steppers, remove) → **step 2 "Choose Delivery Slot"** (Morning/Afternoon/Evening cards; "Morning slots receive highest dispatch priority.") → **step 3 "Review Your Order"** (invoice preview + totals) → **Checkout**.
3. Checkout button: **"Connecting…"** with `spinner-border spinner-border-sm` while `POST /api/checkout/razorpay-order` runs (pending state in Redis, 15-min TTL) → Razorpay checkout UI → **"Verifying…"** while `POST /api/checkout/verify` runs (one transaction; idempotent; freebies added from DB — N24).
4. **Success:** step **5 "Order Confirmed"** + receipt download.
5. **Failure states (exact strings, surfaced in the summary-card alert or toast):**
   - `Minimum order amount is ₹100`
   - `Cart is empty`
   - 409 `Cart locked: checkout in progress` — on any `POST`/`PATCH`/`DELETE` cart mutation while a pending checkout is active (15-min TTL)
   - 409 `One or more items are no longer available in the requested quantity.` — **new-app change:** legacy clamped the quantity to 0 and silently continued; the new app **surfaces the failure and rolls back the whole transaction** (no items removed, no stock changes); cart unchanged; error alert in the summary card
   - 502 `Razorpay order creation failed. Please try again later.`
   - `Checkout session expired. Please start over.` — the 15-min pending TTL lapsed between order creation and verify; the user must start checkout over
   - `Payment verification failed - invalid signature`
   - `Payment amount mismatch. Please contact support.`
6. **`payment.failed` webhook (OQ-1, fixed state):** if an order for the payment is still `Order Placed`, the webhook sets it `Cancelled` and restores stock from its `order_items`. The cart is **not consumed** on a failed payment (consumption happens only on successful verify), so the **cart persists**. Customer-facing result: the order appears **Cancelled** in My Orders; the cart items are **intact**. No client-side event exists — the state is reflected on the next page load.

### U4 — Order cancellation (both sides, OTP-gated, ₹50 fee)

- **User:** `/orders` → **Cancel Order** on an order card → `userOtpModal`: "Cancellation Notice — A cancellation fee of ₹50 will be deducted from your payment method within 2-3 working days. An email ..." → "Enter Cancellation OTP" → send (`POST /api/orders/{id}/cancel/send-otp`) → **Confirm** (`/cancel/verify`) / **Resend OTP**.
- **Admin:** `/admin/orders` → **Cancel** → native `confirm()` → `otpModal` (same copy) → same endpoints (`owner or admin`, API-CONTRACTS).
- **Success:** order → `Cancelled`, stock restored (FR-021). The cancelled order remains visible to the owner in My Orders with the ❌ badge.

### U5 — Admin order fulfilment (live)

1. `/admin/dashboard`: SSE stream active; **"New Order Received"** toast with `{order_id} | ₹{total} | {slot} Slot`; four stat cards from the admin APIs (`GET /api/admin/me` for the name; active-order data).
2. `/admin/orders`: live clock (en-IN 24h), filter pills, slot-sorted enriched order list (`GET /api/admin/orders/page-data`). Actions: **View** (items modal), **Dispatch** (status → `Out for Delivery`), **Delivered** (status → `Delivered`), **Cancel** (U4 admin side), **Receipt** (`GET /api/orders/{id}/receipt` → `application/pdf` attachment `filename="{order_id}_{user_id}.pdf"`), delivery-boy assignment (`PATCH /api/admin/orders/{id}/agent`), slot promotion (`POST /api/admin/orders/promote-slot`).
3. Soft-deleted orders never appear in any of these surfaces (see fixed state F5).

### U6 — Password reset

1. `POST /api/auth/password-reset/request` (anti-enumeration: 200 whether or not the email exists; 429 3/hr per email) → email with token link.
2. `/reset-password` with token: missing/invalid token → "Invalid reset link. Please request a new password reset."
3. `POST /api/auth/password-reset/confirm` → 400 `Invalid or already-used reset link.` / `Reset link expired. Please request a new one.`; success → "✓ Password reset successful! Redirecting to login…" → `/login/user` after 2000 ms; bumps `session_version` (all existing sessions invalidated).

### U7 — Password change (security page)

Current password + new password (strength bar + requirements checklist) → `POST /api/users/me/password/send-otp` ("The code remains valid for 10 minutes.") → verify OTP → `PATCH /api/users/me/password` (400 `All fields required` / `Password must be 8+ chars with uppercase, lowercase, digit, and special character.` / `Incorrect OTP. Please try again.` / `OTP expired or not found. Please request a new OTP.`; 401 `Not logged in`; 429 send 3/hr) → success; bumps `session_version`.

### U8 — Admin order deletion (fixed state: soft delete)

Admin **DELETE** `/api/admin/orders/{id}` → the row is **retained and marked deleted** (`deleted_at`/`deleted_by`, per `docs/DB.md`), and **if the status is `Order Placed`, it is set to `Cancelled`** — with **no stock restore** (the goods may already be packed; stock was deducted at order creation — API-CONTRACTS L373). This is a user-approved deviation from legacy hard delete (PRD OQ-4, 2026-12-05). The marked row is the **audit trail** (FR-030): it is **excluded from every admin list, the SSE stream, and all analytics views**. No admin UI surface renders it. See OQ-4 (resolved 2026-12-06: no UI display — the spec follows the locked docs).

## Screens and states
Cover loading, empty, error, success and permission-denied states.

Every page = sticky-top role-aware navbar + content + footer + a per-page toast mechanism. Shared state patterns:

- **Loading:** inline `spinner-border spinner-border-sm` in the acting button (`.spinner-sm` 1rem, 0.6s spin) and/or page-specific skeleton (analytics).
- **Error:** page alert box (`.alert` with `role="alert"`) or toast; message = exact API-CONTRACTS string from the uniform envelope.
- **Empty:** page-specific empty block (copy below) or a bare empty list where legacy has none (recorded as-is).
- **Permission-denied:** no session → login redirect (user pages → `/login/user`, admin pages → `/login/admin`); wrong role → 403 page (G1/OQ-3); foreign resource id → 403/404 (service-layer ownership, ARCHITECTURE).
- **404:** new minimal `not-found` page — no legacy design exists (G1/OQ-3).

### S1 — `/` (public, `index.html`)

Static marketing page, no API calls, no dynamic states.
- **Hero** (`.lp-hero`, min-height 75vh): `bi-basket3-fill` logo; title "**Fresh** Picks" (accent on "Fresh"); tagline "Your neighbourhood grocery store, now online.<br>Fresh produce, fast delivery."; CTA "Get Started" (`bi-rocket-takeoff`, btn-primary → `#portals`); `bi-chevron-double-down` scroll hint (`aria-hidden`).
- **Portal cards:** "Admin Portal" card → "Admin Login" (`bi-shield-lock`) → `/login/admin`; "User Portal" card → `/login/user`.
- **Quick Demo Access card** (`bi-key` / `bi-key-fill`): demo credentials `Admin` / `Admin@123` and `User` / `User@123` in `code` elements.
- **Sections:** "Algorithmic Core" (`bi-diagram-3-fill`) and "Cloud Infrastructure & Stack" (`bi-cloud-fill`).
- **States:** none (static). Kept as-is (1:1), including its legacy tech-claim sections (e.g. the "SHA-256 Cryptography" badge) — OQ-7 covered `/presentation` only.

### S2 — `/presentation` (public, `presentation.html`)

Static marketing page. **Resolved (OQ-7, user-approved 2026-12-06):** keep the legacy page structure and layout; replace its content with the approved project summary below — the legacy content (C binaries, SHA-256, self-signed X.509 certificates, intranet `0.0.0.0` deployment) is dropped.
- **Approved content (verbatim):** Fresh Picks Next is a production-grade grocery e-commerce app. Frontend: Next.js 16.5.1 (App Router) + React 19 + TypeScript, styled with Bootstrap 5.3 and the Fresh Picks design system. Backend: Next.js route handlers, PostgreSQL via Drizzle ORM, Redis for sessions, caching, rate limiting and realtime pub/sub. Payments: Razorpay with signature-verified, replay-safe webhooks. Email: SMTP locally, Resend in the cloud. Realtime: Server-Sent Events for live admin order updates. Deployment: Docker Compose — app + Postgres + Redis, with migrations, seeds and health checks on start.
- **States:** none (static).

### S3 — `/login/[role]` (public, `login.html`)

- **Layout:** centered card; role icon 🛡️ (admin) / 🛒 (user); title "Admin Login" / "User Login"; sub-copy "Sign in to the administrator dashboard." / "Welcome back! Sign in to your account."; form: Username (label + `placeholder="Enter your username"`), Password (`placeholder="Enter your password"`), submit "Login" (btn). Unknown role segment falls back to `user`.
- **Alert box** `#alertBox` (`.alert d-none`, `role="alert"`) for error/success.
- **States:** loading — button spinner during `POST /api/auth/login`; error — alert with 400 `Required fields missing` / `Invalid role`, 401 `Invalid username or password`, 429 `Too many login attempts. Try again later.` (`retry_after` available); success — green alert → redirect after 800 ms (user → `/dashboard`, admin → `/admin/dashboard`).

### S4 — `/register` (public, `register.html`)

- **Layout:** form card: Username, Email, Password, Confirm Password; submit **Register**. On success the **static-backdrop OTP modal** opens (legacy behaviour: the full form is already collected).
- **OTP modal:** "Enter OTP" input (**new-app change:** accepts 6+ digits — new OTPs are 6+ digits per API-CONTRACTS; legacy `maxlength=4`, OQ-5); buttons **Resend OTP**, **Verify & Complete**, and dismiss.
- **States:** loading — button spinners; error (form) — 400 `All fields required` / `A valid email is required` / `Password must be 8+ chars with uppercase, lowercase, digit, and special character.`, 409 `Username already exists`, 429 (send 3/hr); error (modal) — 400 `OTP is required` / `Incorrect OTP. Please try again.` / `OTP expired or not found. Please request a new OTP.`; **`restart_required:true`** → hide modal, form error "Please register again"; **mailer failure** → modal note "Could not send OTP email. Use resend OTP."; 429 after 5 failed verifies (flow invalidated); success — "Verified! Redirecting to login..." → `/login/user` after 1800 ms.
- **Fixed (N7):** no account exists before verify.

### S5 — `/reset-password` (public, `reset_password.html`)

- **Layout:** centered card, 🔑 icon; New Password + Confirm Password with the same requirements rule (8+ chars, upper, lower, digit, special); submit.
- **States:** loading — button spinner; **bad token** (missing/invalid) — "Invalid reset link. Please request a new password reset."; error — 400 `Invalid or already-used reset link.` / `Reset link expired. Please request a new one.` / `Password must be 8+ chars with uppercase, lowercase, digit, and special character.`; success — "✓ Password reset successful! Redirecting to login…" → `/login/user` after 2000 ms.

### S6 — `/dashboard` (user, `user_home.html`)

- **Layout:** welcome banner (`.welcome-banner`, 4px accent left border) "Hey, {username}! 👋" (username in accent-light); three nav cards — Shop (3px accent left border → `/shop`), My Orders (3px success → `/orders`), Profile (3px warning → `/profile`); **Account Information** card (`.profile-field` rows: Username, User ID as `.id-badge`, email/phone/address per `GET /api/users/me`); quick-actions/logout card.
- **States:** loading — spinner during `GET /api/users/me` (user role only); error — alert on fetch failure; empty — n/a; success — fields populated; permission-denied — no session → `/login/user`, admin role → 403.
- **Logout card copy (user-approved deviation from legacy 1:1 — OQ-2, 2026-12-06):** the card reads **"End your current session."** — the legacy admin-worded variant on the user page is dropped.

### S7 — `/profile` (user, `profile.html`)

- **Layout:** profile-field rows with **pencil inline edit** (`bi-pencil`) per editable field; save per field via `PATCH /api/users/me {field, new_value}`.
- **States:** loading — "Saving…" on the acting field; error — `Cannot be empty` / `All parts required` (name parts) / `Server error`, plus 400 format errors (email now format-validated) and 401; success — field value updates in place; permission-denied — 401 → login, 403.

### S8 — `/settings/security` (user, `security.html`)

- **Layout:** card with red shield icon and 3px danger top border; Current Password, New Password with **4-segment strength bar**, Confirm Password; requirements checklist (8+ chars / uppercase / lowercase / digit / special character); "The code remains valid for 10 minutes."
- **OTP modal** (send-otp → verify; legacy `maxlength=4`, new 6+ digits — OQ-5).
- **States:** loading — button spinners; error — 400 `All fields required` / `Password must be 8+ chars with uppercase, lowercase, digit, and special character.` / `Incorrect OTP. Please try again.` / `OTP expired or not found. Please request a new OTP.`; 401 `Not logged in`; 429 OTP send 3/hr; success — password changed, `session_version` bumped (other sessions invalidated).

### S9 — `/shop` (user, `shop.html`)

- **Layout:** header row "**Minimum order:** ₹100" + **Bootstrap `progress` bar** (the only page using the BS progress component) with label states: `₹0 / ₹100` (muted) → `₹X.XX / ₹100 needed` (danger, <75%) → "Almost there! ₹X.XX / ₹100" (accent-light, 75–99%) → "✓ Ready to checkout - ₹X.XX" (success, ≥100); fill = accent below ₹100, success at ₹100+; on reaching ₹100 the message "✔ Minimum order reached! You can place your order." Search/filter controls.
- **Product grid:** `row row-cols-1 row-cols-sm-2 row-cols-md-2 row-cols-xl-3 row-cols-xxl-4 g-3`; product cards (`.veg-card`): image (`/product_images/[filename]`), name, veg tag (`TAG_COLORS`), price, stock; **out of stock** — `opacity-50` card + `.oos-overlay` "Out of Stock" (disabled add); low stock <5000 g flagged; **quantity selector** 250 g / 500 g / 1 kg + custom input (`input-group`, the only page using input-group; min 50 g, max stock_g, step 50).
- **Cart toast** (`#cartToast`, bottom-right, 2.8 s): success on add; failure "✗ {message||Failed to add item.}".
- **States:** loading — `#productGrid` hidden until `GET /api/products` resolves (fade-in); empty — `#emptySearch`: 🥦 + "No vegetables match your search." + "Clear Filters" button (shown for no matches **and** zero products); error — toast with API message; permission-denied — 401 → `/login/user`, admin → 403.

### S10 — `/cart` (user, `cart.html`) — the core transactional screen

Five-state wizard; `pageTitle` and step indicator (`[1, 2, 3, 5]`) update per state; `window.scrollTo` to top on each transition.

- **Step 1 — "My Cart":** item rows (image, name, veg badge, qty stepper, line amount, remove); `is_free` items show a 🎁 **FREE** badge and "FREE" as the line amount. **Custom min-order bar** (`.cart-progress-track` / `.cart-progress-fill` with `role="progressbar"`, 0.78rem label, pulse animation; fill `--danger` → `--warning`/accent → `--success`) plus "Add ₹{amtNeeded} more to proceed" while below minimum.
- **Freebie UI (legacy markup; server-driven now — FR-018):** legacy hardcoded `FREEBIE_THRESHOLD = 500` and computed from **client** totals; **new-app change:** the identical UI renders from the server `freebie` block on `GET /api/cart` — `{applicable, trigger_amount: 500, paid_total}` (server-authoritative; freebies added from DB at verify, N24). Elements and exact copy:
  - `#freebieNotice` (`.cart-freebie-banner`): "🎁 Freebie unlocked! Curry Leaves & Coriander added at checkout." / "You'll receive free Curry Leaves & Coriander with your order (applied automatically at checkout)."
  - `#freebieProgressBox` + `#freebieProgressText` (below threshold): "Add ₹X.XX more to unlock free Curry Leaves & Coriander"
  - `#prev-freebie-box` + `#prev-freebie-text` (tier display): "You've unlocked **N×50g** each of **Curry Leaves** & **Coriander** - FREE! (₹total ÷ ₹500 = ×N)"
- **Order Summary card** (`.cart-summary-sticky`, `col-lg-4`): Subtotal, Delivery, Total — **all values rendered from `GET /api/cart`** (new-app change: legacy computed these client-side).
- **Step 2 — "Choose Delivery Slot":** heading "Select Delivery Slot" (`bi-truck`); slot cards **Morning** / **Afternoon** / **Evening** (`data-slot`, selected state); note "Morning slots receive highest dispatch priority."
- **Step 3 — "Review Your Order":** invoice preview (`renderInvoicePreview`) + summary totals + **Checkout** button.
- **Checkout in flight:** button label "Connecting…" (spinner) during `POST /api/checkout/razorpay-order` → Razorpay UI → "Verifying…" (spinner) during `POST /api/checkout/verify`.
- **Step 5 — "Order Confirmed":** confirmation + receipt download (server PDF, ADR-0002 — legacy's client-side html2pdf path does not carry over, OQ-8).
- **Fixed state — 409 insufficient stock:** `One or more items are no longer available in the requested quantity.` at checkout: the failure is **surfaced** (legacy clamped to 0) and the **whole transaction rolls back**; cart unchanged; error alert in the summary card.
- **Fixed state — cart lock:** 409 `Cart locked: checkout in progress` on any cart mutation while a pending checkout is active (15-min TTL); shown as toast/alert, mutation not applied.
- **Fixed state — expired checkout:** `Checkout session expired. Please start over.` when the 15-min pending TTL lapses before verify; user restarts checkout.
- **States:** empty — `#emptyCartState`: 🛒 + "Your cart is empty" + "Add some fresh vegetables to get started!" + "Browse Products" (`bi-basket`) → `/shop`; loading — button spinners + grid fade; error — the exact strings listed in U3; success — step 5; permission-denied — 401 → `/login/user`, admin → 403.

### S11 — `/orders` (user, "My Orders", `user_orders.html`)

- **Layout:** header "📦 My Orders"; order cards with status badge from `STATUS_META` — "Order Placed" 🛒 (blue `#9cdcfe` on `rgba(0,122,204,0.15)`), "Out for Delivery" 🛵 (`#ffc107` on `rgba(255,193,7,0.15)`), "Delivered" ✅ (`#28a745` on `rgba(40,167,69,0.15)`), "Cancelled" ❌ (red); **3-step tracker** (`.tracker-step` dots + connectors; done steps accent; Delivered adds a green glow + radiating pulse with injected `bi-check-lg`); invoice table (`.fp-invoice-table`).
- **Actions:** View items (`userItemsModal`), **Receipt** (server PDF download — ADR-0002), **Email receipt** (user role only, `POST /api/orders/{id}/receipt/email`), **Cancel Order** (`userOtpModal`, U4 copy: ₹50 fee, 2-3 working days).
- **States:** loading — spinner during `GET /api/orders` (owner-only); **empty — 📦 + "You haven't placed any orders yet." + "Browse products →" (`/shop`)** (legacy user_orders.html L764-771); error — alert with API message; items-modal empty — "No items found."; success — updated status badge/tracker after cancel/refresh; permission-denied — 401 → login; foreign order id → 403/404.
- **`payment.failed` outcome (OQ-1):** a failed payment shows the order as **Cancelled** here while the user's cart remains intact (U3.6).

### S12 — `/admin/dashboard` (admin, `admin_dash.html`)

- **Layout:** "Welcome! {admin_name}" banner (`bi-shield-check`, from `GET /api/admin/me`); four stat cards (live order counts/amounts); the only page with the **SSE client** (legacy `new EventSource("/api/admin/orders/stream")`, L340).
- **Order toast** (`#order-toast-wrap`, bottom-right): `.order-toast` min-width 280px, 4px accent left border, auto-removed after 6 s; copy "New Order Received" + `{order_id} | ₹{total} | {slot} Slot`.
- **States:** loading — stat fetch spinner; error — alert; **stream down** — see Realtime UX below; permission-denied — 401 → `/login/admin`, user session → 403.

### S13 — `/admin/inventory` (admin, `admin_inventory.html`)

- **Layout:** legacy shop-style two-column layout restored in B7 — sidebar category filter + pill search, quick-nav strip, collapsible category sections (inline tag SVG), stock bars (veg /100000, promo /20000, <5000 g low-stock), editable stock/price/validity cells with 800 ms debounce, validity quick-selects (3/5/7 d), "+5 Kg" refill with accent flash, `saving-dot`; toast container `#toastContainer` — desktop base bottom-**right** via the global rule, bottom-**left** 1rem only at the ≤768 px mobile span (B7 resolution — see Parity rulings; the earlier "bottom-left" text misread the mobile-span rule as the base).
- **States:** loading — SSR replaces the legacy client fetch + loading spinner (B7 deviation, recorded in the component header); empty — bare empty state where legacy has none; error — `fp-toast` with API message (400 validation, 409; verbatim toasts `{id} saved ✓` / `Error: {msg}` / `Save failed - check server`); success — saved row updated; permission-denied — 401 → `/login/admin`, user → 403.

### S14 — `/admin/orders` (admin, `admin_orders.html`)

- **Layout:** live clock (en-IN, 24h); filter pills; order list (slot-priority sorted, `GET /api/admin/orders/page-data`) with **status header cards** — `.card-header.status-placed` / `.status-out-delivery` / `.status-delivered` (4px left border accent/warning/success + 7% tint of that colour).
- **Actions per order:** **View** (`itemsModal`, `modal-lg`), **Dispatch**, **Delivered**, **Cancel** (native `confirm()` → `otpModal`, 420px, U4), **Receipt** (server PDF).
- **States:** loading — spinner; **empty** — "No orders at the moment." (zero orders) / "No orders match this filter." (filtered); error — alert; success — status header updates; permission-denied — 401 → `/login/admin`, user → 403.
- **Fixed state — soft-deleted orders (OQ-4):** orders deleted via `DELETE /api/admin/orders/{id}` are **not shown** in this list, in the stream, or in analytics; the retained marked row (`deleted_at`) is the audit trail only (FR-030).
- **No SSE on this page** (legacy stream lives only on the dashboard); refreshes are manual.

### S15 — `/admin/users` (admin, `admin_users.html`)

- **Layout:** search input (300 ms debounce → `GET /api/admin/users/search`, `q` required); tabs **All / Active / Inactive** (`GET /api/admin/users?filter=active|inactive`); users table.
- **Detail modal** (`#ud-modal`, `modal-md` centered): "Loading profile…" while `GET /api/admin/users/{user_id}` runs; errors "Could not load profile." / "Data Load Failed - network error."
- **States:** loading — "Loading profile…" + table spinner; empty — empty table/row per legacy; error — modal strings above; success — populated modal/table; permission-denied — 401 → `/login/admin`, user → 403.

### S16 — `/admin/analytics` (admin, `admin_analytics.html`)

- **Layout:** "Analytics Dashboard" / "Live Platform Metrics - all-time view"; KPI cards 💰 (total revenue) / 📦 (total orders) / 📊 (avg order value) / 👥 (users/stock metrics); **pure-CSS bar charts** (no Chart.js); status chips **All / Placed / OFD / Delivered / Cancelled**; orders table with search (250 ms debounce).
- **States:** **loading** — skeleton "Loading analytics data…"; **filtered-empty** — 🔍 block when the status filter matches nothing; **error** — "Data Load Failed" and "Orders Table Unavailable" (`bi-wifi-off`); success — populated KPIs/bars/table; permission-denied — 401 → `/login/admin`, user → 403.
- **Data semantics (documented divergences):** revenue/order aggregates count **non-cancelled, non-soft-deleted** orders only (legacy included cancelled — FR-033); status counters include cancelled; 120 s cache (legacy TTL preserved), key includes admin id, invalidated on order status changes.

### S17 — 404 `not-found` (new, G1)

No legacy design exists. Minimal page in the shared shell (navbar + footer, token palette) with a 404 message and a link back to the role-appropriate home. Exact copy is approved as specified (OQ-3, resolved 2026-12-06).

### S18 — 403 forbidden (new, G4)

Rendered when a logged-in role opens a page it may not (user → `/admin/*`, admin → user pages). Minimal token-consistent page: message + link to the role's home. Exact copy is approved as specified (OQ-3, resolved 2026-12-06).

### Realtime UX — admin order stream (SSE, ADR-0003)

The only realtime surface in the app; **admin-side only** (legacy `admin_dash.html` L340; the new app keeps it there).

- **Legacy behaviour (recorded as-is):** no event `id:` handling, no keepalive handling; `onerror` → `stream.close()` + `setTimeout(connectOrderStream, 3000)`.
- **New-app change (mandatory, per ADR-0003 + API-CONTRACTS):**
  - Events: `event: order`, `id: <monotonic timestamp + sequence>`, `data` = `{order_id, number, status, total, vendor, slot, ts}` (`vendor` = the ordering customer's full_name — documented mapping).
  - **Dedupe on the event `id:`** (timestamp+sequence) and on `order_id` + `status`; delivery is **at-least-once**, events are hints — on any mismatch the UI re-reads state from `GET /api/admin/orders/active`.
  - **Keepalive:** `: keepalive` comment line every 25 s (legacy cadence).
  - **Reconnect/resume:** `EventSource` auto-reconnects and sends `Last-Event-ID`; the handler re-sends a **bounded snapshot** of recent orders as `order` events, then tails the live channel (cross-container fan-out via Redis pub/sub; a subscriber uses a dedicated Redis connection).
  - **Stream unavailable:** `503 "Live stream unavailable"` when the Redis subscriber is down → `EventSource` auto-reconnects; the UI falls back to **manual refresh** (stat cards/list refresh on demand) rather than showing a broken state.
  - **Toasts:** "New Order Received" + `{order_id} | ₹{total} | {slot} Slot` (S12), deduped as above.

## Design tokens and components

Source of truth for pixels: `legacy-fresh-picks/static/css/dark-theme.css` (the `:root` block, L26–58) + per-template inline `<style>` blocks. The new app ports these verbatim. CSS file organization (where each ported block lives) is governed by `docs/adr/0007-css-architecture.md` (proposed 2026-12-25).

### Tokens (`:root`, exact values)

| Token | Value | Use |
|---|---|---|
| `--bg-main` | `#1e1e1e` | page background |
| `--bg-surface` | `#252526` | cards, surfaces |
| `--bg-elevated` | `#2d2d30` | elevated surfaces |
| `--accent` | `#007acc` | primary brand colour, links, primary buttons |
| `--accent-hover` | `#1e97e8` | accent hover |
| `--text-primary` | `#ffffff` | body text |
| `--text-bright` | `#ffffff` | emphasized text |
| `--text-muted` | `#858585` | secondary text |
| `--accent-light` | `#5bb8ff` | accent highlights (e.g. "Almost there" label, username in banner) |
| `--border-color` | `#3e3e42` | borders, dividers |
| `--success` | `#28a745` | success state |
| `--danger` | `#f44747` | danger state (note: distinct from Bootstrap's `#dc3545`, which is used for the Logout link) |
| `--warning` | `#cca700` | warning state |
| `--font-main` | `"Segoe UI", "Inter", system-ui, sans-serif` | body + headings |
| `--font-mono` | `"Consolas", "Courier New", monospace` | `.id-badge`, `.count-pill` |
| `--radius` | `6px` | cards, buttons, inputs |
| `--radius-lg` | `10px` | larger cards/modals |
| `--transition` | `0.2s ease` | default transition |

### Typography and base

- Body: 14px / line-height 1.6, `--font-main`, on `--bg-main`.
- Headings: weight 600, letter-spacing `-0.02em`.
- Navbar: min-height 58px, `sticky-top`.
- Footer text: 0.82rem.
- Table headers: uppercase, 0.8rem, letter-spacing 0.06em.
- Scrollbar: 8px styled.
- Focus rings: buttons `0 0 0 3px rgba(0,122,204,0.45)` (`:focus-visible`); form controls `0 0 0 3px rgba(0,122,204,0.2)`.

### Bootstrap 5.3.2 components actually used by the legacy markup

| Component | Where |
|---|---|
| `navbar` (`expand-lg`, `sticky-top`) + collapse toggler | `base.html` (all pages) |
| `card` / `card-header` / `card-body` (+ custom `.status-*` headers) | all content pages |
| `badge` | product/veg tags, counts |
| `alert` (+ `role="alert"` boxes) | login, register, per-page errors |
| `form-control` / `form-select` / `form-label` | all forms |
| `modal` | 8 modals: `#ud-modal` (admin_users, `modal-md`), `#itemsModal` (admin_orders, `modal-lg`), `#otpModal` (admin_orders, 420px), `#cartCancelModal` (cart, 440px), `#userItemsModal` + `#userOtpModal` (user_orders), `#otpModal` (register + security, static backdrop) |
| buttons (primary/secondary/danger, `btn-sm`, `btn-action`) | all pages |
| `table` | admin tables, invoice tables |
| `progress` | **`shop.html` only** (min-order bar) |
| `spinner-border spinner-border-sm` | acting buttons |
| `input-group` | **`shop.html` only** (custom qty) |
| grid: `container` / `row` / `col`, `row-cols-*` | all pages (shop grid, cart `col-lg-4`, dashboard `col-lg-6`) |

**Not used in legacy (not to be introduced):** `list-group`, `form-check`, Bootstrap's built-in toast component (all toasts are custom, below).

### Custom components and classes (port verbatim)

- `.welcome-banner` — 4px accent left border (user dashboard).
- `.id-badge` — mono pill, `rgba(0,122,204,0.15)` background.
- `.count-pill` — mono accent pill.
- `.empty-state` — 3rem/1rem padding, icon 2.5rem at 0.5 opacity.
- `.spinner-sm` — 1rem spinner, 0.6s spin.
- `.card-header.status-placed` / `-out-delivery` / `-delivered` — 4px left border accent/warning/success + 7% tint background.
- **Toasts — four per-page inline implementations, no shared module** (each page's `showToast` differs):
  | Page | Container | Position | Behaviour |
  |---|---|---|---|
  | `cart.html` | `#toastContainer` (`aria-live="polite"`) | fixed, 1.5rem/1.5rem, z-9999 | `showToast(message, type="info", duration=4000)` |
  | `shop.html` | `#cartToast` | bottom-right | `showToast(message, isSuccess)`, 2.8 s |
  | `admin_inventory.html` | `#toastContainer` | bottom-**right** desktop base (dark-theme.css global rule); bottom-**left** 1rem at ≤768 px mobile span only (B7 correction — earlier text conflated the mobile-span rule with the base) | span-based toasts |
  | `admin_dash.html` | `#order-toast-wrap` | bottom-right | `.order-toast` min-width 280px, 4px accent left border, 6 s auto-remove |
- **Custom progress bars:** cart's `.cart-progress-track` / `.cart-progress-fill` (`role="progressbar"`, 0.78rem label, pulse) — distinct from shop's Bootstrap `progress`.
- `.tracker-step` (user orders tracker, done-state accent connectors, Delivered green glow + `fp-pulse-green`).
- **Class families restored during UI-replica B0–B8** (all in CSS modules per ADR-0007; E2E-coupled ones render with literal DOM names):
  - `lp-*` — landing `/` hero/portals/feature cards/engineering cards + accent-green/orange/purple variants (`src/app/page.module.css`, B1).
  - `presentation-*` — `/presentation` hero/sections/pres-grid/unified cards (`presentation.module.css`, B2; rules of sanctioned-dropped sections ported inert per OQ-5/S2).
  - `auth-*` — shared login/register shell (`auth.module.css` + per-page `login.module.css` 440 px / `register.module.css` 520 px cards, B3).
  - `strength-*` + 4-segment `sb1`–`sb4` bars — reset-password + security pages (B3).
  - `stat-card-*` / `security-card` / `.dashboard-root`-scoped rules — dashboard (B4, `dashboard.module.css`).
  - `pf-*` — profile inline editing (`pf-edit-btn`/`pf-inline-edit`/`pf-save-btn`/`pf-cancel-btn`/`pf-save-status`; legacy `row-*`/`inp-*` ids kept as DOM hooks; `profile.module.css`, B5).
  - Cart/checkout — `cart-*` (header/step bar/`step-pill`/`step-line`/toast/progress/item-row/summary/freebie/empty) + `slot-card*`/`checkout-spinner`/`.checkout-step`/order-confirmed (`cart.module.css`, B6).
  - `inv-*` family — admin inventory (`inv-layout`/`inv-sidebar`/`inv-cat-*`/`inv-card*`/`stock-bar-*`/`field-*`/`validity-*`/`btn-refill`/`saving-dot`/`fp-toast`/`promo-badge`/`inv-quick-*`; `inventory.module.css`, B7; dead legacy `.inv-cat-badge`/`.inv-item-meta`/`.inv-sidebar-cats` skipped).
- Keyframes: legacy global — `spin`, `fadeIn`, `pulse`, `slideInRight`, `fp-pulse-green` (single definitions in `src/app/globals.css`, mirrored in vendored `public/css/dark-theme.css`; D-15 dedupe). **`*.module.css` files must declare LOCAL `@keyframes` copies for any animation they reference** — Turbopack scopes animation names inside CSS modules and never aliases the unscoped global definitions, so bare-name references resolve only to module-local keyframes (F-4, 2026-12-25: `cart.module.css` local `spin`/`fp-pulse-green`; `inventory.module.css` local `fadeIn`/`pulse`/`slideInRight`; globals stay canonical for global consumers). Legacy page-scoped — `lp-float`, `lp-bounce` (`page.module.css`, B1) and `float` (module-scoped, `presentation.module.css`, B2). Non-legacy additions (orders feature, pre-replica): `deliveredPulse`, `pulseDot`.
- **Icons:** bootstrap-icons 1.11.3 (served locally, no CDN) + emoji glyphs used in copy (🎁 🛒 🛵 ✅ ❌ 📦 🔑 🛡️ 💰 📊 👥 👋 🔍 🥦).
- **Receipts:** new app uses server-side PDF (pdfkit + DejaVu, ADR-0002) returned as `application/pdf` attachment `filename="{order_id}_{user_id}.pdf"`; the legacy user-side html2pdf.js 0.10.1 (CDN) client path does **not** carry over (OQ-8). The legacy admin receipt (`FPDF2`) is likewise replaced by the same server mechanism.

## Responsive behaviour

Legacy uses Bootstrap 5 grid breakpoints plus per-template `@media` rules. The new app ports both verbatim (no new breakpoints, no new collapse points).

### Bootstrap grid breakpoints (5.3 defaults, as used)

- `sm` 576 / `md` 768 / `lg` 992 / `xl` 1200 / `xxl` 1400.
- Navbar collapses to toggler below `lg` (992).
- Verified grid usages: shop product grid `row-cols-1 → sm-2 → md-2 → xl-3 → xxl-4`; cart Order Summary `col-lg-4` (stacks below 992); user dashboard `col-lg-6`; index portal cards stack on narrow screens.

### Custom media queries per legacy template (verified breakpoint sets)

| Template | Custom breakpoints |
|---|---|
| `base.html` | none beyond the `lg` navbar collapse |
| `index.html` | 1024, 768 |
| `presentation.html` | 1024, 768 |
| `login.html` | 1024, 768 |
| `register.html` | 768 |
| `shop.html` | `min-width: 992`, `max-width: 991.98`, `max-width: 479`, 1024, 768 |
| `cart.html` | 1024, 768 |
| `user_home.html` | 1024, 768 |
| `user_orders.html` | 640, 1024, 768 |
| `profile.html` | 1024, 768 |
| `admin_dash.html` | 768 |
| `admin_inventory.html` | 1024, 768 |
| `admin_orders.html` | 1024, 768 |
| `admin_users.html` | 480, 1024, 768 |
| `admin_analytics.html` | 900, 500, 768, 600, 1024, 768 |

What the rules do, as verified: shop's 992/479/1024/768 queries adjust the header/progress layout, grid density and card paddings at those widths; cart's 1024/768 stack the two-column (items | summary) layout; user_orders 640 adjusts the tracker/order card; admin_analytics compacts the KPI row and bars at 900/500/600; admin_users 480 compacts the table; the rest are padding/margin compaction. The exact property lists live in the legacy templates and are ported 1:1 — this doc records the breakpoint contract, not each CSS declaration.

## Accessibility requirements

What the legacy UI actually does (verified in the templates) — ported verbatim:

- `role="alert"` on all page alert boxes (e.g. login `#alertBox`).
- `role="progressbar"` on the cart min-order bar (`.cart-progress-fill`).
- `aria-live="polite"` on the cart `#toastContainer`.
- Bootstrap modals: `tabindex="-1"`, `aria-hidden` toggled by the framework, BS 5 default focus trap + Esc-to-close.
- Navbar collapse toggler carries an `aria-label`; decorative icons/emoji are `aria-hidden` where legacy marks them (e.g. the index scroll hint).
- Auth forms use proper `<label for>` pairs (`form-label`).
- Semantic structure: `nav` / `header` / `footer` elements; one `h1` per page.
- Keyboard: Bootstrap buttons/inputs/modals are keyboard-operable as shipped.

**Approved fixes (user-approved 2026-12-06 — OQ-6; the four legacy gaps below are requirements for the new app. No visual change: look, copy and flows stay 1:1; production-grade bar):**

- **Skip-to-content link** — legacy has none; the new app adds one (standard visually-hidden-until-focused pattern).
- **Reduced motion** — legacy has no `prefers-reduced-motion` handling for `pulse` / `fp-pulse-green` / `spin`; the new app must honour the preference (disable or freeze those animations when it is set).
- **Muted-text contrast** — legacy `--text-muted` (`#858585`) on `--bg-main` (`#1e1e1e`) was never verified against WCAG; the new app must meet the contrast ratio (adjust the token value if needed).
- **Keyboard-operable cards** — legacy slot cards and qty presets are interactive `div`s with `onclick` and no verified keyboard alternative; the new app must make them keyboard-operable (focusable + activatable, no visual change).

**Documented, not required (not among the approved four):**

- Emoji-only status art (🛒/🛵/✅/❌) is always paired with a text label in `STATUS_META`, but standalone emoji icons (🎁, 🔑, 🛡️) carry no `aria-label`/alt.

## Parity rulings and recorded deviations (UI-replica B0–B8)

Recorded at B8 close (2026-12-25). Rulings come from the plan review (`.agents/tasks/ui-legacy-replica-audit.md`); per-batch details live in component/module header comments and `CHANGELOG.md` `### Fixed` entries.

### Additive/behavioural deviations — KEEP (plan-review OQ-9)

Each is either a fix for broken/missing legacy behaviour (the replica goal's "unless something is broken" clause) or invisible across the six parity dimensions (a11y):

1. **Logout redirect → `/login/user`** (dashboard Sign Out, security success, Navbar/logout-route interception) — legacy logged out to `/`; the Next app redirects to the role login page instead.
2. **Dashboard loading spinner + error alert** — legacy dashboard had no fetch-state surface; the spinner colour now actually applies (the old `text-primary` class used to beat the inline colour).
3. **Security-page logout card** — additive "Session" card on `/settings/security` (no legacy counterpart; self-labeled OQ-9 in `security/page.tsx`).
4. **Navbar additive `bi-gear` Settings link** — one nav icon beyond the legacy set (`Navbar.tsx`).
5. **A11y skip-link + `prefers-reduced-motion` block** — the approved OQ-6 fixes (2026-12-06, recorded in Accessibility requirements above); visually invisible.

### Toast position — B7 resolution (supersedes the earlier "bottom-left" spec text)

Legacy `admin_inventory.html` toasts: the desktop base is bottom-**RIGHT** via the global `#toastContainer` rule (`legacy-fresh-picks/static/css/dark-theme.css:443-451` ≡ vendored `public/css/dark-theme.css:413-421`); the bottom-**left** 1rem rule is the ≤768 px mobile span only. The earlier S13/toast-table text conflated the mobile-span rule with the desktop base — corrected in S13 and the toast table above. The Next port reproduces both: the global base rule + a `.inv-root :global(#toastContainer)` compound override at 768 px (`src/app/admin/inventory/inventory.module.css`).

### D-11 `cart-unconfirmed-badge` — structural deviation, not restored (coordinator ruling 2026-12-25)

> **Superseded 2026-12-25 by `cart-review-step-revival`:** user ruling "Yes, we need I said exact match of legacy" restores the STATE 3 review/invoice-preview screen + `cart-unconfirmed-badge` verbatim (B1-B3 on `feat/cart-review-step`). The page heading also swaps to "Review Your Order" while the review step is active (legacy `#pageTitle` parity, cart.html:1083-1095); headings for the other states remain static (UI-1-era behaviour, outside this task's scope). The rationale below is retained as the historical record of the 2026-12-25 UI-1 ruling; the `CheckoutFlow.tsx:6` "stale comment" follow-up (:499) is resolved by the revival (the comment lists "Review Your Order" and is now accurate).

Resolves the D-11 unconfirmed-badge clause (audit criterion :70) via a recorded deviation rather than restoration.

**Legacy trigger context:** `<span class="badge cart-unconfirmed-badge">⚠ Not yet confirmed</span>` is static markup in the STATE 3 invoice-preview card header (`#invoicePreviewState`, `cart.html:716-723`, beside the "Invoice Preview" title); CSS at `cart.html:221-225` (`--bg-elevated` background, `--warning` text, `--border-color` border). No JS toggles it — it shows whenever the preview state is visible. State 3 is reached from State 2's "Review Order" button (`goToState(3)`, `cart.html:695-699`, disabled until a slot is selected; `renderInvoicePreview()` at :1087/:1328); "Confirm Payment" fires `/api/checkout` → State 5 receipt (:1483). The badge marks the pre-payment invoice-preview screen.

**Why not restored — the Next cart flow genuinely lacks that screen:**

- `CheckoutFlow.tsx` implements 4 states (`slot → payment → verifying → confirmed`); "Proceed to Checkout" goes straight to the Razorpay order — there is no invoice-preview/review screen.
- A review step existed in the original checkout feature (`f8bd3c5`) but was deliberately removed as unreachable dead code in `909e70b` ("Fix(ui): remove unreachable review step from CheckoutFlow") — an ancestor of the replica base `bf2a892` (pre-replica); nothing ever transitioned to it.
- `CartPageClient.tsx:42-61` keeps `"review"` in the step type and the `3 · Review` pill label purely for legacy step-bar DOM parity (`cart.html:495-503` + `updateStepIndicator`); :48 documents that `"review"` is never set by the flow.
- The checkout API has no draft/unconfirmed-order concept (`src/app/api/checkout`: Razorpay order creation is transient; grep for unconfirmed/draft/preview/invoice — zero matches).
- The legacy badge never appeared on the cart-details screen (State 2), so relocating it there would invent a position legacy never used.

Restoring the badge would require fabricating a host state (violating exact-DOM-position parity) or reverting a deliberate pre-replica removal (out of scope) — hence the do-not-fabricate ruling. S10 :258 "Step 3 — Review Your Order" describes the legacy target; the Next port intentionally omits that screen. Related follow-up (not fixed): the `CheckoutFlow.tsx:6` header comment still lists "2. Review Your Order" — stale since `909e70b`.

### Where per-batch deviations are recorded

- **B7 admin inventory (9):** `AdminInventoryClient.tsx` header comment — Next PATCH keys (`stock_g`/`price_per_1000g`/`validity_days`; legacy's `price`/`validity` keys would be silently ignored); promo "Trigger" field omitted (`min_trigger_amt` absent from the Next FreeItem schema); quick-nav admin-name span omitted (no name in SessionPayload); toast success-icon check normalized from the dead uppercase `'SUCCESS'` comparison; sidebar single active state (legacy double-active visual bug); `/product_images/` for both item types; state-driven stock bar; per-keystroke onChange + 800 ms debounce; forward links kept (OQ-2).
- **B6 cart/checkout:** `CHANGELOG.md` entries — "Your Cart" heading kept (E2E), min-order gate skipped (E2E), −/+ steppers kept, free rows show "{qty}g", toast triggers unwired, V1001.jpeg fallback kept, `cart-unconfirmed-badge` not restored — host state absent (structural deviation recorded above); checkout — vertical slot layout/times/"Select Delivery Slot" header not adopted (E2E), dead green `.slot-card--selected` variant dropped.
- **B4 dashboard:** logout redirect `/login/user`, exactly one role=button logout control (E2E strict-mode), additive spinner + error alert, badge inline colour dropped, "End your current admin session." kept verbatim (legacy copy bug — OQ-2).
- **B3 reset/security:** reset confirm via `/api/auth/reset/confirm` (the only route accepting the legacy body; dual-path drift = out-of-scope API finding), generalized Flask catch copy, security send/resend status copy, unreachable `otp_error` branch, static role badge, logout redirect `/login/user`.
- **OQ-2 forward links:** kept in every quick-nav/dashboard surface (user ruling, plan review 2026-12-25).

## Open questions

All eight questions below were resolved by the user on 2026-12-06; none remain open.

- **OQ-1 — `payment.failed` cart wording conflict.** API-CONTRACTS L305 parenthetical says "the cart is already deleted, so the user re-adds", while the PRD (OQ-1 resolution) and this spec say the cart **persists** (it is not consumed on a failed payment). This spec follows the PRD: cart intact + order Cancelled in My Orders. **Needs user confirmation**; if the contract wording stands, S10/S11/U3.6 must change to "cart emptied, user re-adds". **RESOLVED 2026-12-06 (user):** the cart is consumed only when checkout verify succeeds — a normal `payment.failed` (no order created yet) leaves the cart intact and the user retries; order-cancel + stock-restore applies only to the edge case where verify already succeeded. Clarification only — contract behaviour unchanged; the API-CONTRACTS clause was rewritten to state both subcases.
- **OQ-2 — Legacy copy bug preserved.** The user dashboard logout card reads "End your current admin session." (admin wording on the user page). Spec preserves it verbatim per the exact-copy principle. Fix it in the new app, or keep it 1:1? **RESOLVED 2026-12-06 (user):** fix it — the card reads "End your current session."; user-approved deviation from legacy 1:1, recorded in S6.
- **OQ-3 — No legacy 404/403/error design.** The new `not-found` and 403 pages (G1) have no legacy reference; this spec defines them as minimal token-consistent pages in the shared shell. Approve exact copy/layout. **RESOLVED 2026-12-06 (user):** approved as specified in this spec — no change.
- **OQ-4 — Soft-delete visibility.** The task brief says "show/flag `deleted_at`" on admin order rows, but PRD OQ-4 (user-approved 2026-12-05) and ARCHITECTURE say the marked row is **excluded from every admin list, stream, and analytics view** and is the audit trail only. This spec follows the locked docs (no UI display). Confirm which is intended. **RESOLVED 2026-12-06 (user):** confirmed — soft-deleted orders have no UI display; the spec already follows the PRD.
- **OQ-5 — OTP digit count.** Legacy inputs: register/security OTP `maxlength=4`, cancel OTP `maxlength=6`; new OTPs are 6+ digits (API-CONTRACTS). New inputs must accept 6+ digits; legacy label copy is kept. Confirm no label changes are needed. **RESOLVED 2026-12-06 (user):** confirmed — OTP inputs accept 6+ digits; no label changes.
- **OQ-6 — Accessibility gaps.** The gaps listed in Accessibility requirements (skip link, reduced motion, muted-text contrast, keyboard on `onclick` cards) exist in legacy. Confirm they stay out of scope (exact replica) or become new requirements. **RESOLVED 2026-12-06 (user):** the four gaps become approved fixes to implement in the new app — no visual change, look/copy/flows stay 1:1 (recorded in Accessibility requirements).
- **OQ-7 — `/presentation` content.** The page names legacy-only technology (C binaries, SHA-256, self-signed X.509, intranet `0.0.0.0`). Kept as-is per the brief. Confirm it stays unchanged in the new app. **RESOLVED 2026-12-06 (user):** keep the legacy page structure/layout; replace its content with the approved project summary paragraph verbatim (S2).
- **OQ-8 — Client-side PDF removed.** Legacy user receipts used html2pdf.js 0.10.1 (CDN); the new app serves server PDFs (ADR-0002) with an unchanged download button. Confirm the client PDF path is dropped entirely. **RESOLVED 2026-12-06 (user):** confirmed — client-side html2pdf.js is dropped entirely; server-side pdfkit only (ADR-0002).

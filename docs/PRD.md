# Product Requirements

Owner: architect. Status: draft

## Problem

Fresh Picks is a grocery e-commerce app currently running as a monolithic Flask application (gunicorn on Render, PostgreSQL, Redis, Razorpay, dual SMTP/Resend mailer). It works, but a full codebase audit (`.agents/tasks/legacy-inventory-part-a.md`, findings F1–F14; `.agents/tasks/legacy-inventory-part-b.md`, findings N1–N30) found defects that block production use:

- **Security:** brute-forceable OTPs (4-digit, unlimited verify attempts, plaintext in DB and logs — N3/N4/N5); receipt download with no ownership check (any logged-in user can pull any order's PDF — N1); no CSRF on 18 JSON routes; no server-side auth gate on any of the 12 protected pages (F1); no rate limiting on login or OTP endpoints (N3); a live SendGrid key hardcoded in 3 scripts plus a committed `.env` in git history (N6, F7); password change never invalidates old sessions (N8).
- **Data integrity:** no stock check at checkout (oversell — N9); cancellation never restores stock (N25); order creation depends entirely on the client callback, so an order is silently lost if the client dies after payment (F5); business IDs collide after deletions (F13).
- **Operational:** per-worker SSE breaks live admin updates across the 2 gunicorn workers (N2); per-process cache fallback gives divergent state (Part A §5); mail config snapshotted from `os.environ` at import time (N10); webhook env vars omitted from deploy config (N11); N+1 queries in admin lists (N14); full-table OTP delete on every lookup (N19); analytics revenue includes cancelled orders (N20); receipt-mail failures swallowed (N26); 403 responses cached and served to admins (N27); real PII in the seeder and test scripts (F12, N30).

**Product decision (user directive, 2026-12-04):** rather than patch the Flask codebase, migrate Fresh Picks to a production-grade Next.js (App Router) + TypeScript + PostgreSQL + Redis application delivered via Docker, with **full feature parity** and an **exact replica of the legacy look, copy, and flows** (dark theme bg `#1E1E1E`, accent `#007ACC`, Bootstrap 5.3.2 + bootstrap-icons), plus the mandatory production-grade fixes listed in this PRD.

## Users and use cases

| Persona | Description | Key use cases (FR refs) |
|---|---|---|
| Shopper (end customer) | Buys groceries; registers via email OTP; pays via Razorpay | Register + OTP verify (FR-002); login/logout (FR-001); browse shop (FR-011); cart (FR-012–FR-015); checkout + payment (FR-017–FR-019); order history (FR-020); cancel order (FR-021); PDF/email receipt (FR-023, FR-024); profile (FR-026); password change/reset (FR-003, FR-004) |
| Store operator (admin) | Runs the store: inventory, order fulfilment, delivery dispatch, users, analytics | Inventory + free-item stock (FR-029); order management + delivery-boy assignment (FR-030, FR-031); user management (FR-032); analytics (FR-033); live order updates (FR-028); cache management (FR-034); admin auth + password change (FR-001, FR-004, FR-027) |
| Delivery boy | No login; a data record only (active flag, last assignment) — parity with legacy | Receiving assignment via admin action (FR-031) |
| System integrations | External services the app talks to | Razorpay (order, verify, webhook — FR-017, FR-018, FR-025); mail provider SMTP/Resend (FR-035) |

## Goals and success measures

| # | Goal |
|---|---|
| G1 | **Full functional parity** with the legacy app: all 60 legacy routes, all user/admin flows, all 9 data entities — every one ported or recorded as an approved deviation. |
| G2 | **Exact UI replica**: same pages, layouts, copy, and flows as the legacy app; dark theme (bg `#1E1E1E`, accent `#007ACC`), Bootstrap 5.3.2 + bootstrap-icons 1.11.3, legacy static assets from `public/`. Zero visual or copy drift. |
| G3 | **Production-grade security and data integrity**: every mandatory fix implemented and verified (FR-005–FR-007, FR-013–FR-016, FR-019, FR-021–FR-025, FR-027, FR-028, FR-031, FR-033, FR-034, NFR-001–NFR-012). |
| G4 | **Docker-first operations**: clean clone + filled `.env` boots the full stack (`docker compose up` → app + PostgreSQL 16 + Redis 7, migrations, synthetic seed, health checks); production image multi-stage and non-root. |
| G5 | **Fully automated, offline verification**: the complete test matrix passes with zero live external services. |
| G6 | **Auditable parity**: the final parity table maps every legacy route/feature to its new equivalent or a recorded, approved deviation. |

**Definition of done (success criteria):**

- [ ] **Verification matrix — all green:** `lint` + `typecheck` + `build` + unit (vitest) + integration (vitest) + E2E (Playwright) pass. E2E covers end-to-end: signup (OTP) → browse → cart → payment (Razorpay stub) → order history, plus admin manages products, stock, and orders (incl. delivery-boy assignment).
- [ ] **Offline tests:** the suite runs with no live external services; Razorpay/mail stubs exist only in test configuration and are rejected at production startup.
- [ ] **Parity table deliverable:** every legacy route/feature (60 routes + feature groups) → new equivalent or recorded deviation with user approval.
- [ ] **Docker end-state:** from a clean clone + filled `.env`, `docker compose up` brings app + PostgreSQL + Redis to healthy: migrations run, DB seeded with synthetic data, automated health check green.
- [ ] **Production image:** multi-stage, non-root, pinned base images, health checks, no embedded secrets, `legacy-fresh-picks/` excluded.
- [ ] **Zero open critical/high findings** from reviewer + security-auditor.

## Non-goals

- **No new user-facing features** beyond parity + mandatory fixes: no i18n, multi-currency, loyalty/points, mobile app, new payment providers, CMS, or new admin features.
- **No changes to the legacy app:** `legacy-fresh-picks/` is a read-only behaviour reference; it is never edited, imported into code, or shipped (excluded from repo, Docker image, and tests).
- **No versions outside `docs/TECH-STACK.md`:** the stack is locked; no new or bumped versions may be introduced by this migration.
- **No legacy data migration:** the new database is seeded with synthetic data only (assumption A2); importing legacy production data or real PII is out of scope.
- **No port of legacy deployment files:** `render.yaml`, `gunicorn.conf.py`, and the Alembic history are replaced, not ported (Docker Compose + production image; Drizzle migrations re-expressed 1:1 per TECH-STACK.md). Recorded here, not "dropped features".
- **No change to Razorpay integration semantics** beyond the mandatory fixes (same provider, same checkout flow).
- **Working user-facing legacy features are never dropped for convenience** (see drop policy below).

### Approved legacy drops (user approval 2026-12-05)

**Drop policy:** a legacy feature may be dropped only if it is **dead** (no live code path), **unsafe** (keeping it is a security/PII liability), or **impossible** to port to the new stack. Each drop carries a rationale; **all four drops were approved by the user on 2026-12-05** (task file `flask-to-nextjs-migration.md`). Working user-facing features are not dropped.

| ID | Drop | Rationale | Findings | Status |
|---|---|---|---|---|
| D1 | **SendGrid mail provider** (config entries, `render.yaml` env var, 3 history-rewrite scripts) | **Dead + unsafe:** no mail code path uses SendGrid (mail = SMTP/Resend only); the three scripts hardcode the live SendGrid key they were meant to remove; TECH-STACK.md already records it as dropped. Removal closes a live-secret leakage vector. | F9, N6, N23 | **APPROVED 2026-12-05** |
| D2 | **Dead `_apply_freebies` function** (never called in legacy) | **Dead:** freebies are applied inline at checkout; the function has no callers. The live freebie behaviour is ported (FR-018); the dead code is not. **Amendment (user, 2026-12-05, verbatim):** "freebie trigger amount must be configurable, updatable later; current value ₹500" — implemented as FR-018's configurable threshold. | N24 | **APPROVED 2026-12-05 (amended)** |
| D3 | **Root-level `test_api.py` / `test_db.py` / `test_mail.py` scripts** | **Dead as features + unsafe:** ad-hoc print/connectivity/manual-send scripts, not a test suite or a feature; `test_mail.py` embeds a real recipient (PII) and builds a bogus from-address. Replaced by the new vitest + Playwright suite. | N30 | **APPROVED 2026-12-05** |
| D4 | **In-process `SimpleCache` fallback** (used when `REDIS_URL` is absent) | **Unsafe:** per-process cache diverges across workers (same defect class as N2). The new app always runs with Redis (compose + production), so the divergent fallback is a hazard, not a convenience. Redis becomes mandatory; the app **fails fast at startup** when `REDIS_URL` is missing (NFR-004). | N2 (class) | **APPROVED 2026-12-05** |

**Superseded, not dropped** (replaced by the new stack, listed for completeness): `render.yaml` / `gunicorn.conf.py` → Docker Compose + production image; root-level shadowing `models.py` / `config.py` / `generate_receipt.py` (F8) → not ported (non-authoritative); Alembic history → Drizzle migrations re-expressed 1:1 per TECH-STACK.md.

### Approved deviations from legacy parity

- **Deviation 1 (OQ-4, user-approved 2026-12-05) — admin order deletion is soft delete.** Legacy hard-deletes orders (route 50); the new app retains the row, marks it deleted, and excludes it from every admin list, stream, and analytics view (FR-030). The retained, marked row is the audit trail. The schema-level representation of the deletion marker is defined in `docs/DB.md`.

## Functional requirements

Priority: all **Must** (parity is a hard requirement; the fixes are mandatory). Source markers: `parity: route N` = legacy route # from the Part A route table; `fix: F*/N*` = legacy audit finding.

### Auth & account

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-001 | The system shall let users and admins log in with username + password (role `user`\|`admin`), establishing a server-side session, and log out by clearing it. (parity: routes 4, 19, 20) | Must | Correct credentials → session established and protected pages load; wrong password → 401 with no session cookie; after logout, the next authenticated API call → 401. |
| FR-002 | The system shall register users via email OTP: submit registration → create the account row (`U####` id in the register transaction — pre-verify insert stands, FU3 D9) and email a 6+ digit OTP (10-min TTL) → verify completes the flow; resend re-issues the OTP. (parity: routes 5, 21–23) | Must | Verify with correct OTP within TTL → flow completed (the `U####` account row already exists — FU3 D9); wrong or expired OTP → 4xx (the pre-verify account row persists — FU3 D9); duplicate email → 4xx naming the conflict; after resend, the old OTP is invalid. |
| FR-003 | Password reset shall be requested by email without revealing whether the email exists, be limited to 3 requests/hour/email, use a 15-minute single-use token, and set a new password on confirm. (parity: routes 10, 24, 25) | Must | Request for an unknown email → identical response to a known one; 4th request within an hour → 429; confirm with an expired or already-used token → 4xx; after a successful reset, login with the new password succeeds. |
| FR-004 | While logged in, a user or admin shall change their password by submitting old password + new password + a fresh email OTP (send and resend). (parity: routes 9, 29–31) | Must | Wrong old password or OTP → 4xx and password unchanged; success → the new password works; the flow works for both user and admin accounts. |
| FR-005 | On both password change and password reset, the system shall invalidate every existing session for that account. (fix: N8) | Must | Given an active session, when the account changes or resets its password, that session's next authenticated request → 401 and the session is cleared — on both paths (legacy did this only on reset). |
| FR-006 | OTPs shall be 6+ digits, stored only as salted hashes (never plaintext in the DB), never written to logs, compared in constant time, rate-limited, and expired via indexed expiry rather than full-table deletes. (fix: N3, N4, N5, N19) | Must | The stored OTP column contains a salted hash, not a recoverable code; scanning test-run logs finds no 6-digit OTP value; repeated wrong verifications past the limit in docs/SECURITY.md → 429 (limits: NFR-003, resolved OQ-2); the OTP lookup path issues no full-table `DELETE` (query-level assertion in integration tests). |
| FR-007 | Passwords shall be hashed with a safe adaptive KDF (argon2 or bcrypt — the algorithm decision belongs to `docs/SECURITY.md`); no reversible, unsalted, or fast-hash scheme shall be used. (fix: legacy pbkdf2/SHA-256 patterns) | Must | Every user/admin row matches the KDF format chosen in docs/SECURITY.md (inspection); no plaintext, SHA-1, or unsalted SHA-256 password value exists in code or DB (scan). |

### Pages & storefront

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-008 | The public marketing pages — landing (`/`) and presentation — shall render with the legacy copy, layout, and screenshot assets. (parity: routes 2, 3) | Must | Both pages render without authentication; copy and screenshot set match the legacy templates (E2E text and asset assertions). |
| FR-009 | Every page shall be an exact replica of its legacy counterpart: same layout, copy, flows, dark theme (bg `#1E1E1E`, accent `#007ACC`), Bootstrap 5.3.2 + bootstrap-icons 1.11.3, and the static assets from `public/`. (hard user requirement) | Must | Side-by-side comparison of all 17 legacy pages shows no layout/copy/colour drift at the reference viewport (screenshot diff); E2E asserts the theme bg/accent tokens on shop, cart, and dashboards. |
| FR-010 | Product images shall be served at `/product_images/<filename>` only for existing image files, with extension/content-type validation and no directory traversal. (parity: route 18; fix: F14) | Must | Valid file → 200 with an image content type; `.jpeg.txt`, `../` traversal, or a missing file → 400/404; no directory listing. |

### Shop & cart

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-011 | The shop page and product-list API shall show all products with image, price, and stock to any visitor (public). (parity: routes 11, 33) | Must | Unauthenticated product API → 200 with the full product list; the shop page renders the same set; a zero-stock product displays as sold out (parity copy). |
| FR-012 | A logged-in user shall add, update quantity, remove, and list cart items; the cart API returns items plus the server-computed total. (parity: routes 12, 36–39) | Must | Add → item appears at the server price; qty update → total recomputed server-side; remove → item gone; unauthenticated cart API → 401. |
| FR-013 | Prices, line totals, and order totals shall be computed server-side from database data; client-supplied prices and totals shall be ignored. (mandatory fix: server-authoritative pricing/stock) | Must | A request with a tampered price/total payload → the server charges the DB price; order total = sum of server-computed line items (integration test with mutated client values). |
| FR-014 | The system shall reject cart additions or qty increases that exceed available stock. (fix: N9, cart side) | Must | Add qty > stock → 4xx with a clear error and no cart mutation; concurrent adds against low stock never produce negative stock (concurrency test). |
| FR-015 | While a checkout session is pending (15-min TTL), cart mutations shall be rejected with 409; after the session expires, mutations resume. (parity: 409 cart lock) | Must | Add an item during a pending checkout → 409; after the 15-minute expiry (test-advanced clock) → the add succeeds. |
| FR-016 | Every API endpoint shall validate inputs (type, range, format, uniqueness) and return an explicit 4xx JSON error naming the offending field; malformed input shall never produce an unhandled 500. (fix: N17, N18) | Must | String-where-number, negative qty, absurd qty, malformed email, email update to an address already in use → 4xx naming the field (no 500); valid boundary values are accepted. |

### Checkout, orders & receipts

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-017 | Checkout shall create a Razorpay order for the server-computed total and start a pending checkout session with a 15-min TTL. (parity: route 40) | Must | Valid cart → Razorpay order for exactly the server-computed total plus a pending session; empty cart → 4xx; a second checkout start while one is pending → 409/4xx (single session). |
| FR-018 | Payment verification shall verify the Razorpay signature **and** the amount match before creating the order (`ORD####`), snapshotting item prices, decrementing stock, and auto-adding freebies when the order total meets the configurable freebie trigger amount: a single deployment-level threshold read from the `FREEBIE_TRIGGER_AMOUNT` env var via the `src/lib/config` module (single startup config object), default ₹500 (current production value), updatable later by changing the env var with no code change (D2 amendment). (parity: route 41) | Must | Valid signature + amount → order created with `price_at_order` snapshots, stock decremented, freebies added when the total ≥ the configured trigger; tampered signature → rejected, no order; amount mismatch → rejected; total just below the trigger → no freebies; with a different configured threshold (test config) the boundary shifts accordingly (default 500). |
| FR-019 | The stock check and decrement shall happen in one database transaction (row-level lock) so concurrent checkouts never oversell. (fix: N9) | Must | With stock = 1, two concurrent payment verifications → exactly one order is created and one out-of-stock rejection; stock is never negative in any concurrency scenario. |
| FR-020 | Order history shall list the user's own orders newest-first with items, totals, status, and slot. (parity: routes 13, 42) | Must | A user sees only their own orders in descending order; a user with no orders sees the legacy empty state; another user's order ID is never listed. |
| FR-021 | A user shall cancel their order via OTP (send → verify), which sets status `Cancelled` **and** restores stock for the order's items. (parity: routes 48–49; fix: N25) | Must | Wrong or expired OTP → not cancelled; successful cancel → status `Cancelled` and each item's stock increases by the ordered quantity; double cancel → 4xx and stock is restored only once. |
| FR-022 | User-scoped resources (cart, orders, receipts, profile) shall resolve only for the session's own user; foreign IDs shall be rejected. (fix: N1, generalized data isolation) | Must | A logged-in user requesting another user's order/cart/receipt ID → 403/404 with no data leaked; the same request by the owner → 200. |
| FR-023 | PDF receipt download shall render the order (DejaVu fonts) only for the order owner or an admin. (parity: route 54; fix: N1 IDOR) | Must | Owner or admin GET → 200 with valid PDF bytes containing the order details; a different logged-in user → 403 and no PDF. |
| FR-024 | The receipt-email endpoint shall send the receipt PDF by email to the order owner and **surface failures to the user** with a retry option; the endpoint must actually work (legacy NameError fixed). (parity: route 55; fix: N26, F4) | Must | Mailer failure → the response reports the failure (no silent success) and a retry is offered; success → user-visible confirmation; a valid trigger returns a well-formed success response (no 500). |
| FR-025 | The Razorpay webhook shall be signature-verified (HMAC-SHA256) and replay-safe (stale/duplicate events rejected), and on `payment.succeeded` it shall create the order if one does not exist yet (idempotent), so an order is never lost when the client never calls verify. On `payment.failed` it shall cancel any order still in `Order Placed` status (legacy parity, F6; resolved OQ-1) **without discarding the user's cart** — cart items persist (user-approved 2026-12-05). (fix: F5, F6, N11) | Must | Tampered or missing signature → 4xx, no state change; replayed event → still a single order; `succeeded` without client verify → order exists with stock decremented and freebies applied; `payment.failed` with an order still `Order Placed` → status `Cancelled`, stock restored (FR-021 semantics), and the user's cart unchanged (a later checkout can reuse it); `payment.failed` for an order no longer `Order Placed` → no state change. |

### Profile

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-026 | The profile page and API shall show the current user's data and allow field updates with format/uniqueness validation. (parity: routes 8, 27, 28; fix: N18) | Must | GET → own data only; update to a malformed email → 4xx; update to an email owned by another user → 4xx; a valid update is persisted and visible. |

### Admin

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-027 | Every protected page and API shall be gated server-side: user pages require a user session; admin pages/APIs require the admin role. (parity: pages 6–17 + admin APIs; fix: F1) | Must | Unauthenticated direct GET to any protected page → login redirect/401; a user-role session on an admin page/API → 403; an admin session → 200. |
| FR-028 | The admin dashboard shall receive live new-order updates via a server-sent stream that works across all app processes/instances using a shared Redis pub/sub channel, with keepalive. (parity: route 45; fix: N2) | Must | With two app processes running, an order created while an admin is connected → the update reaches the admin; keepalive traffic keeps the stream alive; on disconnect, the connection count returns to baseline (no leak). |
| FR-029 | Admin inventory shall list all products + free items and allow updating product stock/price/validity and free-item stock. (parity: routes 14, 32, 34, 35) | Must | The list shows all products and freebies with current values; an update persists and is reflected in shop and cart totals (server-recomputed); an update to invalid values (e.g. negative stock) → 4xx. |
| FR-030 | Admin order management shall provide all orders (newest first), slot-sorted enriched orders, status updates, slot promotion, order deletion, and active orders — with enrichment computed in batched/indexed queries, never one query per order. Order deletion is **soft delete** (user-approved deviation from legacy hard delete, OQ-4, 2026-12-05): the row is retained and marked deleted, and marked-deleted orders are excluded from every admin list, page-data, active-orders, stream, and analytics view; the marked row is the audit trail. (parity: routes 16, 43–47, 50, 51; fix: N14) | Must | Each operation persists as in legacy except order deletion, which is soft delete; on a 500-order dataset the list/page-data endpoints run a constant (≤ 5) number of queries (query-count assertion); deletion of a paid order → the row still exists in the DB with a deletion marker, no admin list/analytics/stream returns it, and its `ORD####` ID is never reused (FR-036). |
| FR-031 | Delivery-boy assignment shall pick an active boy (oldest `last_assigned`) and update the assignment atomically in the same transaction as the order commit. (parity: route 53; fix: N16) | Must | Concurrent assignments → no order is double-assigned and no `last_assigned` update commits without its order commit; inactive boys are never assigned. |
| FR-032 | Admin user management shall list, search, and show detail for users. (parity: routes 15, 56–58) | Must | List returns users; search matches the legacy fields; detail shows the full profile; results never expose session secrets or password material. |
| FR-033 | Admin analytics shall report revenue and order metrics with revenue **excluding cancelled orders**. (parity: routes 17, 59; fix: N20) | Must | With a mix of paid and cancelled orders, reported revenue = sum of non-cancelled order totals (boundary: an all-cancelled dataset → 0). |
| FR-034 | Cached admin responses shall include the authorization context in the cache key so 401/403 responses are never served from cache; the admin cache-clear endpoint shall invalidate keys. (parity: route 52; fix: N27) | Must | Non-admin GET → 403; a subsequent admin GET → real 200 data (not the cached 403); after cache clear, no stale value is served. |

### Email & platform

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-035 | Transactional email shall be sent by the provider selected at runtime via the `MAILER_PROVIDER` env var (SMTP locally, Resend in cloud), using the 4 legacy email templates (OTP register, OTP password change, OTP cancel order, password reset) with legacy copy. SendGrid is not supported (drop D1). | Must | Each of the 4 emails is delivered (test stub) with the correct recipient and legacy copy; switching providers needs only the env var (no code change); an unsupported provider value → startup failure naming the variable. |
| FR-036 | Business IDs (`U####`, `A####`, `V####`, `VF####`, `D####`, `ORD####`) shall stay unique after row deletions (no count-based collisions). (fix: F13) | Must | Create a row, delete it, create again → the new ID does not collide with any existing row (uniqueness constraint + create/delete/create test with no error and no reuse). |
| FR-037 | A health endpoint shall report application status and version as JSON and reflect DB and Redis availability, and be used by the Docker health check. (parity: route 1) | Must | All healthy → 200 with `status` + `version`; DB or Redis down → degraded/unhealthy status per docs/DEPLOYMENT.md; the compose health check is green on a healthy stack. |

### Legacy route coverage (60/60)

Every legacy route (Part A route table) maps to the requirement(s) above, or to a recorded drop:

| # | Legacy route | New requirement(s) |
|---|---|---|
| 1 | `GET /health` | FR-037 |
| 2 | `GET /` | FR-008, FR-009 |
| 3 | `GET /presentation` | FR-008, FR-009 |
| 4 | `GET /login/<role>` | FR-001, FR-009 |
| 5 | `GET /register` | FR-002, FR-009 |
| 6 | `GET /dashboard` | FR-009, FR-027 |
| 7 | `GET /admin/dashboard` | FR-009, FR-027, FR-028 |
| 8 | `GET /profile` | FR-009, FR-026, FR-027 |
| 9 | `GET /settings/security` | FR-004, FR-009, FR-027 |
| 10 | `GET /reset-password` | FR-003, FR-009 |
| 11 | `GET /shop` | FR-011, FR-009, FR-027 |
| 12 | `GET /cart` | FR-012, FR-009, FR-027 |
| 13 | `GET /orders` | FR-020, FR-009, FR-027 |
| 14 | `GET /admin/inventory` | FR-029, FR-009, FR-027 |
| 15 | `GET /admin/users` | FR-032, FR-009, FR-027 |
| 16 | `GET /admin/orders` | FR-030, FR-009, FR-027 |
| 17 | `GET /admin/analytics` | FR-033, FR-009, FR-027 |
| 18 | `GET /product_images/<filename>` | FR-010 |
| 19 | `POST /api/auth/login` | FR-001, FR-006 |
| 20 | `POST /api/auth/logout` | FR-001 |
| 21 | `POST /api/auth/register` | FR-002, FR-006 |
| 22 | `POST /api/auth/register/verify` | FR-002, FR-006 |
| 23 | `POST /api/auth/register/resend-otp` | FR-002, FR-006 |
| 24 | `POST /api/auth/password-reset/request` | FR-003, FR-006 |
| 25 | `POST /api/auth/password-reset/confirm` | FR-003, FR-005 |
| 26 | `GET /api/admin/me` | FR-027 |
| 27 | `GET /api/users/me` | FR-026 |
| 28 | `PATCH /api/users/me` | FR-026, FR-016 |
| 29 | `POST /api/users/me/password/send-otp` | FR-004, FR-006 |
| 30 | `POST /api/users/me/password/resend-otp` | FR-004, FR-006 |
| 31 | `PATCH /api/users/me/password` | FR-004, FR-005 |
| 32 | `GET /api/admin/inventory` | FR-029 |
| 33 | `GET /api/products` | FR-011 |
| 34 | `PATCH /api/products/<veg_id>` | FR-029 |
| 35 | `PATCH /api/promo-items/<vf_id>` | FR-029 |
| 36 | `POST /api/cart/items` | FR-012, FR-013, FR-014, FR-015, FR-016 |
| 37 | `GET /api/cart` | FR-012, FR-013 |
| 38 | `PATCH /api/cart/items/<item_id>` | FR-012, FR-014, FR-015, FR-016 |
| 39 | `DELETE /api/cart/items/<item_id>` | FR-012 |
| 40 | `POST /api/checkout/razorpay-order` | FR-017 |
| 41 | `POST /api/checkout/verify` | FR-018, FR-019 |
| 42 | `GET /api/orders` | FR-020 |
| 43 | `GET /api/admin/orders/page-data` | FR-030 |
| 44 | `GET /api/admin/orders` | FR-030 |
| 45 | `GET /api/admin/orders/stream` | FR-028 |
| 46 | `PATCH /api/admin/orders/<order_id>/status` | FR-030 |
| 47 | `POST /api/admin/orders/promote-slot` | FR-030 |
| 48 | `POST /api/orders/<order_id>/cancel/send-otp` | FR-021, FR-006 |
| 49 | `POST /api/orders/<order_id>/cancel/verify` | FR-021 |
| 50 | `DELETE /api/admin/orders/<order_id>` | FR-030 (soft delete — approved deviation, OQ-4) |
| 51 | `GET /api/admin/orders/active` | FR-030 |
| 52 | `POST /api/admin/cache/clear` | FR-034 |
| 53 | `PATCH /api/admin/orders/<order_id>/agent` | FR-031 |
| 54 | `GET /api/orders/<order_id>/receipt` | FR-022, FR-023 |
| 55 | `POST /api/orders/<order_id>/receipt/email` | FR-022, FR-024 |
| 56 | `GET /api/admin/users` | FR-032 |
| 57 | `GET /api/admin/users/search` | FR-032 |
| 58 | `GET /api/admin/users/<user_id>` | FR-032 |
| 59 | `GET /api/admin/analytics` | FR-033 |
| 60 | `POST /api/webhook/razorpay` | FR-025 |

Dropped (no route to port): D1 SendGrid, D2 dead `_apply_freebies`, D3 root test scripts, D4 in-process cache fallback — see "Approved legacy drops" (all approved 2026-12-05). All 60 legacy routes are covered above.

## Non-functional requirements

| ID | Quality | Target | How verified |
|---|---|---|---|
| NFR-001 | Security: secure headers | Every HTTP response carries the secure-header set defined in docs/SECURITY.md (CSP, `X-Content-Type-Options: nosniff`, frame protection, `Referrer-Policy`, HSTS in production) | Automated header assertions on a representative set of page + API responses (test) |
| NFR-002 | Security: CSRF protection | Every state-changing (non-GET) request is CSRF-protected; a cross-origin request without a valid token is rejected with 403. The webhook is exempt because it is HMAC-verified (FR-025) | Integration/E2E test: cross-origin POST without token → 403; with token → processed |
| NFR-003 | Security: rate limiting | Login, OTP send, and OTP verify are rate-limited per account/IP at the user-approved limits (OQ-2 resolved 2026-12-05): **login** 5 attempts per 15 min per account+IP; **OTP verify** 5 attempts per flow; **OTP send** 3 per hour per email (password reset is already 3/hour per FR-003). The implementing limits live in docs/SECURITY.md; exceeding a limit returns 429 with retry information | Integration tests hammering each endpoint past its limit → 429; traffic within limits is unaffected |
| NFR-004 | Configuration: single source of truth | No import-time env snapshot; config is read once at startup and reused; startup fails naming every missing required variable; the mail provider switch works via env var alone (fix: N10) | Startup test with one required variable removed → boot fails naming it; mail-provider switch test (FR-035); review: no module-level env reads outside the config module |
| NFR-005 | Observability: structured logs | All log entries parse as structured (JSON) records; no secret, PII, or OTP value ever appears in logs (fix: N4) | Log-scan test over a full test run (zero OTP/PII pattern matches); every captured log line parses as JSON |
| NFR-006 | Observability: health + graceful shutdown | The health endpoint reflects app + DB + Redis (FR-037) and drives the Docker health check; SIGTERM drains in-flight requests and exits within the configured timeout without dropping them (no 5xx for in-flight work) | Compose health check green on a healthy stack; shutdown test: in-flight requests complete after SIGTERM, exit code 0 |
| NFR-007 | Performance: indexed/batched queries | Admin list/page-data endpoints use batched/indexed queries — query count stays constant as row count grows (fix: N14); OTP expiry uses indexed queries, never full-table deletes (fix: N19) | Query-count assertions: 500-order admin list → ≤ 5 queries, identical at 1× and 10× row counts |
| NFR-008 | Performance: latency | **Locked (OQ-3, user-approved 2026-12-05):** API p95 < 300 ms and interactive page loads < 1 s at p95, single user, compose reference environment with 1,000 seeded rows. No legacy baseline exists; the approved target stands as the specification | Load test at the locked target, result recorded as evidence |
| NFR-009 | Operations: Docker end-state | From a clean clone + filled `.env`, `docker compose up` with zero manual steps brings app + PostgreSQL 16 + Redis 7 to healthy: migrations run, DB seeded (synthetic), health check green | Clean-environment compose run (E2E prerequisite); health endpoint green; DB contains seed rows |
| NFR-010 | Operations: production image | Multi-stage build, non-root runtime user, pinned base images, image health check, no embedded secrets, `legacy-fresh-picks/` absent from the image | Image build + inspection: runtime process is non-root; secret scan over image layers clean; no legacy paths in the image file list |
| NFR-011 | Test independence | The full suite (unit + integration + E2E) passes with no live external services; Razorpay/mail stubs exist only in test configuration and are rejected at production startup | Offline/network-isolated CI run green; production boot with stub env vars set → startup failure |
| NFR-012 | Secrets & PII hygiene | No secrets or real PII in code, repo, logs, or images; `.env.example` lists variable names only; the seeder produces synthetic data (fix: N4/N5/N6/N30, F12) | Secret/PII scans over repo + image: zero findings; seed data contains no real-PII patterns (review + pattern scan) |

## Constraints and assumptions

### Constraints (sources: task brief, user directive 2026-12-04, docs/TECH-STACK.md)

- **C1 — Locked stack:** all versions are locked in `docs/TECH-STACK.md`; no other version or dependency may be introduced.
- **C2 — Exact replica:** legacy look, copy, and flows are a hard requirement (UI, colour, feel — dark theme bg `#1E1E1E`, accent `#007ACC`, Bootstrap 5.3.2 + bootstrap-icons 1.11.3); static assets are already imported to `public/` (`public/ASSETS.md`).
- **C3 — Legacy read-only:** `legacy-fresh-picks/` is never edited, imported into code, or shipped (excluded from repo, Docker image, and tests).
- **C4 — Key transfer:** only Razorpay, email-API (Resend), and SMTP keys may be copied from the legacy `.env` (user-approved); any other key needs fresh user permission.
- **C5 — Offline tests:** tests require no live external services; test stubs must not be enableable in production.
- **C6 — Docker end-state:** clean clone + filled `.env` → `docker compose up` boots app + DB, runs migrations, seeds, automated health check; production image is multi-stage, non-root, pinned bases, health checks, no secrets, legacy excluded.
- **C7 — Synthetic seed:** the seeder generates synthetic data; no real PII in code, seeds, logs, or tests.
- **C8 — Mailer:** provider selected by env var (`MAILER_PROVIDER`): SMTP locally, Resend in the cloud; SendGrid is dropped (D1).

### Assumptions (labelled; confirm at the plan gate)

- **A1 — Delivery boys are data, not accounts:** boys have no login (parity — the legacy app has no boy UI or auth).
- **A2 — No legacy data migration:** the new DB is seeded synthetic-only; importing legacy production data is out of scope. Derived from C7; the brief contains no data-migration requirement.
- **A3 — Single currency, INR, Razorpay India:** parity with legacy; no multi-currency.
- **A4 — Freebie trigger (reconciled 2026-12-05):** a single order-level threshold — freebies are auto-added when the order total ≥ the trigger amount (FR-018). The threshold is a deployment-level env var (`FREEBIE_TRIGGER_AMOUNT` via `src/lib/config`, default 500), not hardcoded. Legacy's per-free-item `min_trigger_amt` is collapsed to this one value: the legacy seed's only two free items both carry `min_trigger_amt` 500.0 (`legacy-fresh-picks/seed.py` lines 200–201), so seed parity is preserved; how (or whether) the new `free_items` schema keeps the per-item column is a `docs/DB.md` decision.
- **A5 — Unchanged legacy behaviour is preserved:** where the brief mandates no change and the behaviour is not a flagged finding, legacy behaviour is the specification (e.g. `payment.failed` cancels still-`Order Placed` orders — OQ-1, resolved 2026-12-05 with the approved cart-persistence addition, FR-025).
- **A6 — Multi-process correctness is required:** the app must be correct across multiple processes/instances (implied by the N2 fix), even if the first deployment runs one instance.

## Open questions

All six open questions were **resolved by the user on 2026-12-05** (task file `flask-to-nextjs-migration.md`); none remain open. The resolutions below are normative and are already reflected in the FR/NFR text above.

- **OQ-1 — `payment.failed` webhook: RESOLVED.** Preserve legacy parity: `payment.failed` cancels orders still in `Order Placed` (F6). **Approved addition:** the user's cart **persists** after such a cancellation (FR-025).
- **OQ-2 — Rate-limit thresholds: RESOLVED.** Accepted as proposed: login **5 attempts per 15 min per account+IP**; OTP verify **5 attempts per flow**; OTP send **3 per hour per email** (NFR-003; the implementing limits land in docs/SECURITY.md).
- **OQ-3 — Performance target: RESOLVED.** NFR-008 locked at **API p95 < 300 ms** and **interactive page loads < 1 s at p95** (single user, compose reference environment, 1,000 seeded rows).
- **OQ-4 — Admin order deletion: RESOLVED.** **Soft delete** — user-approved deviation from legacy hard-delete parity (FR-030; see "Approved deviations from legacy parity").
- **OQ-5 — Legacy key rotation: RESOLVED.** **No key rotation after cutover.** Rotation remains an option when the legacy app is decommissioned; noted, no action now.
- **OQ-6 — Stack versions: RESOLVED** (choice delegated by the user to the coordinator): **Node 24 (active LTS) + TypeScript 6.x latest stable**, now pinned in docs/TECH-STACK.md (Node 24.23.0 / `node:24.23.0-alpine`; TypeScript 6.0.3). Rationale: the deployment is Dockerized, so the pinned base image matters, not host-platform support; Render and Railway both fully support Docker; the choice is cheap to change before any code exists.

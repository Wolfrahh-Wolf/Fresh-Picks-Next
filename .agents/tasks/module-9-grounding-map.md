# M9 Re-Grounding Map (authoritative tree, 2026-12-24)

Companion to `.agents/tasks/module-9-orders-cancel-receipts.md`. Produced by `explore` (read-only), grounded on `D:\CodeBase\Fresh-Picks-Next-New` @ `46c833f`. Coordinator persisted this file so the architect brief references disk state, not chat. Supersedes nothing in `docs/` — `docs/` remains the contract source of truth.

## Phase 1 — Tree verification (user checklist)

| Check | Verdict | Evidence |
|---|---|---|
| `.git` present | PASS | refs/reflogs/index read |
| `git rev-parse main` = `46c833f…` | PASS | main == origin/main == `46c833fd3d70dbf347a4aa80ad9f67640f88db2d`; reflog "update by push"; chain 25f2082 → 881ccb1 → 5e72abc → 8322a5e → 57349e3 → 323df7c → 46c833f |
| HEAD on main | PASS | `.git/HEAD` → `ref: refs/heads/main` |
| Dirty-file list | LIMITATION | explore had no shell; partial: `tsconfig.json` + `tsconfig.tsbuildinfo` tracked in index; `docker-compose.dev.yml` untracked; `.agents/*` indeterminate → **implementer must run `git status --porcelain` baseline before branching `feat/orders`** |
| `src/proxy.ts` + `src/instrumentation.ts` real | PASS | proxy maps route protection + CSRF; instrumentation real boot logic |
| `src/middleware.ts` absent | PASS | migration to proxy.ts happened 2026-12-20 (TASKS FIX2) |
| Ref health | PASS (noted) | `stash`/`ORIG_HEAD`/`REBASE_HEAD` = historical artifacts; no in-progress rebase |
| `src/lib/otp.ts` 7 exports | PASS | `generateOtp` L42, `generateSalt` L52, `hashOtp` L59, `verifyOtpCode` L70, `getOtpExpiry` L99, `isOtpExpired` L108, `hasAttemptsExceeded` L115, barrel L119 |
| 9 routes import `@/lib/otp` | PASS | register, register/resend-otp, login/user, login/admin, verify-otp, change-password, users/me/password, users/me/password/send-otp, users/me/password/resend-otp |

## A — Session / auth / cookie infra

- `src/lib/session.ts`: `SessionPayload = {subject_id, role, session_version, exp}`; `parseSession(raw) → ParsedSession`; `getSessionFromRequest(req) → ParsedSession | null`; cookie `fp_session`, 4h TTL, `Secure=true`.
- `src/lib/session-version.ts`: `isSessionVersionCurrent` / `isSessionPayloadCurrent` / `delSessionVersionKey`; Redis key `sess:ver:<table>:<subject_id>`; TTL 60s; cache fail-open to DB (FU3 / ADR-0004).
- `src/lib/session-edge.ts`: UI-only decode, **no signature check** (middleware-safe).
- **CRITICAL PATTERN:** `parseSession` does NOT check DB session_version. Every route must additionally call `isSessionPayloadCurrent(payload)`; stale → 401 `"Session expired. Please log in again."` — see `src/app/api/checkout/verify/route.ts` L13.
- `src/proxy.ts`: protects `"/orders"` and `"/api/orders"` (L119/L123); CSRF Origin check exempts only `/api/webhook/razorpay`; API 401 `{status:"ERROR",message:"Not logged in"}`, 403 `{status:"ERROR",message:"Admin only"}` (F5).
- `src/lib/flow-cookie.ts` L1-19: `fp_flow` cookie = signed `${base64url(payload)}.${hmacHex}`, payload `${clientToken}:${expiryISO}`, HMAC-SHA256 `SESSION_HMAC_SECRET`, domain-separated label `fp_flow|`, Edge-compatible. **NOT FOUND: any `cancel` handling** — cancel send-otp must issue a flow cookie; verify must accept it. Legacy flow key: `cancel_order:{role}:{order_id}` (`legacy-fresh-picks/app/main_routes.py` L403-404).

## B — Database schema (authoritative)

- `orders` — `src/db/schema.ts` L114-146; `src/db/migrations/0001_baseline.sql` L73/L86. 10 cols; status default `"Order Placed"`; `deleted_at`/`deleted_by`; UNIQUE `uq_orders_razorpay_payment_id`.
- `order_items` — `src/db/schema.ts` L149-168. 7 cols; FK to orders **NO ACTION (no CASCADE)**; `qty_g CHECK > 0`; `is_free`.
- `otp_verifications` — literal name **`otp_verifications`** (`src/db/schema.ts` L194-214). 12 cols incl. `client_token`, `flow_key`, `full_key UNIQUE`, `recipient`, `purpose`, `reference`. Guard `expectedColumnCounts` L228-238.
- `0001_warm_xavin` = email unique index only (no order changes).
- **NO `ON DELETE CASCADE` anywhere** in delivered DDL. Soft-delete pattern for orders; user self-cancel = **status transition, not soft delete** (`docs/DB.md` L13, L127).
- Status vocabulary locked: `Order Placed` / `Out for Delivery` / `Delivered` / `Cancelled` (`docs/DB.md` L123; `src/db/seed.ts` L136).
- **CONTRADICTION C1:** `docs/DB.md` L134 asserts `order_items` FK is `ON DELETE CASCADE` ("legacy drift; now explicit") vs delivered NO ACTION FK. Spec-vs-code disagreement → report to user; do NOT silently align.

## C — OTP + rate limiting (reusable — T014)

- `src/lib/rate-limit.ts`: `otpSendRateLimit(email, purpose)` — 3/hr, key `otp-send:<purpose>:<email>`, **fail-closed** `{allowed:false, retryAfter:300, temporary:true}`. F1: route-local limiters; XFF key normalization.
- `src/app/api/auth/verify-otp/route.ts`: header advertises `"cancel-order"` purpose (L11) but code branches ONLY `purpose==="register"` (L156) and `login:{role}:{id}` (L187). Already SELECTs `purpose`/`recipient`/`reference` — cancel branch would slot in. **BUT** API-CONTRACTS L407+ puts cancel verify at order-scoped `POST /api/orders/[id]/cancel/verify` requiring a cancel-flow cookie → **CONTRADICTION C3** (see below).
- Cancel-email scaffolding **already exists** (only M9-adjacent code in tree): template `otp_cancel_order.html`; `sendOtpCancelOrderEmail(email, otp, reference, fullName?)` — `src/lib/auth/otp-email.ts` L221-242 (path corrected 2026-12-24 — `auth/` subdir; architect rewrite cited it correctly); `otpCancelOrderTemplate` — `src/lib/email-templates.ts` L25. ADR-0005 mailer scope already includes `otp_cancel_order` template.

## D — Checkout transaction (pattern to mirror for cancel's compensating transaction)

`src/app/api/checkout/verify/route.ts`:
- `pool.begin(async (tx) => …)` + `MAX_ATTEMPTS` retry loop L263-266.
- Freebie injection L267-288 (`FREEBIE_TRIGGER_AMOUNT` default 500; tiers = ⌊paidTotal/amount⌋; qty capped by `stock_g`).
- Products stock deduction L334-351: conditional `UPDATE products SET stock_g = stock_g - qty WHERE … AND stock_g >= qty`; **postgres.js 4.x affected-count is `result.count ?? 0`, NOT `.length`** (F1 fix); 0 rows → throw `INSUFFICIENT_STOCK:<id>`.
- `INSERT INTO orders` L354-355; `order_items` inserts L364/L373; cart DELETE L380.
- `src/lib/ids.ts`: `nextOrderId(tx)` L84-98 (max numeric suffix of `^ORD[0-9]+$` + 1; `ORDER_ID_START = 1001` L62; zero-pad 4 → `ORD1001…`); `isUniqueViolation` L107-109 (23505); `isOrderPkViolation` L147-153 (`orders_pkey`; postgres.js exposes `constraint_name`).

**N25 implication:** cancel stock-restore is a NEW compensating transaction — restore exactly from `order_items.qty_g`; exactly-once (double cancel → idempotent, no double restore; migration task L83/L144).

## E — Dependencies & tooling

- `package.json`: **pdfkit 0.21.0 + @types/pdfkit 0.13.9 present**; next 16.5.1; react 19.3.0; vitest 5.2.0-beta.2; @playwright/test 1.65.2; typescript 6.0.3; node ≥24. Scripts: `test`, `test:e2e`, `db:migrate`, typecheck/lint/build.
- Fonts present: `public/fonts/DejaVuSans.ttf`, `public/fonts/DejaVuSans-Bold.ttf`.
- `src/lib/mailer.ts`: provider smtp/resend/stub; stub works in dev (stub-gate task, `642093d`).
- `src/lib/cache.ts`: `invalidateAll()` takes **NO pattern** (cat:* only) — stale plan's `invalidateAll("*")` is WRONG (**C5**).
- `src/lib/redis.ts`: ioredis lazyConnect singleton + `ensureConnected`; `docs/TECH-STACK.md` L34: ioredis 6.x defaults RESP3 — ADR-0003 subscriber needs `protocol: 2`.
- `vitest.config.ts`: globals true, environment node, include `tests/unit/**/*.test.ts`, alias `@` → `./src`.
- `playwright.config.ts`: testDir `./tests/e2e`; globalSetup/Teardown (shared user seed/teardown); fullyParallel, 2 workers, 30s timeout, 1 retry, webServer auto-start, auth setup project.
- `docs/TECH-STACK.md` L47: **`stack-redis` reference missing/outdated (unchecked)** — record + escalate per AGENTS.md.

## F — M3-approved plan boundaries (`.agents/tasks/flask-to-nextjs-migration.md`)

- **M9 block L82-86:** orders page (DESIGN S8) + `GET /api/orders` (newest first); cancel OTP send+verify → `Cancelled` + stock restored exactly once from `order_items.qty_g` (N25); receipts `GET …/receipt` (pdfkit + DejaVu, ADR-0002; owner OR admin — N1 IDOR fix, F3 normalized gate); `POST …/receipt/email` (F4 fix). Files: `src/app/orders/page.tsx`, `src/app/api/orders/**`, `src/lib/orders/{cancel-service,receipt}.ts`. AC: foreign id → 404 no enumeration; idempotent cancel; owner 200 PDF / foreign 404 / admin 200; stub-captured email attachment; unit + integration green. Milestone: **full shop usable** (register → browse → cart → pay (stub) → history → cancel → receipt).
- Module list L203: **M9 orders+cancel+receipts → M10 admin orders → M11 admin users → M12 admin analytics+cache → M13 SSE** → M14 Docker → M15 E2E → M16 parity. Linear.
- Defects: N1 L135 (receipt IDOR), N25 L144 (cancel never restores stock — M9 fixes), F3 L154, F4 L155. Route parity L176/L188/L193/L198 (routes 48-49 = cancel send-otp/verify → M9).
- **CONTRADICTION C2:** migration task L84 file layout `src/lib/orders/{cancel-service,receipt}.ts` vs ADR-0002 locked decision `src/server/receipt`. Both "current docs" — architect must reconcile explicitly.
- **SCOPE QUESTION (human gate):** stale task-file goal bundles admin orders APIs + SSE + cache clear into M9; M3 plan assigns those to M10 / M13 / M12. User kickoff title matches M3's "Orders + Cancel + Receipts".

## G — Legacy route map (`legacy-fresh-picks/app/main_routes.py`, gitignored subtree — read via directory listing; glob alone misses it)

| Element | Line | Notes |
|---|---|---|
| `_cancel_order_flow_key` | L403-404 | `cancel_order:{role}:{order_id}` — mirror shape |
| `_load_receipt_data` | L496-526+ | 404 `Order not found`; 500 `User not found`; boy defaults "Unknown"/"N/A"; items joined `item_id:name:qty_g:price:.2f` |
| `_build_receipt_pdf` | L547 | temp-file PDF, cleanup on close |
| `/orders` page | L676 | |
| `/admin/orders` page | L691 | (M10) |
| `GET /api/orders` | L1627-1638 | user_id filter, `timestamp DESC`, joinedload items. **Legacy quirk: 200 with ERROR body when logged out (L1629-1630)** — new contract = 401 JSON (API-CONTRACTS L316); follow contract, note divergence |
| `GET /api/admin/orders/page-data` | L1644-1668 | slot-priority sort Morning→Afternoon→Evening (M10) |
| SSE stream | L1668 | replaced by ADR-0003 Redis pub/sub (M13) |
| Status PATCH | L1691 | (M10) |
| Promote-slot | L1713 | (M10) |
| Cancel send-otp | L1735-1760+ | role user/admin; `_load_receipt_data`; status must be `Order Placed` else 400 `Only Order Placed orders can be cancelled`; user ownership 403 `Order does not belong to this user`; admin recipient = admin's own current email (`_load_current_account_email`), user recipient = order's stored email (validated) |
| Cancel verify | L1781 | |
| Admin DELETE (soft) | L1818 | deleted_at/deleted_by, **no stock restore** (M10) |
| Active orders | L1838 | (M10) |
| Agent PATCH | L1864 | (M10) |
| Receipt GET | L1890-1907 | `send_file`, filename `{order_id}_{user_id}.pdf`, `application/pdf`, as_attachment, cleanup |
| Receipt email | L1910+ | **legacy restricts to role `user` (L1915)**; F4 NameError impossible in new code; ADR-0002 surfaces mailer failures (N26) |

- `legacy-fresh-picks/generate_receipt.py` — EXISTS at legacy root (568 lines; FPDF; fonts `static/fonts`, icons `static/icons`, `--make-icons` mode). Layout reference only.

## H — Test / E2E inventory

- `tests/unit/` 19+ files (webhook-razorpay, verify-route, users-me ×3, session, session-version, redis-connection, razorpay, razorpay-order-route, rate-limit, proxy, promo-items-vf-id-route, products-veg-id-patch-route, mailer, lib/ids, instrumentation, health-route, + others). **No orders/cancel/receipt/SSE tests exist.**
- `tests/e2e/` — 24/24 green with `RAZORPAY_STUB` flag OFF (stub-gate evidence `.agents/tasks/razorpay-stub-gate-runtime-flag.md`, delivered `642093d`: dual condition `RAZORPAY_STUB === "true" && NODE_ENV !== "production"` at razorpay.ts :79/:119/:143/:165). This is the final-gate recipe M9 reuses.
- Dev runtime: Docker `fp-dev-postgres` :5433 + `fp-dev-redis` :6380 (shell-exported `DATABASE_URL`/`REDIS_URL`); `docker-compose.dev.yml` untracked (foreign dirt — never commit).
- **Zero real Razorpay calls** in M9 verification.

## I — Docs state (contract source of truth)

- `docs/API-CONTRACTS.md`: receipt summary L21; order-status side effects L295 (receipt email best-effort never fails request; cache invalidation; **event published to Redis `orders:events` (ADR-0003)**); `GET /api/orders` L314-320 (owner-only, newest first, soft-deleted excluded, `created_at` ISO-8601 UTC, 401 `Not logged in`, parity main_routes.py:1627); admin orders section L322-333 (M10); cancel send-otp L399-405 (errors 400/403/404/429; success `Cancellation OTP sent successfully` + `user_email`; 6+ digit salted hash, 10-min TTL, 5 attempts); cancel verify L407-411+ (**requires valid cancel-flow cookie for this order**, `{otp: string}`); receipts L415-426 (GET L417-421 PDF attachment filename `{order_id}_{user_id}.pdf`; POST email L425-426); parity table route 42 L525, route 48 L531.
- `docs/PRD.md`: FR-020 order history; **FR-021** cancel via OTP → `Cancelled` + stock restore (routes 48-49, N25) L114; FR-023/FR-024 PDF/email receipt; FR-028 live updates; G3 L30.
- `docs/ARCHITECTURE.md`: L31 no-oversell (one transaction, conditional atomic UPDATE per line); **L32 restore stock on cancel — compensating transaction in `OrderService.cancel` (FR-021, N25)**; L33 ownership enforcement.
- `docs/DESIGN.md`: L11 receipts server-generated pdfkit (ADR-0002), html2pdf.js NOT carried over; L14 mandated states; L28-29 unauthenticated user-page redirect vs admin 403 table.
- **ADRs (locked, override stale plans):** ADR-0002 `docs/adr/0002-pdfkit-receipts.md` — ReceiptService in **`src/server/receipt`**; both receipt endpoints; auth checked in service; mailer failures surfaced (N26/F4); `%PDF` magic-byte test required. ADR-0003 `docs/adr/0003-redis-pubsub-admin-sse.md` — channel **`orders:events`**; route `/api/admin/orders/stream`; dedicated subscriber per container; `event: order`, `id: ts+seq`; `Last-Event-ID` → snapshot replay; at-least-once; RESP2 subscriber.

## Contradictions register (report — do NOT silently resolve)

| # | Contradiction | Status |
|---|---|---|
| C1 | `docs/DB.md` L134 `ON DELETE CASCADE` claim vs delivered NO ACTION FK (schema.ts L149-168 + 0001_baseline.sql) | **User decision** (AGENTS.md: spec-vs-code → ask which is right) |
| C2 | Receipt code location: migration task L84 `src/lib/orders/{cancel-service,receipt}.ts` vs ADR-0002 `src/server/receipt` | Architect reconcile + recommend |
| C3 | Cancel verify route: order-scoped `/api/orders/[id]/cancel/verify` + cancel-flow cookie (API-CONTRACTS L407+, parity routes 48-49) vs extending `/api/auth/verify-otp` (header L11 advertises cancel-order; code branches register+login only) | Architect recommend (contract is explicit → order-scoped), flag |
| C4 | SSE channel `orders:events` (ADR-0003 + contract L295) vs stale plan `orders:sse` | Resolved — ADR/contract win (M13 scope anyway) |
| C5 | `cache.invalidateAll()` takes no pattern vs stale plan `invalidateAll("*")` | Resolved — actual API (admin cache clear is M12 anyway) |
| C6 | Receipt-email failure semantics: ADR-0002 "mailer failures surfaced (N26/F4)" vs contract L295 "best-effort (never fails request)" vs stale D6 (502-but-success) | Architect align precisely; flag if genuinely conflicting |
| C7 | Legacy `GET /api/orders` logged-out quirk (200+ERROR body, main_routes.py L1629-1630) vs contract 401 JSON (L316) | Follow contract; note divergence |

## Escalations (coordinator → user)

- `stack-redis` ref missing/outdated per `docs/TECH-STACK.md` L47 (AGENTS.md: record + escalate in chat).
- `tsconfig.tsbuildinfo` tracked in git index despite `.gitignore` — tracked-vs-ignored anomaly; follow-up candidate, **out of M9 scope, report only**.
- Dirty-file list unsettled (no shell in explore) → implementer baseline `git status --porcelain` before `feat/orders`.

## Pre-existing M9 code (AC7): NOT FOUND beyond scaffolding

- NOT FOUND: `src/app/api/orders/**`, `src/server/**`, `src/app/orders/page.tsx`, SSE/`text/event-stream` code, pdfkit/PDF code, cancel-service.
- EXISTS (scaffolding): `otp_cancel_order.html` template; `sendOtpCancelOrderEmail` (src/lib/auth/otp-email.ts L221-242); `otpCancelOrderTemplate` (email-templates.ts L25); verify-otp header comment (L11).
- To build (scope per plan gate): cancel send-otp route; cancel verify (order-scoped per contract); cancel execution with N25 stock restore; `GET /api/orders`; orders page; receipt service + both endpoints. (Admin orders APIs / SSE / cache-clear = M10/M13/M12 pending scope decision.)
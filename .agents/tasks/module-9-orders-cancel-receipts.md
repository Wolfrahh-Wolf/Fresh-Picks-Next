# Module 9: Orders + Cancel + Receipts

Status: in-progress — 2026-12-25: IMPLEMENTATION STARTED (user go-ahead). Step 1 COMMITTED as `8c2b282` "Feat(orders): User Orders List API And Cancel Service Skeleton" — 4 files (cancel-service.ts, orders route, orders-list tests, docs/DB.md ride-along per AC-30a; DB.md's 5× CASCADE→NO ACTION fix per PD-2 included), gates green pre-commit (typecheck 0, lint 0 +6 pre-existing warnings, vitest 434/434); tip + byte-exact message coordinator-verified on disk. The commit landed BEFORE the stop directive arrived. USER HOLD ACTIVE (2026-12-25: "Stop the implementor until I say") — stop complied: implementer idle, nothing staged, no Step 2 files on disk (halted mid-Step-2 precedent-gathering; migration-task L84 fix still uncommitted, rides with Step 4 per AC-30b). Steps 2–7 (6 commits) await the user's explicit go (resume procedure in Next step). Side record: RelayCrew framework sync committed locally as `ce9a0dc` on `chore/relaycrew-autonomous-opencode-update` (from main @ `46c833f`, NOT pushed) — it swept the 12 previously-UNTRACKED `.agents/tasks/` records incl. these two M9 files; on main-based branches they are materialized as UNTRACKED working files (git procedure in Handoff notes).
Class: complex
Risk: high

> **2026-12-24 grounding incident (authoritative note — read before anything else):** Two M9 sessions were accidentally grounded on the STALE tree `D:\CodeBase\Fresh-Picks-Next` (pre-FU3: no `src/lib/otp.ts`, no `src/proxy.ts`, no `.git`; table key searched as `OTPVerification` instead of `"otp_verifications"`). Their S1–S8 plans are INVALID — discard, do not merge. THIS repo is authoritative: `main` @ `46c833f` (pushed), with `src/proxy.ts`, `src/instrumentation.ts`, `src/lib/otp.ts` (exports `generateOtp`, `generateSalt`, `hashOtp`, `verifyOtpCode`, `getOtpExpiry`, `isOtpExpired`, `hasAttemptsExceeded`), `otp_verifications` table + migrations, and 9 auth routes consuming `@/lib/otp` (register + resend-otp, login/user, login/admin, verify-otp, change-password, users/me/password x3) — all committed. FU-era infra is LOAD-BEARING and in-scope for M9. Re-ground from scratch here: verify tree (`git rev-parse main` = `46c833f…`) → explore → architect rewrite of the plan section below → MANDATORY human plan-review gate → implement on `feat/orders` (small logical commits + per-commit typecheck/lint/vitest gates) → tester → reviewer + security-auditor. T014 cancel-OTP REUSES `@/lib/otp` + `otp_verifications` (cancel-scoped purpose/status/ownership re-checks; stock restore in one transaction) — do NOT build new OTP infra, do NOT defer cancellation. Verification: zero real Razorpay calls; dev runtime = Docker `fp-dev-postgres :5433` + `fp-dev-redis :6380` (shell-exported `DATABASE_URL`/`REDIS_URL`); final gates = `npm run build` + E2E stub-OFF. Apply AGENTS.md no-churn + docs-ride-along rules; never commit foreign dirt (`tsconfig.json`/`tsbuildinfo`, `.agents/*`, `docker-compose.dev.yml`).

## Goal

Implement Module 9 (Orders + Cancel + Receipts) — **APPROVED scope (PD-1/OQ-1 resolved 2026-12-24): M3-aligned (migration task L82-86)** — user orders list API (`GET /api/orders`), customer cancel flow (OTP-gated send-otp + verify with stock restore — FR-021/T014, binding), PDF receipts (download + email), and the "My Orders" user page.

- **Follow-up mapping (tracked, out of M9):** admin orders APIs + page → M10; SSE stream → M13; admin cache clear → M12.
- **Bundled alternative** (the stale Dec-19 goal: admin orders 7 routes + page, SSE, cache clear in M9) — REJECTED at the 2026-12-24 gate; trade-offs recorded as history in Plan → "Proposed decisions for plan gate" → PD-1.
- Cancellation stays IN M9 (binding T014 — do NOT defer).

## Constraints
- Branch: `feat/orders` — create from `main` @ `46c833f`. Implementer runs `git status --porcelain` baseline before branching; never commit foreign dirt (`tsconfig.json`/`tsbuildinfo`, `.agents/*`, `docker-compose.dev.yml`).
- Session: `fp_session` cookie + `parseSession()` from `@/lib/session` (user ID = `subject_id`). `parseSession` alone does NOT check `session_version` — EVERY route re-checks via `isSessionPayloadCurrent` (pattern: `src/app/api/checkout/verify/route.ts` L63-70 → 401 `"Session expired. Please log in again."`).
- Logged-out gating for `/orders` + `/api/orders` is handled by `src/proxy.ts` (protectedPaths L112-126; API 401 JSON `{status:"ERROR", message:"Not logged in"}` L131-135). There is NO `src/middleware.ts` — `src/proxy.ts` is the real file (stale plan cited middleware.ts — wrong).
- DB: `@/db` — postgres.js raw queries; affected rows = `result.count ?? 0` (NOT `.length`). Key tables: `orders` (soft-deletable, UNIQUE `razorpay_payment_id`; `src/db/schema.ts` L114-146), `order_items` (FK **NO ACTION** — `src/db/schema.ts` L161-164; `docs/DB.md` L134 claims CASCADE — contradiction C1, gate decision PD-2), `otp_verifications` (12 cols, `src/db/schema.ts` L194-214), `users`, `products`, `free_items`.
- Cache: `@/lib/cache` — `invalidate(pattern)` (L59); `invalidateAll()` (L85) takes **NO pattern argument** (stale `invalidateAll("*")` is wrong — C5; admin cache clear is M12 scope anyway).
- Mailer: `@/lib/mailer` — SMTP/Resend transport. `SendEmailOptions` (L24-32) has **NO `attachments` field** — receipt email requires a mailer extension (shared-infra change — gate decision PD-7). Stub `src/lib/mailer-stub.ts` (L24-32) logs to console — capture hook for tests.
- OTP: `@/lib/otp.ts` (exports L42-119) — `generateOtp()`, `generateSalt()`, `hashOtp()`, `verifyOtpCode()`, `getOtpExpiry()`, `isOtpExpired()`, `hasAttemptsExceeded()`. Table `otp_verifications`; full_key composition `${clientToken}:${flowKey}` (register precedent: `src/app/api/auth/register/route.ts` L205-212, purpose `'register'`). NO new OTP infra (binding T014).
- Rate limit: `@/lib/rate-limit.ts` — `otpSendRateLimit(email, purpose)` (L84), key `otp-send:${purpose}:${email.toLowerCase()}`, 3/hr per email+purpose, fail-closed.
- Flow cookie: `src/lib/flow-cookie.ts` — `signFlowCookie(token, expiresAt)` (L96), `parseFlowCookie(raw)` → `{token, expiresAt} | null` (L115); payload `${clientToken}:${expiryISO}`, HMAC domain-separation label `fp_flow|`. Auth issuers set `Path=/api/auth` (register L239-245 + RFC 6265 path-match comment); cancel routes live under `/api/orders/*` → cancel fp_flow needs its own cookie path (design decision PD-4).
- PDF: `pdfkit` 0.21.0 + `@types/pdfkit` 0.13.9 in `package.json` (L30, L43); DejaVu fonts ship in-repo at `public/fonts/DejaVuSans.ttf` + `DejaVuSans-Bold.ttf` (D1 claim HOLDS for this repo). `runtime: "nodejs"` + `fs.readFileSync`. Location per ADR-0002: `src/server/receipt/` (C2 — gate decision PD-3).
- Redis: `@/lib/redis` — default export. **SSE is M13 scope** — channel `orders:events` (ADR-0003; contract L295). NO M9 code touches SSE; the stale name `orders:sse` is wrong (C4).
- Next.js 16.5.1 (AGENTS.md breaking-change rule): route handlers export HTTP-method functions (`node_modules/next/dist/docs/app/api-reference/file-conventions/route.md`); dynamic-segment `params` is a **Promise** — `const { order_id } = await params` (`node_modules/next/dist/docs/app/api-reference/file-conventions/dynamic-routes.md` L24-33).
- Legacy reference (read-only): `legacy-fresh-picks/app/main_routes.py` — orders L1624-1660 (logged-out quirk L1629-1630), `Order.to_dict` L164-174, `OrderItem.to_dict` L192-199, `_cancel_order_flow_key` L403-404, cancel routes L1735-1760 (Order-Placed guard 400, ownership 403, admin→own email), receipt GET L1890-1907, email POST L1910-1917 (role != "user" → 403), `_load_receipt_data` L496-532, `_build_receipt_pdf` L547-559 (500 on PDF failure); `legacy-fresh-picks/generate_receipt.py` (FPDF2 engine — layout markers: brand header L234, "ORDER RECEIPT" L240, GSTIN/FSSAI L268, Bill To L292, gift-icon FREE badge L406-475, icon PNGs L218, Delivery Charges FREE L518, Total Paid L525).
- Order status vocabulary locked: `Order Placed`, `Out for Delivery`, `Delivered`, `Cancelled` (`docs/DB.md` L123).
- Stock restore on cancel is NEW vs legacy (T014/FR-021): exact inverse of the checkout decrement, in ONE transaction (`pool.begin`); `order_items.is_free` (schema L158) drives the table — free → `UPDATE free_items SET stock_g = stock_g + qty_g` (by `vf_id`); non-free → `UPDATE products SET stock_g = stock_g + qty_g WHERE veg_id = item_id`, mirroring checkout's guard `!is_free && item_id.startsWith("V")`. Precedents: checkout decrement `src/app/api/checkout/verify/route.ts` L294-298 (free) + L334-351 (products); webhook payment.failed restore `src/app/api/webhook/razorpay/route.ts` L113/L118.
- Soft delete (admin side — M10 scope): `deleted_at = now()` + `deleted_by = admin_id`, NO stock restore (goods may already be packed). Listed for context; no M9 route writes it under the recommended scope (PD-1).
- One writer per file; one logical commit per step. Per-commit gates: `npm run typecheck` / `npm run lint` / `npm test` (vitest) → 0 errors.
- Dev runtime: Docker `fp-dev-postgres:5433` + `fp-dev-redis:6380`, shell-exported `DATABASE_URL`/`REDIS_URL`. ZERO real Razorpay calls. Final gates: `npm run build` + E2E stub-OFF (recipe `.agents/tasks/razorpay-stub-gate-runtime-flag.md`, 24/24 flag OFF).
- Docs ride-along: any commit changing behavior documented in `docs/` updates that doc in the SAME commit (e.g. PD-2 approved → `docs/DB.md` L134 fix rides with the first order_items-touching commit).

## Assumptions
- `orders` has `deleted_at`/`deleted_by` (verified: `src/db/schema.ts` L114-146); `order_items` has `qty_g`, `price_at_order`, `is_free` (L149-168; `is_free` at L158).
- `otp_verifications` has every column the cancel flow needs (verified L194-214: client_token, flow_key, full_key UNIQUE, otp_hash, otp_salt, recipient, purpose, reference, expires_at, created_at, attempts).
- `src/proxy.ts` already protects `/orders` + `/api/orders` and returns 401 JSON for API paths — the logged-out case for `GET /api/orders` needs NO handler code (C7/PD-6: contract 401 JSON wins over the legacy 200+ERROR quirk, `main_routes.py` L1629-1630).
- Fonts ship in-repo at `public/fonts/` — no server font install and no Helvetica fallback needed (the stale `src/static/fonts/` assumption was wrong for this repo).
- `invalidateAll()` takes NO pattern (`src/lib/cache.ts` L85); patterned invalidation is `invalidate(pattern)` (L59). The stale "invalidateAll accepts a pattern" assumption is wrong (C5).
- Cancel-email scaffolding exists and is reused as-is: `sendOtpCancelOrderEmail(email, otp, reference, fullName?)` (`src/lib/auth/otp-email.ts` L221-242) + `otpCancelOrderTemplate` (`src/lib/email-templates.ts` L25). No other M9 code exists in the repo.
- `delivery_boys.last_assigned` / agent assignment is M10 scope (PD-1) — NOT assumed or used by this plan.
- ASSUMPTION → RESOLVED 2026-12-24: the human gate APPROVED the M3-aligned scope split (PD-1/OQ-1). The bundled alternative was rejected at the gate; admin/SSE/cache-clear remain tracked follow-ups (M10/M12/M13). Any future scope expansion must be escalated before coding, never silently added.

## Plan

> **REWRITTEN 2026-12-24 (architect, post-re-ground):** grounded in `.agents/tasks/module-9-grounding-map.md` + this repo @ `46c833f`. Every step cites the reusable pattern it follows (file:line). The stale Dec-19 plan (wrong tree) is preserved at the end of this section under "SUPERSEDED — Dec-19 plan" — do NOT implement from it. **MANDATORY human plan-review gate (Open questions OQ-1..OQ-5 + Proposed decisions PD-1..PD-7) BEFORE any code — PASSED 2026-12-24: plan APPROVED (all decisions approved; record in "Decisions and approvals → Gate decisions — 2026-12-24 plan review"). Plan APPROVED 2026-12-24; implementation starts 2026-12-25 per user instruction — NO code before then.**

### Step 1 — Orders list API + cancel-service skeleton
Commit: `Feat(orders): User Orders List API And Cancel Service Skeleton`
- `src/app/api/orders/route.ts` — GET, owner-only. Session + `isSessionPayloadCurrent` re-check pattern: `src/app/api/checkout/verify/route.ts` L63-70 (401 `"Session expired. Please log in again."`); logged-out handled by `src/proxy.ts` L131-135 (401 JSON). Query: join `order_items`, exclude `deleted_at IS NOT NULL`, `ORDER BY created_at DESC` (newest first), ISO-8601 UTC timestamps, nested items per `Order.to_dict`/`OrderItem.to_dict` legacy shapes (`main_routes.py` L164-174, L192-199) — contract `docs/API-CONTRACTS.md` L314-320.
- `src/server/orders/cancel-service.ts` — skeleton: load order + items; ownership guard (user owner-only → 403 `"Order does not belong to this user"` — contract L397; admin allowed any order); Order-Placed-only guard (400 — legacy cancel routes L1735-1760). Location per PD-3 (ADR-0002 `src/server/` convention; `docs/ARCHITECTURE.md` L58).
- Test pattern: route-handler vitest with mocked session — `tests/unit/verify-route.test.ts` L54-60 (`isSessionPayloadCurrent: vi.fn(...)`).

### Step 2 — Cancel send-otp
Commit: `Feat(orders): Cancel Send-OTP Endpoint With Flow Cookie`
- `src/app/api/orders/[order_id]/cancel/send-otp/route.ts` — POST. Next 16.5.1: method-function export (`route.md`); `const { order_id } = await params` (`dynamic-routes.md` L24-33). Reuse: rate limit `otpSendRateLimit(email, "cancel_order")` (`src/lib/rate-limit.ts` L84); OTP gen/hash/INSERT mirroring `src/app/api/auth/register/route.ts` L199-212 — `fullKey = ${clientToken}:${flowKey}` (L207), flowKey `cancel_order:{role}:{order_id}` (legacy `_cancel_order_flow_key` L403-404), purpose `'cancel_order'`, reference = order_id, recipient = user's email OR **admin's own email** (contract L397); OTP email via `sendOtpCancelOrderEmail` (`src/lib/auth/otp-email.ts` L221-242); fp_flow cookie issuance mirroring register L221-245 but **`Path=/api/orders`** (PD-4 — auth issuers use `Path=/api/auth`; RFC 6265 path-match rationale per register L241-243 comment). Success shape exactly per contract L399-405.
- Tests: `tests/unit/cancel-send-otp-route.test.ts` — ownership matrix (user foreign 403 / admin any / recipient = admin email), Order-Placed guard 400, unknown 404, rate-limit 429, cookie Path + signed value, success shape.

### Step 3 — Cancel verify + transactional stock restore
Commit: `Feat(orders): Cancel Verify With Transactional Stock Restore`
- `src/app/api/orders/[order_id]/cancel/verify/route.ts` — POST, body `{ otp }`. Order-scoped route per C3/PD-4b (NOT extending `/api/auth/verify-otp` — its cancel-order header comment is legacy cruft; it branches register+login only). Flow: parse fp_flow cookie (`parseFlowCookie`, `src/lib/flow-cookie.ts` L115) → lookup `full_key = ${token}:cancel_order:{role}:{order_id}` → `isOtpExpired` / `hasAttemptsExceeded` (<5; increment on failure; after 5 failed attempts → 429 — contract L413) → `verifyOtpCode` (salted hash, `@/lib/otp`) → **RE-CHECK status + ownership at verify time** (T014) → ONE `pool.begin` transaction (pattern: `src/app/api/checkout/verify/route.ts`): status → `Cancelled` with Order-Placed conditional guard (= N25 exactly-once) + stock restore (exact inverse of checkout decrement — Constraints; precedents checkout L294-298/L334-351, webhook `src/app/api/webhook/razorpay/route.ts` L113/L118) → delete OTP record on success. Success shape per contract L407-413. NO SSE publish (M13 scope).
- Service logic lives in `src/server/orders/cancel-service.ts` (testable without HTTP).
- Tests: `tests/unit/cancel-service.test.ts` + `tests/unit/cancel-verify-route.test.ts` — missing/invalid/expired cookie 401, expired OTP, attempts→429, wrong OTP, status re-check, ownership re-check, exactly-once (second verify → 400), stock restore per `is_free` table, OTP record deleted.

### Step 4 — Receipt library + icons + mailer attachments extension
Commit: `Feat(orders): PDF Receipt Generation Library And Mailer Attachments`
- `src/server/receipt/receipt.ts` — `generateReceiptBuffer(orderData: ReceiptData): Promise<Buffer>` porting `legacy-fresh-picks/generate_receipt.py` (layout: Design details). Data shape from legacy `_load_receipt_data` L496-532 (order_id, user_id, full_name, user_phone, user_email, address, slot, status, timestamp, boy_name/phone, total, items). Fonts: `fs.readFileSync` `public/fonts/DejaVuSans.ttf` + `DejaVuSans-Bold.ttf` (D1). Failures surfaced, no silent fallback (ADR-0002). Location per PD-3.
- **Icons (OQ-5 APPROVED 2026-12-24 — ship legacy PNGs):** copy ALL SIX receipt icons from `legacy-fresh-picks/static/icons/` into `public/receipt-icons/` as-is (byte copy, unmodified — no visual inspection was performed; files copied exactly as shipped): `icon_basket.png`, `icon_phone.png`, `icon_scooter.png`, `icon_gift.png`, AND `icon_envelope.png` + `icon_phone_contact.png` — fresh verification shows ALL SIX are embedded by the receipt (`generate_receipt.py`: basket L228; phone_contact L331 + envelope L339 — CONTACT section; scooter L379-382; phone L393-396; gift L459), so envelope/phone_contact ARE included (they are used). Permission: migration task L207 ("legacy-fresh-picks/ read-only; only its static assets/scripts may be copied as new files into the app"). Target `public/receipt-icons/` follows the `public/fonts/` precedent (server-side `fs.readFileSync` in `runtime: "nodejs"` handlers; assets available at runtime in this project's build/deploy — D1 precedent). Embed via pdfkit `doc.image()` (accepts a Buffer or a path — context7-verified against foliojs/pdfkit) at the legacy positions/sizes: basket 5.0mm header (L228), contact icons 4.0mm (L331/L339), scooter 7.0mm (L379-382), phone 3.5mm (L393-396), gift 3.8mm (L459) — the `_embed_icon` 4.5mm default (L158) is overridden at every call site; legacy works in mm (FPDF2 `unit="mm"` L193) while pdfkit's default unit differs → convert mm→document units at implementation (verify against pdfkit docs then — unverified here). Preserve the graceful no-op: icon file missing → skip the embed, never crash (`_icon` returns None / `_embed_icon` no-ops, L20-23 + L158-168; the gift badge falls back to a green pill, L458-475). Icons are non-sensitive brand assets (legacy served them publicly from Flask `static/`).
- Tests: `tests/unit/receipt-lib.test.ts` — **`%PDF` magic-byte assertion (ADR-0002 requirement)** + icon-embedding coverage: PDF contains an embedded image with icons present (no exact byte assertion) AND generation does not crash when an icon file is absent (graceful no-op).
- Mailer extension (PD-7 — shared infra): add optional `attachments?: { filename: string; content: Buffer }[]` to `SendEmailOptions` (`src/lib/mailer.ts` L24-32) + transport pass-through + stub capture (`src/lib/mailer-stub.ts` L24-32); extend `tests/unit/mailer.test.ts`.
- **Docs ride-along (PD-3 APPROVED 2026-12-24):** fix `.agents/tasks/flask-to-nextjs-migration.md` L84 (`src/lib/orders/{cancel-service,receipt}.ts` → `src/server/{orders,receipt}.ts` per ADR-0002) IN THIS COMMIT — Step 4 is the commit completing the `src/server/{orders,receipt}` layout the line names (cancel-service lands Step 1; fixing at Step 4 corrects the line once, completely). Approved exception to the "never commit `.agents/*` dirt" rule (explicit PD-3 gate approval).

### Step 5 — Receipt endpoints
Commit: `Feat(orders): Receipt Download And Email Endpoints`
- `src/app/api/orders/[order_id]/receipt/route.ts` — GET, `runtime: "nodejs"`. Owner-or-admin gate (foreign user → 403 — contract L419, closes legacy IDOR); unknown OR soft-deleted → 404; `Content-Type: application/pdf` + `Content-Disposition: attachment; filename="{order_id}_{user_id}.pdf"` (contract L417-423; DESIGN U5 L162); PDF generation failure → 500 (legacy `_build_receipt_pdf` L547-559 parity).
- `src/app/api/orders/[order_id]/receipt/email/route.ts` — POST, `runtime: "nodejs"`. User role only (admin → 403 — legacy L1915 + contract L427); owner check; no valid email → 400 `"No valid email found for this order"` (contract L429); mailer failure → **502 — never silent success, never 500** (contract L430 + ADR-0002 + `docs/ARCHITECTURE.md` L34; C6/PD-5 — contract L295 "best-effort" is scoped to CHECKOUT side-effects only; stale D6 is wrong); success `{status:"SUCCESS", message:"Email sent", user_email}` (contract L431).
- Tests: `tests/unit/receipt-route.test.ts` + `tests/unit/receipt-email-route.test.ts` — auth matrix, 403-vs-404 split, filename/Content-Type headers, `%PDF` body, 502 path via stub failure injection, attachment filename + content captured by stub.

### Step 6 — My Orders page
Commit: `Feat(orders): My Orders Page Per DESIGN S11/U4`
- `src/app/orders/page.tsx` — client component per `docs/DESIGN.md` S11 L266-271 + U4 L153-157: header "📦 My Orders"; STATUS_META badges with exact colors (L268); 3-step tracker; invoice table; actions View items / Receipt download / Email receipt (user role only) / Cancel Order → `userOtpModal` with U4 copy (₹50 fee, 2-3 working days — L155, current-doc-backed) + OTP input + Resend; states: loading spinner, empty (legacy has no zero-orders empty state — recorded as-is, L270), error alert with API message, 401 → login, cancelled orders remain visible with ❌ badge (L157).
- Styles appended to `src/css/dark-theme.css` (file exists): order cards, badges, tracker dots, cancel modal.
- E2E: additions ONLY if justified by an existing spec gap (AC-7/26) — default: none.

### Step 7 — Final gates + docs ride-along check
Commit: `Chore(orders): Final Gates And Docs Ride-Along Check`
- Per commit throughout: `npm run typecheck` + `npm run lint` + `npm test` → 0 errors.
- Final: `npm run build` + E2E stub-OFF (`RAZORPAY_STUB` OFF; recipe `.agents/tasks/razorpay-stub-gate-runtime-flag.md`; 24/24) on Docker runtime (fp-dev-postgres:5433 / fp-dev-redis:6380). ZERO real Razorpay calls.
- Docs sync per gate outcomes (PD-2 approved → `docs/DB.md` L134 fix rides with the first order_items-touching commit; PD-3 approved → migration-task line fix).

### Commit list (one commit per step, in order)
1. `Feat(orders): User Orders List API And Cancel Service Skeleton`
2. `Feat(orders): Cancel Send-OTP Endpoint With Flow Cookie`
3. `Feat(orders): Cancel Verify With Transactional Stock Restore`
4. `Feat(orders): PDF Receipt Generation Library And Mailer Attachments`
5. `Feat(orders): Receipt Download And Email Endpoints`
6. `Feat(orders): My Orders Page Per DESIGN S11/U4`
7. `Chore(orders): Final Gates And Docs Ride-Along Check`

### Proposed decisions for plan gate (HUMAN REQUIRED — no code before approval)

> **RESOLVED 2026-12-24 — ALL PD-1..PD-7 APPROVED at the human plan-review gate** (user verbatim quote in "Decisions and approvals → Gate decisions — 2026-12-24 plan review"). Original recommendation text below preserved verbatim as history; per-item outcomes appended.

- **PD-1 — scope split (OQ-1, MANDATORY user decision).** M3-aligned split (`docs/../.agents/tasks/flask-to-nextjs-migration.md` L82-86): M9 = user orders API + cancel (T014 binding) + receipts + My Orders page; admin orders APIs + page → M10; SSE → M13; admin cache clear → M12. **Recommendation: M3-aligned.** Rejected alternative — bundled Dec-19 scope (+7 admin routes, admin page, SSE, cache clear): (a) ~2.5× task size, blows the ≤12-task breakdown rule; (b) bundles high-risk admin mutations with the customer cancel flow, widening the security-audit surface; (c) SSE (`orders:events`, ADR-0003) and cache clear belong to the M13/M12 plans — building them here creates cross-module rework; (d) reversibility: M3-aligned keeps M9 independently shippable; bundled defers everything to one merge. Cancellation stays IN M9 under either option (binding T014 — do NOT defer). → **RESOLVED 2026-12-24: APPROVED — M3-aligned scope** (M9 = user orders API + cancel OTP flow + receipts + My Orders page; admin orders → M10, cache clear → M12, SSE → M13 as tracked follow-ups; cancellation stays in M9 — T014 binding).
- **PD-2 — C1: `docs/DB.md` L134 CASCADE claim vs delivered NO ACTION FK (OQ-2, MANDATORY user decision).** Delivered DDL is NO ACTION (`src/db/schema.ts` L161-164 + 0001_baseline.sql); DB.md says CASCADE. Spec-vs-code conflict → user decides (AGENTS.md rule: never silently change either). **Recommendation: fix `docs/DB.md` to NO ACTION; NO schema change** — M9 never deletes order rows (soft delete is M10), and converting to CASCADE would be a destructive behavior change needing migration + security review. Rejected: altering the schema to CASCADE (unnecessary risk, no requirement drives it). → **RESOLVED 2026-12-24: APPROVED — fix `docs/DB.md` L134 → NO ACTION; NO schema change** (ride-along with the first order_items-touching commit — AC-30).
- **PD-3 — C2: receipt/cancel-service location.** Migration task L84 says `src/lib/orders/{cancel-service,receipt}.ts`; ADR-0002 LOCKS `src/server/receipt` and `docs/ARCHITECTURE.md` L58 shows `src/server/{orders,receipt}`. **Recommendation: ADR-0002 wins** — `src/server/receipt/receipt.ts` + `src/server/orders/cancel-service.ts` (recorded decision; the migration-task line predates it). Residual ambiguity: the migration-task line was never updated — if the gate agrees, fix it ride-along. → **RESOLVED 2026-12-24: APPROVED — code in `src/server/{receipt,orders}` per ADR-0002 + ride-along fix of migration-task L84** (rides with the Step 4 commit — AC-30).
- **PD-4 — C3: cancel verify route + flow cookie.** Order-scoped `/api/orders/[id]/cancel/verify` + cancel-flow cookie (contract L407+ explicit; parity routes L48-49 per grounding map), NOT extending `/api/auth/verify-otp` (its cancel-order header comment is legacy cruft — branches register+login only). Cookie design: reuse the `fp_flow` name + `signFlowCookie`/`parseFlowCookie`, but `Path=/api/orders` (auth issuers use `Path=/api/auth` — register L239-245; RFC 6265 path-match means the cookie must be visible at the verify endpoint; path-scoped coexistence avoids collision with auth flows). Flow identity `cancel_order:{role}:{order_id}`; full_key `${clientToken}:${flowKey}` (register L205-212 pattern). → **RESOLVED 2026-12-24: APPROVED — order-scoped cancel verify + `fp_flow` cookie `Path=/api/orders`.**
- **PD-5 — C6: receipt-email failure semantics.** Contract L295 "best-effort, never fails request" is scoped to CHECKOUT side-effects; the receipt-email endpoint per contract L430 + ADR-0002 + `docs/ARCHITECTURE.md` L34 must surface mailer failure → **502, never silent success, never 500**. Stale D6 ("return success regardless") is WRONG — do not reuse. Recommendation: implement 502; no user decision needed unless the gate disagrees. → **RESOLVED 2026-12-24: APPROVED — receipt-email mailer failure → 502** (never silent success, never 500).
- **PD-6 — C7: logged-out `GET /api/orders`.** Contract 401 JSON (L316, enforced by `src/proxy.ts` L131-135), NOT the legacy 200+ERROR quirk (`main_routes.py` L1629-1630). Divergence recorded; contract wins. No handler code needed. → **RESOLVED 2026-12-24: APPROVED — logged-out `GET /api/orders` → 401 JSON via `src/proxy.ts`.**
- **PD-7 — mailer attachments extension (shared-infra flag).** `SendEmailOptions` lacks `attachments`; receipt email needs it. Smallest change: optional `attachments` field + transport pass-through + stub capture; extend `tests/unit/mailer.test.ts`. Flagged because it touches shared infra beyond the M9 route set. → **RESOLVED 2026-12-24: APPROVED — mailer `attachments` extension** (`SendEmailOptions` + transport pass-through + stub capture + `tests/unit/mailer.test.ts`).

### SUPERSEDED — Dec-19 plan (wrong tree `D:\CodeBase\Fresh-Picks-Next`; kept for history — do NOT implement from any of it)

### Step 1: Admin order mutations (status, promote, agent, delete, cache clear)
5 route files. Simple CRUD with session + admin guard.
- `PATCH /api/admin/orders/[order_id]/status` — validate status, update, invalidate cache
- `POST /api/admin/orders/promote-slot` — bulk update, return count
- `PATCH /api/admin/orders/[order_id]/agent` — validate boy exists, update order + delivery_boy.last_assigned
- `DELETE /api/admin/orders/[order_id]` — soft delete guard (Order Placed only), set deleted_at/deleted_by, set status to Cancelled
- `POST /api/admin/cache/clear` — `cache.invalidateAll("*")` pattern

### Step 2: Admin order listings (page-data, all, active)
3 route files. Read-only queries with cache.
- `GET /api/admin/orders/page-data` — slot priority sort (Morning=1, Afternoon=2, Evening=3), enriched with order_items
- `GET /api/admin/orders` — timestamp desc, enriched
- `GET /api/admin/orders/active` — 30s Redis cache keyed by admin ID, filters by Order Placed/Out for Delivery

### Step 3: User orders API
- `GET /api/orders` — owner-only filter, foreign id → 404, left join with order_items

### Step 4: SSE stream endpoint
- `GET /api/admin/orders/stream` — Redis pub/sub subscriber, keepalive 25s, Last-Event-ID resume, 503 on Redis fail

### Step 5: PDF receipt generation library
- `src/lib/receipt.ts` — Port `generate_receipt.py` to pdfkit
- Font embedding: `public/fonts/DejaVuSans.ttf` and `public/fonts/DejaVuSans-Bold.ttf` already exist. pdfkit's `doc.font(buffer)` accepts a `Buffer` directly. Use `fs.readFileSync()` in `runtime: "nodejs"` route handlers.
- Export `generateReceiptBuffer(orderData: ReceiptData): Promise<Buffer>` — sync PDF generation
- Export `generateReceiptStream(orderData: ReceiptData): ReadableStream<Uint8Array>` — streaming PDF (optional, for email attachment buffering)
- PDF data interface: `ReceiptData { order_id, user_id, full_name, user_email, user_phone, address, slot, status, total, items: { item_id, name, qty_g, price_at_order, is_free }[], boy_name?, boy_phone? }`

### Step 6: Receipt APIs + Cancel flow
4 route files.
- `GET /api/orders/[order_id]/receipt` — owner-or-admin gate, PDF download
- `POST /api/orders/[order_id]/receipt/email` — user-role-only, PDF email best-effort
- `POST /api/orders/[order_id]/cancel/send-otp` — rate limit, ownership check, OTP send
- `POST /api/orders/[order_id]/cancel/verify` — OTP verify, stock restore transaction, SSE publish

### Step 7: My Orders user page
- `src/app/orders/page.tsx` — client component
- Cards, status badges, tracker dots, actions, empty state, cancel modal

### Step 8: Admin Orders page
- `src/app/admin/orders/page.tsx` — server component (data fetch) + client component
- Filter pills, live clock, slot-sorted list, actions

### Step 9: CSS styles for order cards, tracker dots, dark theme
- `src/css/dark-theme.css` — order card styles, status badges, tracker dots, delivered pulse animation

### Step 10: Typecheck + lint
- `npm run typecheck` and `npm run lint`

## Files in scope

*(M3-aligned scope — PD-1 APPROVED 2026-12-24: confirmed. The deferred entries listed at the end of this section are tracked follow-ups (M10/M12/M13); do NOT add them to M9 without escalation.)*

### New — API routes (5 files)
| File | Method | Description | Next 16.5.1 notes |
|---|---|---|---|
| `src/app/api/orders/route.ts` | GET | User's own orders (owner-only, newest first, soft-deleted excluded) | no dynamic params |
| `src/app/api/orders/[order_id]/cancel/send-otp/route.ts` | POST | Cancel OTP send + signed fp_flow cookie (`Path=/api/orders`) | `const { order_id } = await params` |
| `src/app/api/orders/[order_id]/cancel/verify/route.ts` | POST | OTP verify + transactional cancel + stock restore | `await params` |
| `src/app/api/orders/[order_id]/receipt/route.ts` | GET | PDF download (owner-or-admin; attachment filename `{order_id}_{user_id}.pdf`) | `await params`; `runtime: "nodejs"` |
| `src/app/api/orders/[order_id]/receipt/email/route.ts` | POST | Email receipt (user role only; 502 on mailer failure) | `await params`; `runtime: "nodejs"` |

### New — server libraries (2 files, PD-3 APPROVED — ADR-0002 locations)
| File | Description |
|---|---|
| `src/server/orders/cancel-service.ts` | Ownership/guard logic + transactional cancel + stock restore (testable without HTTP) |
| `src/server/receipt/receipt.ts` | pdfkit receipt generation (ADR-0002 location); `%PDF` output |

### New — receipt icon assets (6 files, byte-copied as-is from legacy — OQ-5 APPROVED)
| Path | Description |
|---|---|
| `public/receipt-icons/icon_basket.png` | Brand header icon (5.0mm) — copy of `legacy-fresh-picks/static/icons/icon_basket.png` |
| `public/receipt-icons/icon_phone_contact.png` | CONTACT phone-row icon (4.0mm) — copy of `legacy-fresh-picks/static/icons/icon_phone_contact.png` |
| `public/receipt-icons/icon_envelope.png` | CONTACT email-row icon (4.0mm) — copy of `legacy-fresh-picks/static/icons/icon_envelope.png` |
| `public/receipt-icons/icon_scooter.png` | Delivery-partner box icon (7.0mm) — copy of `legacy-fresh-picks/static/icons/icon_scooter.png` |
| `public/receipt-icons/icon_phone.png` | Delivery-boy phone icon (3.5mm) — copy of `legacy-fresh-picks/static/icons/icon_phone.png` |
| `public/receipt-icons/icon_gift.png` | Items-table FREE badge icon (3.8mm) — copy of `legacy-fresh-picks/static/icons/icon_gift.png` |

All six are embedded by `generate_receipt.py` (L228/L331/L339/L379/L393/L459) — verified; copied unmodified (no visual re-encode). Migration task L207 permits copying legacy static assets into the app as new files. Location: `public/` per the `public/fonts/` precedent (server-side read in `runtime: "nodejs"` handlers).

### Modified — shared infra (PD-7 flag)
| File | Change |
|---|---|
| `src/lib/mailer.ts` | Add optional `attachments` to `SendEmailOptions` (L24-32) + transport pass-through |
| `src/lib/mailer-stub.ts` | Capture attachments for tests (stub currently logs to console, L24-32) |

### New — UI (1 page + styles)
| File | Description |
|---|---|
| `src/app/orders/page.tsx` | My Orders page (DESIGN S11 L266-271 / U4 L153-157) |
| `src/css/dark-theme.css` | Order cards, status badges, tracker dots, cancel modal (file EXISTS — append only) |

### New — tests (`tests/unit/**`, vitest)
`orders-list-route.test.ts`, `cancel-send-otp-route.test.ts`, `cancel-verify-route.test.ts`, `cancel-service.test.ts`, `receipt-lib.test.ts`, `receipt-route.test.ts`, `receipt-email-route.test.ts`; extend `mailer.test.ts` (attachments capture). Route-test mock pattern: `tests/unit/verify-route.test.ts` L54-60.

### Reused read-only (no edits)
`src/lib/{otp,rate-limit,cache,flow-cookie,session}.ts`, `src/lib/auth/otp-email.ts` (L221-242), `src/lib/email-templates.ts` (L25), `src/db/schema.ts`, `src/proxy.ts`, `public/fonts/*`, `legacy-fresh-picks/**` (reference only).

### Out of scope (deferred — PD-1 APPROVED 2026-12-24: M10/M12/M13 follow-ups)
Admin orders routes + page (M10), SSE `orders:events` stream (M13), admin cache clear (M12), soft-delete route (M10), `delivery_boys` assignment (M10).

> **SUPERSEDED — Dec-19 file tables (wrong tree; kept for history — do NOT implement).** Everything from here to the end of this section belongs to the stale plan: 14 route files (7 admin + SSE + cache-clear), `src/lib/receipt.ts`, 2 UI pages. Superseded by the tables above; admin/SSE/cache entries moved to M10/M13/M12 per PD-1.

### API Routes (14 files)
| File | Method | Description | Dynamic param pattern |
|---|---|---|---|
| `src/app/api/orders/route.ts` | GET | User's own orders (owner-only) | none |
| `src/app/api/admin/orders/page-data/route.ts` | GET | Admin page-data (slot priority sort) | none |
| `src/app/api/admin/orders/route.ts` | GET | Admin all orders (timestamp desc) | none |
| `src/app/api/admin/orders/active/route.ts` | GET | Active orders (30s Redis cache) | none |
| `src/app/api/admin/orders/[order_id]/status/route.ts` | PATCH | Status update | `await ctx.params` (Next.js 15+) |
| `src/app/api/admin/orders/promote-slot/route.ts` | POST | Promote slot | none |
| `src/app/api/admin/orders/[order_id]/agent/route.ts` | PATCH | Agent assignment | `await ctx.params` (Next.js 15+) |
| `src/app/api/admin/orders/[order_id]/route.ts` | DELETE | Soft delete | `await ctx.params` (Next.js 15+) |
| `src/app/api/admin/cache/clear/route.ts` | POST | Cache clear | none |
| `src/app/api/orders/[order_id]/cancel/send-otp/route.ts` | POST | Send cancellation OTP | `await ctx.params` (Next.js 15+) |
| `src/app/api/orders/[order_id]/cancel/verify/route.ts` | POST | Verify OTP + cancel with stock restore | `await ctx.params` (Next.js 15+) |
| `src/app/api/orders/[order_id]/receipt/route.ts` | GET | Download PDF receipt | `await ctx.params` (Next.js 15+) |
| `src/app/api/orders/[order_id]/receipt/email/route.ts` | POST | Email receipt | `await ctx.params` (Next.js 15+) |
| `src/app/api/admin/orders/stream/route.ts` | GET | SSE stream | none |

### Library (1 file)
| File | Description |
|---|---|
| `src/lib/receipt.ts` | PDF receipt generation using pdfkit |

### UI Pages (2 files)
| File | Description |
|---|---|
| `src/app/orders/page.tsx` | My Orders user page (client component) |
| `src/app/admin/orders/page.tsx` | Admin Orders page (server + client) |

### CSS (1 file)
| File | Description |
|---|---|
| `src/css/dark-theme.css` | Order card styles, tracker dots, status badges, delivered pulse |

### Fonts (1 directory, shipped)
| Path | Description |
|---|---|
| `public/fonts/DejaVuSans.ttf` | Regular font for PDF (already exists) |
| `public/fonts/DejaVuSans-Bold.ttf` | Bold font for PDF (already exists) |

## Acceptance criteria

**Gates (every step):** per-commit `npm run typecheck` / `npm run lint` / `npm test` → 0 errors; final `npm run build` + E2E stub-OFF 24/24 (recipe `.agents/tasks/razorpay-stub-gate-runtime-flag.md`); zero real Razorpay calls; docs ride-along per commit.

### AC-1 — `GET /api/orders` (contract L314-320)
1. Owner-only: returns ONLY the authenticated user's orders; another user's orders never appear.
2. Soft-deleted orders (`deleted_at IS NOT NULL`) excluded.
3. Newest first (`created_at DESC`); timestamps ISO-8601 UTC; nested `items[]` with `item_id, name, qty_g, price_at_order, is_free`.
4. Logged-out → 401 JSON `{status:"ERROR", message:"Not logged in"}` via `src/proxy.ts` L131-135 (NOT the legacy 200+ERROR quirk — C7/PD-6); stale session (`session_version` mismatch) → 401 `"Session expired. Please log in again."` via `isSessionPayloadCurrent` re-check (checkout/verify L63-70 pattern).

### AC-2 — `POST /api/orders/[order_id]/cancel/send-otp` (contract L395-405)
5. Ownership: user role — foreign order → 403 `"Order does not belong to this user"` (contract L397); admin role — any order allowed and the OTP recipient is the ADMIN'S OWN email.
6. Guard: only `Order Placed` orders eligible (400 otherwise); unknown order → 404.
7. Rate limit: `otpSendRateLimit(email, "cancel_order")` — 3/hr per email+purpose (`src/lib/rate-limit.ts` L84); exceeded → 429 (contract L405).
8. OTP storage: `otp_verifications` row — `full_key = ${clientToken}:cancel_order:{role}:{order_id}`, purpose `cancel_order`, reference = order_id, salted hash via `hashOtp` (`@/lib/otp`), 10-min expiry (`getOtpExpiry`), attempts 0 (register L205-212 pattern). Email via `sendOtpCancelOrderEmail` (`src/lib/auth/otp-email.ts` L221-242).
9. Sets a signed `fp_flow` cookie (`signFlowCookie`; `Path=/api/orders`; HttpOnly; Secure; SameSite=Lax; 10-min expiry — register L221-245 pattern with the cancel path per PD-4).
10. Success shape EXACTLY `{"status":"SUCCESS","message":"Cancellation OTP sent successfully","user_email":"<email>"}` (contract L399-405).

### AC-3 — `POST /api/orders/[order_id]/cancel/verify` (contract L407-413)
11. Requires a valid `fp_flow` cookie (missing/invalid/expired → 401); OTP compared via `verifyOtpCode` against the stored salted hash (`@/lib/otp`).
12. Expiry: expired OTP rejected (10-min `expires_at`); attempts: fewer than 5 allowed, each failure increments the counter, after 5 failed attempts → 429 (contract L413); the OTP record is DELETED on success.
13. RE-CHECKS at verify time (T014): order still `Order Placed` (400 otherwise — this guard is also the N25 exactly-once protection) AND ownership still holds (403).
14. Stock restore = exact inverse of the checkout decrement, inside ONE `pool.begin` transaction together with the status update: per `order_items.is_free` — free → `free_items.stock_g += qty_g` (by `vf_id`); non-free (and `item_id.startsWith("V")`) → `products.stock_g += qty_g` (by `veg_id`). Mirrors checkout L294-298/L334-351 + webhook L113/L118 precedents.
15. Success shape EXACTLY `{"status":"SUCCESS","message":"Order cancelled"}` (contract L407-413); order status → `Cancelled`; NO SSE publish in M9 (M13 scope).

### AC-4 — `GET /api/orders/[order_id]/receipt` (contract L415-423)
16. Owner-or-admin gate: foreign user → 403 (contract L419 — closes the legacy IDOR); admin allowed.
17. Unknown OR soft-deleted order → 404.
18. Response: `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="{order_id}_{user_id}.pdf"` (contract L417-423; DESIGN U5 L162); body starts with the `%PDF` magic bytes (ADR-0002 test requirement); PDF generation failure → 500 (legacy `_build_receipt_pdf` L547-559 parity).

### AC-5 — `POST /api/orders/[order_id]/receipt/email` (contract L425-431)
19. User role only: admin → 403 (legacy L1915 + contract L427); foreign user → 403.
20. No valid email on the order → 400 `"No valid email found for this order"` (contract L429).
21. Mailer failure → **502** (contract L430 + ADR-0002 + ARCHITECTURE L34; C6/PD-5) — never silent success, never 500. Success → `{"status":"SUCCESS","message":"Email sent","user_email":"<email>"}` (contract L431).
22. The PDF is sent as an attachment via the extended `SendEmailOptions.attachments` (PD-7); stub-capture test asserts filename + `%PDF` content.

### AC-6 — My Orders page (`/orders`)
23. Per DESIGN.md S11 L266-271 + U4 L153-157: "📦 My Orders" header; STATUS_META badges with the exact colors (L268); 3-step tracker; actions View items / Receipt / Email receipt (user role only) / Cancel Order; the cancel modal shows the U4 copy including the ₹50 fee + 2-3 working days notice (current-doc-backed, L155) with OTP input + Resend; loading spinner during `GET /api/orders`; empty state as recorded (legacy has no zero-orders empty state — L270); error alert with the API message; cancelled orders remain visible with the ❌ badge (L157).
24. Proxy-gated: logged-out `/orders` → login redirect (`src/proxy.ts` protectedPaths L112-126).

### AC-7 — Tests
25. Unit tests under `tests/unit/**` (vitest, `npm test`): cancel service (guards, restore per table, exactly-once), receipt lib (`%PDF` magic byte + icon embedding: PDF contains an embedded image when icons are present — no exact byte assertion; generation renders without crash when an icon file is absent — graceful no-op per `_embed_icon` L158-168), all 5 route handlers (auth matrix incl. `isSessionPayloadCurrent` re-check — mock pattern `tests/unit/verify-route.test.ts` L54-60), mailer attachments capture.
26. E2E additions ONLY if justified by an existing spec gap; default: none. The existing suite must stay green stub-OFF.

### AC-8 — Constraints honored
27. NO new OTP infra (reuse `@/lib/otp` + `otp_verifications` — binding T014); cancellation NOT deferred (binding T014).
28. Next 16.5.1 conventions: HTTP-method function exports (`route.md`); `params` awaited (`dynamic-routes.md` L24-33).
29. Zero real Razorpay calls; dev runtime Docker fp-dev-postgres:5433 / fp-dev-redis:6380 with shell-exported `DATABASE_URL`/`REDIS_URL`.
30. Docs ride-alongs — APPROVED 2026-12-24: (a) PD-2 → `docs/DB.md` L134 corrected CASCADE→NO ACTION in the same commit as the first order_items-touching change (NO schema change); (b) PD-3 → `.agents/tasks/flask-to-nextjs-migration.md` L84 location line corrected to `src/server/{orders,receipt}` (ADR-0002), riding with the Step 4 commit — the commit completing the `src/server/` layout the line names (approved exception to the `.agents/*` dirt rule).

> **SUPERSEDED — Dec-19 acceptance criteria (wrong tree; kept for history — do NOT verify against these).** Items 1-18 below reference admin/SSE/cache-clear endpoints that are out of M9 scope per PD-1, plus wrong details (`invalidateAll("*")`, `orders:sse`, best-effort email success). Superseded by AC-1..AC-8 above.

### API — Read endpoints
1. **`GET /api/orders`** — returns only the authenticated user's own orders; foreign order_id → 404 (not 403); response includes nested `items` array with `item_id, name, qty_g, price_at_order, is_free`.
2. **`GET /api/admin/orders/page-data`** — admin-only (401/403); returns all non-deleted orders sorted by slot priority (Morning=1, Afternoon=2, Evening=3) then created_at DESC within each slot; enriched with order_items.
3. **`GET /api/admin/orders`** — admin-only; returns all non-deleted orders sorted by created_at DESC.
4. **`GET /api/admin/orders/active`** — admin-only; filters by status IN ("Order Placed", "Out for Delivery"); 30s Redis cache with key including admin ID; cache HIT/MISS headers present.

### API — Admin mutations
5. **`PATCH /api/admin/orders/[order_id]/status`** — admin-only; validates status value (400 if not one of the 4 locked values); updates order status; invalidates active + analytics cache patterns; returns success.
6. **`POST /api/admin/orders/promote-slot`** — admin-only; body `{ slot: "Morning"|"Afternoon"|"Evening" }`; updates all "Order Placed" orders in that slot → "Out for Delivery"; returns count of promoted; invalidates cache.
7. **`PATCH /api/admin/orders/[order_id]/agent`** — admin-only; validates boy_id exists in `delivery_boys`; updates `orders.delivery_boy_id` and `delivery_boys.last_assigned = now()`; returns success.
8. **`DELETE /api/admin/orders/[order_id]`** — admin-only; guard: only "Order Placed" orders allowed (400 otherwise); sets `deleted_at = now()`, `deleted_by = admin_id`; if status "Order Placed" sets status to "Cancelled"; **no stock restore** (goods may already be packed).
9. **`POST /api/admin/cache/clear`** — admin-only; flushes all Redis keys via `cache.invalidateAll("*")`; returns success.

### API — Cancel flow (OTP-gated)
10. **`POST /api/orders/[order_id]/cancel/send-otp`** — session required; admin or user role; checks order exists (404); for user role: verifies ownership (foreign → 403); guard: only "Order Placed" orders (400); rate limits via `otpSendRateLimit(email, "cancel_order")` — 3/hr; generates 6-digit OTP, stores salted hash in `otp_verifications` with flow_key `cancel_order:{role}:{order_id}`, 10-min TTL, 5 attempts max; sends OTP email; returns `{ status: "SUCCESS", message, user_email }`.
11. **`POST /api/orders/[order_id]/cancel/verify`** — session required; body `{ otp }`; checks order exists + ownership; guard: only "Order Placed" (400); looks up OTP record by flow_key; checks expiry + attempts (< 5); verifies code against hash; on success: sets order status = "Cancelled", **stock restore** (non-free items starting with V: `UPDATE products SET stock_g = stock_g + qty_g WHERE veg_id = item_id`; free items: `UPDATE free_items SET stock_g = stock_g + qty_g WHERE vf_id = item_id`), deletes OTP record, invalidates cache, publishes SSE event; returns `{ status: "SUCCESS", message: "Order cancelled" }`.

### API — Receipt endpoints
12. **`GET /api/orders/[order_id]/receipt`** — session required; owner-or-admin gate: user must own the order (403 if foreign), admin allowed (403 if user role on foreign); 404 if order not found (including soft-deleted); generates PDF via `src/lib/receipt.ts`; returns `application/pdf` with `Content-Disposition: attachment`.
13. **`POST /api/orders/[order_id]/receipt/email`** — user-role-only (403 for admin); owner check (foreign → 403); generates PDF, emails as attachment; best-effort mailer (if fails → 502 but returns success); returns `{ status: "SUCCESS", message: "Email sent", user_email }`.

### API — SSE
14. **`GET /api/admin/orders/stream`** — admin-only; `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`; events: `event: order\nid: <monotonic>\ndata: {order_id, number, status, total, vendor, slot, ts}\n\n`; keepalive `: keepalive\n\n` every 25s; resume via `Last-Event-ID` → re-sends last 50 orders as snapshot; 503 if Redis subscriber can't connect; client dedupes on order_id + status.

### UI pages
15. **My Orders page** (`src/app/orders/page.tsx`) — renders order cards with status badges (blue=Placed 🛒, yellow=Out for Delivery 🛵, green=Delivered ✅, red=Cancelled ❌), tracker dots (3-step), actions (View items modal, Receipt download, Email receipt, Cancel Order if Order Placed), delivered pulse animation, empty state, loading spinner, cancel modal with ₹50 fee notice.
16. **Admin Orders page** (`src/app/admin/orders/page.tsx`) — filter pills (All/Order Placed/Out for Delivery/Delivered/Cancelled), live clock (en-IN 24h), slot-sorted list, actions per card (View, Dispatch, Delivered, Cancel confirm, Receipt, Agent assignment).

### Build
17. **Typecheck** — `npm run typecheck` → 0 errors.
18. **Lint** — `npm run lint` → 0 errors.

## Context summary
2026-12-24: tree VERIFIED + re-ground COMPLETE (explore, read-only; full map at `.agents/tasks/module-9-grounding-map.md`). `main == origin/main == 46c833fd3d70dbf347a4aa80ad9f67640f88db2d`, HEAD on main, pushed — user checklist ALL PASS (otp.ts 7 exports L42-119; exactly 9 `@/lib/otp` importers; no `src/middleware.ts`). Zero M9 code exists beyond cancel-email scaffolding (`otp_cancel_order` template + `sendOtpCancelOrderEmail` otp-email.ts:221-242 + `otpCancelOrderTemplate` email-templates.ts:25). FU infra mapped: `fp_session` + `parseSession` + PER-ROUTE `isSessionPayloadCurrent` re-check (parseSession alone does NOT check session_version — checkout/verify:13 pattern); signed `fp_flow` cookie (flow-cookie.ts — no cancel handling yet); `otp_verifications` 12 cols (client_token/flow_key/full_key UNIQUE/purpose/recipient/reference, schema.ts:194-214); `otpSendRateLimit` 3/hr fail-closed; checkout `pool.begin` tx pattern (`result.count`, conditional stock UPDATE); `ids.nextOrderId` ORD1001+. Contradictions C1–C7 + M9/M10/M13 scope split logged in Grounding findings for architect + human gate. Dec-19 plan + D1–D6 + stale ACs marked SUPERSEDED in place. Architect rewrite COMPLETE + coordinator-verified on disk: 7 steps/7 commits on feat/orders; AC-1..AC-8 (30 numbered checks); PD-1..PD-7 gate decisions; OQ-1..OQ-5 (OQ-1 scope + OQ-2 C1 MANDATORY user rulings). Path corrected: sendOtpCancelOrderEmail at src/lib/auth/otp-email.ts:221 (grounding map fixed). Plan-review gate PASSED 2026-12-24: PD-1 M3-aligned, PD-2 docs→NO ACTION, PD-3..PD-7 approved, OQ-5 legacy-PNG icons; overall plan approved; implementation starts 2026-12-25 per user.

2026-12-25: IMPLEMENTATION STARTED on `feat/orders` (from main @ 46c833f; 3 M9 task records materialized as untracked working files). Step 1 done CODE-GREEN: `src/server/orders/cancel-service.ts` (ownership-before-status guards), `src/app/api/orders/route.ts` (owner-only GET, newest-first, nested items, ISO-8601 UTC, 401 defence-in-depth, 500 on DB failure), `tests/unit/orders-list-route.test.ts` (7 tests; SQL mock rebuilds full query text). Gates: typecheck 0 errors, lint 0 errors (6 pre-existing warnings), 434/434 tests. Commit HELD: AC-30a DB.md ride-along — implementer permission-denied 3× on `docs/DB.md` (ownership enforcement) → user ruling: route to owner agent → architect applying BOTH doc patches uncommitted (see What failed). DECIDED: no schema change (PD-2); Steps 2–7 wait for the Step 1 commit. DEFERRED: tester/reviewer/security-auditor until implementation complete. Architect DONE + coordinator-verified (disk): both patches in working tree uncommitted — DB.md grep leaves only the historical L134 mention; migration L84 = `src/server/{orders,receipt}.ts`. Grounding strengthened by architect: the APPLIED journal baseline `0000_safe_midnight.sql` L105 declares `ON DELETE no action` explicitly (`0001_baseline.sql` is non-journal, never applied) — NO ACTION under every reading. Implementer resumed and committed Step 1 as `8c2b282` (4 files incl. DB.md ride-along; gates green: typecheck/lint 0 errors, 434/434) — then USER HOLD stopped it mid-Step 2 (precedent-gathering; no Step 2 files on disk; nothing staged). Steps 2–7 await the user's go.

Deferred: nothing new. Gates: MANDATORY human plan-review before any code; then `feat/orders` implement → tester → reviewer + security-auditor (complex + high-risk); zero real Razorpay calls; final gates `npm run build` + E2E stub-OFF; never commit foreign dirt (`tsconfig.json`/`tsbuildinfo`, `.agents/*`, `docker-compose.dev.yml`).

## Evidence

Architect report generated at `.agents/tasks/module-9-orders-cancel-receipts.md` with full API design (14 endpoints), PDF receipt port spec (from `generate_receipt.py`), SSE design (per ADR 0003), cancel flow design (OTP with stock restore), UI specs (My Orders + Admin Orders), and acceptance criteria (18 total). **← SUPERSEDED 2026-12-24: this report was grounded on the WRONG tree; see grounding note at top.**

2026-12-24 re-ground verification (explore, read-only):
- Phase 1 PASS: `main == origin/main == 46c833fd3d70dbf347a4aa80ad9f67640f88db2d` (pushed; reflog chain 25f2082→881ccb1→5e72abc→8322a5e→57349e3→323df7c→46c833f); HEAD on main; `.git` present; `src/proxy.ts` + `src/instrumentation.ts` real; `src/middleware.ts` absent; 7 otp.ts exports quoted (L42-119); exactly 9 `@/lib/otp` importers enumerated.
- Dirty-file list UNSETTLED (explore had no shell): `tsconfig.json` + `tsconfig.tsbuildinfo` tracked in index; `docker-compose.dev.yml` untracked; `.agents/*` indeterminate → implementer runs `git status --porcelain` baseline before branching.
- Phase 2 map persisted at `.agents/tasks/module-9-grounding-map.md` (items A–I, file:line evidence; contradictions C1–C7; legacy route map; test/E2E inventory; docs state).
- AC7: NO M9 implementation exists (no `src/app/api/orders/**`, no `src/server/**`, no orders page, no PDF/SSE code) — only cancel-email scaffolding.
- 2026-12-24 architect rewrite COMPLETE (in place): Goal scope-label, Constraints (file:line + Next 16.5.1 citations), corrected Assumptions, Plan 7 steps/7 commits, Files in scope, AC-1..AC-8 (numbered 1–30), PD-1..PD-7, OQ-1..OQ-5, Design details; SUPERSEDED markers preserved on Dec-19 plan/file-tables/ACs/D1–D6; coordinator sections untouched. Coordinator verified via full on-disk read + grep: `sendOtpCancelOrderEmail` at `src/lib/auth/otp-email.ts:221` — grounding map path corrected. pdfkit Buffer-font claim confirmed via context7 (`doc.font(buffer)` / `registerFont`); stale `addFont` naming marked superseded.

## Grounding findings (2026-12-24 re-ground — register, do NOT silently resolve)

| # | Finding | Handling |
|---|---|---|
| C1 | `docs/DB.md` L134 claims `order_items` FK `ON DELETE CASCADE`; delivered DDL is NO ACTION (schema.ts L149-168 + 0001_baseline.sql) | **User decision at plan gate** (AGENTS.md spec-vs-code rule) |
| C2 | Receipt code location: migration task L84 `src/lib/orders/{cancel-service,receipt}.ts` vs ADR-0002 locked `src/server/receipt` | Architect reconcile + recommend |
| C3 | Cancel verify route: order-scoped `/api/orders/[id]/cancel/verify` + cancel-flow cookie (API-CONTRACTS L407+, parity routes 48-49) vs extending `/api/auth/verify-otp` (header L11 advertises cancel-order; branches register+login only) | Architect recommend (contract explicit), flag at gate |
| C4 | SSE channel = `orders:events` (ADR-0003 + contract L295), NOT stale plan's `orders:sse` | Resolved — ADR/contract win (M13 scope anyway) |
| C5 | `cache.invalidateAll()` takes NO pattern — stale plan's `invalidateAll("*")` wrong | Resolved (admin cache clear is M12 anyway) |
| C6 | Receipt-email failure: ADR-0002 "mailer failures surfaced (N26/F4)" vs contract L295 "best-effort never fails request" vs stale D6 | Architect align precisely; flag if genuinely conflicting |
| C7 | Legacy `GET /api/orders` logged-out quirk (200+ERROR body, main_routes.py:1629-1630) vs contract 401 JSON (L316) | Follow contract; note divergence |
| Scope | M3 plan: M9 = user orders+cancel+receipts (L82-86); admin orders = M10; SSE = M13; cache clear = M12. Stale task-file goal bundled all into M9 | **User decision at plan gate**; "do NOT defer cancellation" is binding (T014) |
| Escalate | `stack-redis` ref missing/outdated (TECH-STACK.md L47) | Escalated to user in chat per AGENTS.md |
| Follow-up | `tsconfig.tsbuildinfo` tracked despite `.gitignore` | Out of M9 scope; report only |

## What failed

2026-12-25 (implementation): Step 1 commit HELD — implementer denied edits to `docs/DB.md` (3 attempts, `permission.rejected`). Step 1 code itself passed all gates (434/434); nothing lost, nothing committed.

## Failure reason

Not a code failure: the permission/runtime layer enforces an unseen ownership-based deny on implementer edits to spec docs (`docs/DB.md` owner = architect per the AGENTS.md source-of-truth table) that the session-level edit grant could not override. No readable config (project opencode.jsonc, global config, agent frontmatter, RelayCrew manifest) contains the deny rule.

## Fix attempts

1. Implementer retried the direct edit 3× — denied each time; did NOT work around (no shell/write substitution) per safety rules; returned Blocked with the grounded patch package. 2. User ruling: route the fix to the owner agent → architect dispatched 2026-12-25 with the 5-line CASCADE→NO ACTION patch (migration-task L84 batched — same enforcement risk). Patch grounding verified by implementer: `src/db/schema.ts` L161-164 `orderFk` declares no `onDelete`; `src/db/migrations/0001_baseline.sql` L102 FK has no `ON DELETE` → delivered DDL = NO ACTION.

## Review findings
| Severity | Source | Finding | Status |
|---|---|---|---|
| Info | Architect | 4 open questions need user resolution (OQ-1–OQ-4) before implementation | **Superseded 2026-12-24** (stale plan — wrong tree; current open items = Grounding findings C1–C7 + scope split) |

## Security audit
Required: yes — OTP-gated cancel flow with stock restore is high-risk. Requires security-auditor alongside reviewer.

## Documentation sync
| File | Result |
|---|---|
| `docs/ARCHITECTURE.md` | No change — order flows already documented (Section 2: Cancel, Section 6: Admin live stream) |
| `docs/PRD.md` | No change — FR-021, FR-022, FR-023, FR-024, FR-028, FR-030 already cover order requirements |
| `docs/SECURITY.md` | No change — OTP parameters, rate limits already documented |
| `docs/DB.md` | No change — tables already exist |
| `docs/API-CONTRACTS.md` | No change — M9 endpoints already contractually specified (L314-320 orders; L395-413 cancel; L415-431 receipts); contract is a plan INPUT |
| `docs/DESIGN.md` | No change — My Orders already specified (S11 L266-271 / U4 L153-157); Admin Orders page = M10 |
| `docs/DB.md` | Ride-along APPROVED (PD-2, 2026-12-24): CASCADE→NO ACTION fix rides with first order_items-touching commit (AC-30a). SCOPE NOTE 2026-12-25: implementer found FIVE stale CASCADE claims, not one (L50/L134/L184/L228/L276) — patch covers all five. ROUTING 2026-12-25: architect applies the patch (implementer permission-denied; owner-agent routing) — uncommitted; implementer stages it in the Step 1 commit |
| `.agents/tasks/flask-to-nextjs-migration.md` | Ride-along APPROVED (PD-3, 2026-12-24): L84 location line fix (`src/server/{orders,receipt}.ts` per ADR-0002) rides with the Step 4 commit (AC-30b). ROUTING 2026-12-25: architect applies the patch batched with DB.md (same ownership-enforcement risk avoided) — uncommitted; implementer stages it in the Step 4 commit |
| `docs/TASKS.md` | Coordinator updated — M9 row: plan gate PASSED 2026-12-24, all decisions approved; PLANNING PHASE CLOSED; implementation starts 2026-12-25 per user |

## Handoff notes

- Dec-19 Plan + D1–D6 + stale ACs/OQs are STALE (wrong tree) — superseded by the 2026-12-24 architect rewrite (COMPLETE). Do NOT reuse D2 (`orders:sse` — wrong, ADR-0003 says `orders:events`), D6 (best-effort semantics — wrong; PD-5 = 502), or the stale `invalidateAll("*")` (C5).
- Full re-ground map (file:line evidence, legacy route map, docs state): `.agents/tasks/module-9-grounding-map.md`.
- EVERY route re-checks session_version via `isSessionPayloadCurrent` — `parseSession` alone does not (FU3/ADR-0004; checkout/verify:13 pattern). Stale → 401 "Session expired. Please log in again."
- Cancel flow (T014, binding): REUSE `@/lib/otp` + `otp_verifications` (12 cols incl. client_token/flow_key/full_key UNIQUE/purpose/recipient/reference); cancel-scoped purpose; status + ownership re-checks at verify; stock restore (non-free V-items → `products.stock_g`, free items → `free_items.stock_g`, from `order_items.qty_g`) in ONE transaction with the status update; exactly-once/idempotent (N25). No new OTP infra; do NOT defer cancellation.
- Cancel send-otp issues a signed `fp_flow` cookie (contract L407+ requires it at verify); mirror register/login flow-cookie pattern; legacy flow key shape `cancel_order:{role}:{order_id}`.
- postgres.js 4.x: affected rows = `result.count ?? 0` (NOT `.length`); conditional stock UPDATE pattern per checkout/verify L334-351.
- Implementer baseline: `git status --porcelain` before `feat/orders`; never commit foreign dirt (`tsconfig.json`/`tsbuildinfo`, `.agents/*`, `docker-compose.dev.yml`).
- Receipts: pdfkit 0.21.0 + DejaVu fonts in `public/fonts/`; ADR-0002 (`%PDF` magic-byte test required; location per PD-3 → `src/server/receipt`). Corrected path: `src/lib/auth/otp-email.ts` (NOT `src/lib/otp-email.ts`).
- Implement from the rewritten Plan section ONLY (Steps 1–7); SUPERSEDED material is history. ALL gate decisions RESOLVED 2026-12-24 (PD-1..PD-7 + OQ-1..OQ-5 approved; see "Decisions and approvals → Gate decisions — 2026-12-24 plan review"). Plan APPROVED; implementation starts 2026-12-25 per user instruction — NO code before then.
- Only shared-infra touch: mailer `attachments` extension (PD-7) — `src/lib/mailer.ts` SendEmailOptions + transport pass-through + stub capture + `tests/unit/mailer.test.ts`.
- PERMISSION ROUTING (2026-12-25, durable): implementer CANNOT edit spec docs (`docs/DB.md` etc.) — ownership enforcement; route such fixes to the owner agent (architect) via coordinator. `.agents/tasks/flask-to-nextjs-migration.md` L84 is being patched by the architect now (uncommitted) — implementer only STAGES it in the Step 4 commit.
- Step 1 DONE: committed `8c2b282` "Feat(orders): User Orders List API And Cancel Service Skeleton" (4 files incl. docs/DB.md per AC-30a; gates green pre-commit; do NOT re-commit/amend — resume at Step 2). Never stage: the 3 untracked `.agents/tasks/` records, `docs/TASKS.md`, `docs/MEMORY.md`, `tsconfig.json` (FOREIGN/unexpected dirt — only `tsbuildinfo` was expected; investigate before any future commit of it), `tsconfig.tsbuildinfo`, `docker-compose.dev.yml`.
- Git state: stash entry `coordinator-status-update module-9 record (pre feat/orders checkout)` exists — its backup was already applied to the untracked working-tree task file; do NOT drop without noting this.
- Environment: shell is PowerShell — use `;` command separators, never `&&` (implementer note, 2026-12-25).
- Architect doc patches (2026-12-25 DONE + coordinator-verified): `docs/DB.md` (5 lines) + `flask-to-nextjs-migration.md` L84 in working tree, UNCOMMITTED/UNSTAGED — stage DB.md with the Step 1 commit (AC-30a), the migration line with Step 4 (AC-30b). KEEP the plan's exact commit messages (no grounding enrichments). Grounding cite if ever needed: `src/db/migrations/0000_safe_midnight.sql` L105 `ON DELETE no action` (applied journal baseline).
- M10 follow-up (NOT actioned, out of scope): `flask-to-nextjs-migration.md` L90 still names `src/lib/orders/admin.ts` — if the ADR-0002 `src/server/` convention governs admin services, correct it when M10 is planned (architect observation).

## Next step
USER HOLD ACTIVE (2026-12-25) — launch NOTHING until the user says go. On release, resume implementer session ses_d54355f0fffeNQLJHwclXrGwf6 — Step 1 is ALREADY COMMITTED (`8c2b282`; do not re-commit/amend); resume at Step 2: `git status --porcelain` baseline (expect: modified tracked = .agents/tasks/flask-to-nextjs-migration.md [architect's L84 — rides with Step 4] + docs/TASKS.md + docs/MEMORY.md + tsconfig.json + tsconfig.tsbuildinfo [dirt]; untracked = 3 task records + docker-compose.dev.yml; unexpected entries → stop and report) → Step 2 (cancel send-otp; precedents already gathered and in the implementer's context per its stop-report) → Steps 3–7 per the Plan (per-commit typecheck/lint/vitest; exact commit messages; Step 4 stages the migration L84 line ONLY per AC-30b; final gates `npm run build` + E2E stub-OFF 24/24 per `.agents/tasks/razorpay-stub-gate-runtime-flag.md`; zero real Razorpay calls). Then tester → reviewer + security-auditor (complex + high-risk).

## Decisions and approvals

> **SUPERSEDED 2026-12-24:** D1–D6 were grounded on the stale Dec-19 plan (wrong tree). D1 (fonts in `public/fonts/` — HOLDS, re-verified in this repo) and D4 (stock restore — HOLDS, refined: the `order_items.is_free` column drives table choice and checkout's guard also checks the `V` prefix) still inform the new plan; D2 (`orders:sse` — WRONG: ADR-0003/contract L295 say `orders:events`, and SSE is M13 scope), D6 (best-effort success — WRONG: contract L430/ADR-0002/ARCHITECTURE L34 → 502, PD-5), and any `invalidateAll("*")` usage (C5) must NOT be reused. Entries preserved verbatim below for history — do NOT implement from them.

### Gate decisions — 2026-12-24 plan review (coordinator record)

User answered plan-gate questions in chat (2026-12-24):
- **PD-2 (C1) — APPROVED:** fix `docs/DB.md` L134 → NO ACTION; NO schema change. Ride-along: the fix rides with the first order_items-touching commit (AC-30).
- **PD-3..PD-7 — APPROVED as recommended:** PD-3 code locations `src/server/{receipt,orders}` (ADR-0002) + ride-along fix of migration-task L84; PD-4 order-scoped cancel verify + `fp_flow` cookie `Path=/api/orders`; PD-5 receipt-email mailer failure → 502; PD-6 logged-out `GET /api/orders` → 401 JSON via `src/proxy.ts`; PD-7 mailer `attachments` extension (shared-infra).
- **PD-1 (scope) — APPROVED: M3-aligned.** User first asked to verify the bundled items exist in other modules; verified evidence: migration task L203 module list (M9 → M10 admin orders → M11 admin users → M12 admin analytics+cache → M13 SSE), L196 cache-clear → M12, L197 agent assignment → M10; API-CONTRACTS L322-333 already specifies admin orders endpoints; ADR-0003 fully designs SSE. Nothing is lost by the split. User then chose M3-aligned. Cancellation stays in M9 (T014 binding).
- **OQ-5 (icons) — APPROVED: ship legacy PNGs.** Verified: `legacy-fresh-picks/static/icons/` ships 6 PNGs (icon_basket/phone/scooter/gift/envelope/phone_contact); receipt embeds ALL SIX icons via `_embed_icon` (generate_receipt.py: basket L228, phone_contact L331 + envelope L339, scooter L379-382, phone L393-396, gift L459 — corrected by the architect's fresh verification, 2026-12-24; silent no-op if missing); migration task L207 permits copying legacy static assets into the app. Unicode fallback rejected: emoji glyphs absent from DejaVuSans → missing-glyph risk; not an exact visual copy. Plan amendment: copy all six PNGs byte-as-is into `public/receipt-icons/` + pdfkit `doc.image()` at verified legacy positions/sizes.
- **OVERALL — APPROVED 2026-12-24** (user verbatim: "Approved please complete the planning phase alone, let's start teh implementation tomoroow"): the re-grounded plan is approved to proceed; planning phase closes today; implementation (implementer on `feat/orders`) starts 2026-12-25 per user instruction. NO code before then.

### D1: PDF font embedding strategy
**Decision:** Fonts already exist at `public/fonts/DejaVuSans.ttf` and `public/fonts/DejaVuSans-Bold.ttf` (verified on disk). Route handlers use `runtime: "nodejs"` + `fs.readFileSync` to load them at runtime. In Next.js standalone mode, `public/` files are copied to `.next/server/` automatically.

**Implementation:**
- `src/lib/receipt.ts` loads fonts:
  ```ts
  import fs from "fs";
  import path from "path";

  const FONT_DIR = path.join(process.cwd(), "public", "fonts");
  const REGULAR = fs.readFileSync(path.join(FONT_DIR, "DejaVuSans.ttf"));
  const BOLD = fs.readFileSync(path.join(FONT_DIR, "DejaVuSans-Bold.ttf"));
  ```
- pdfkit's `addFont(Buffer)` accepts a Buffer directly — no file system path needed
- All receipt endpoints use `runtime: "nodejs"`

**Rejected alternatives:**
- Edge Runtime pdfkit: rejected — pdfkit requires `fs` for font embedding; Edge Runtime has no `fs` access.
- Helvetica fallback only: rejected — brand consistency requires DejaVuSans per legacy parity.

### D2: SSE implementation via Redis pub/sub
**Decision:** Use `ioredis` pub/sub (per ADR 0003). Each SSE connection opens a dedicated Redis subscriber for the `orders:sse` channel. Events from status changes are published via `redis.publish("orders:sse", JSON.stringify(eventData))`.

**Implementation:**
- ioredis requires a separate connection for subscribing (same connection cannot subscribe + issue commands). The SSE route handler creates a new `Redis` client instance with `lazyConnect: true`.
- `src/lib/sse-subscriber.ts` — manages subscriber lifecycle: `subscribe(channel)`, `unsubscribe()`, `onMessage(callback)`, `cleanup()`
- Uses Node.js `EventEmitter` to bridge Redis pub/sub messages into the SSE HTTP response stream
- SSE route handler subscribes on connection, writes events to `res`, publishes keepalive every 25s via `setInterval`
- On `Last-Event-ID` header present: query last 50 orders from DB, send as snapshot with matching monotonic event IDs
- Cleanup subscriber on `req.signal.aborted` (client disconnect) or response end
- If Redis subscriber fails to connect → 503 immediately
- Publishing (status changes): use the shared `redis` client's `.publish()` method — it auto-connects if needed

**Rejected alternatives:**
- In-process queue (legacy Flask model): rejected — doesn't work across 2 container replicas (FR-028 / A6).
- Redis Streams instead of pub/sub: rejected — over-engineered for fan-out; pub/sub is simpler and documented in ADR 0003.

### D3: Cancel flow OTP storage
**Decision:** Reuse the existing `otp_verifications` table. Flow identity: `cancel_order:{role}:{order_id}` (matching legacy `_cancel_order_flow_key`).

**Implementation:**
- Send OTP: insert with `flow_key = "cancel_order:user:{order_id}"` (or admin), `purpose = "cancel_order"`, `reference = order_id`, `recipient = user_email` (or admin email), `attempts = 0`, `expires_at = now() + 10min`
- Verify OTP: lookup by `flow_key`, increment `attempts` on failure, delete on success

### D4: Stock restore on cancel is a NEW feature
**Decision:** The legacy Flask app did NOT restore stock on cancel. This is a new requirement (FR-021). Implementation:
- Non-free items (starting with "V"): `UPDATE products SET stock_g = stock_g + qty_g WHERE veg_id = item_id`
- Free items: `UPDATE free_items SET stock_g = stock_g + qty_g WHERE vf_id = item_id`
- Run inside the same DB transaction as the status update
- Soft delete (admin DELETE) does NOT restore stock (goods may already be packed/shipped)

### D5: PDF generation runtime
**Decision:** Both receipt endpoints use `export const runtime = "nodejs"` — required for `pdfkit` + `fs` access. (The original SSE sentence was removed 2026-12-24 — SSE is M13 scope, not an M9 concern; PD-1 APPROVED.)

### D6: Receipt email best-effort failure
**Decision (CORRECTED 2026-12-24 per PD-5 APPROVED — supersedes the stale "best-effort" text originally recorded here):** If the mailer fails → **502**, never silent success, never 500 (contract L430 + ADR-0002 + `docs/ARCHITECTURE.md` L34). Success → `{ status: "SUCCESS", message: "Email sent", user_email }` (contract L431). PDF generation failure → error surfaced. Cross-refs: AC-5 checks 21-22 + "Decisions and approvals → Gate decisions — 2026-12-24 plan review" (PD-5).

## Open questions (HUMAN GATE — ≤5)

> **ALL RESOLVED 2026-12-24 at the human plan-review gate** — outcomes cross-reference "Decisions and approvals → Gate decisions — 2026-12-24 plan review". Original question text preserved as history; per-item outcomes appended.

- **OQ-1 (scope — MANDATORY):** PD-1 — approve the M3-aligned split (recommended) or the bundled Dec-19 scope? (Cancellation stays in M9 either way — T014 binding.) → **RESOLVED 2026-12-24: M3-aligned split APPROVED (PD-1).**
- **OQ-2 (C1 — MANDATORY):** PD-2 — `docs/DB.md` L134 CASCADE claim vs delivered NO ACTION FK: approve "fix DB.md, no schema change" (recommended)? User decision required per the AGENTS.md spec-vs-code rule. → **RESOLVED 2026-12-24: fix `docs/DB.md` L134 → NO ACTION, NO schema change (PD-2).**
- **OQ-3 (C2 residual):** Approve `src/server/receipt` + `src/server/orders` locations (ADR-0002 wins over migration-task L84) AND the ride-along fix of that migration-task line? (Recommended: yes.) → **RESOLVED 2026-12-24: `src/server/{receipt,orders}` locations APPROVED + migration-task L84 ride-along fix APPROVED (PD-3).**
- **OQ-4 (C6 confirm):** Confirm receipt-email failure → 502 (contract L430 + ADR-0002 + ARCHITECTURE L34) over stale D6 "success regardless"? (Recommended: 502 — contract docs win.) → **RESOLVED 2026-12-24: receipt-email failure → 502 CONFIRMED over stale D6 (PD-5).**
- **OQ-5 (doc-silent UI detail):** The legacy receipt embeds icon PNGs (`generate_receipt.py` L218: basket/phone/scooter/gift). Port them as shipped static PNGs, or use a Unicode/emoji fallback (🧺📞🛵🎁)? Docs are silent. Recommendation: Unicode fallback (receipt readable without PNG assets); ship PNGs only if pixel-parity is required. → **RESOLVED 2026-12-24: SHIP LEGACY PNG ICONS** — gate chose PNGs over the Unicode fallback (DejaVuSans lacks emoji glyphs → missing-glyph risk; Unicode is not a pixel-exact copy). Copy the six receipt PNGs (ALL SIX verified used — basket/phone/scooter/gift + envelope/phone_contact) into `public/receipt-icons/` and embed via pdfkit `doc.image()` (Step 4 + Design details → Receipt PDF).

> **SUPERSEDED — Dec-19 OQ-1..OQ-4 (wrong tree; kept for history).** OQ-1 (modal vs page) is answered by DESIGN U4 (`userOtpModal`); OQ-2 (SSE snapshot fields) is M13 scope; OQ-4 (admin row count) is M10 scope; OQ-3 (icons) survives as OQ-5 above.

- **OQ-1:** Should the "Cancel Order" action in the My Orders page show a confirmation modal or navigate to a dedicated cancel page? (Spec says modal — confirming.)
- **OQ-2:** For the SSE snapshot on resume, what fields should the 50-order snapshot include? (Spec says: order_id, number, status, total, vendor, slot, ts — confirming.)
- **OQ-3:** The legacy `generate_receipt.py` embeds icon PNGs (basket, phone, scooter, gift). Should the TypeScript port also ship these icons, or use emoji/Bootstrap Icons text fallback? (Recommendation: emoji/Unicode for simplicity — 🧺📞🛵🎁 — since the PDF doesn't need PNG images to be readable. If icons are required, ship as static PNGs alongside fonts.)
- **OQ-4:** For the Admin Orders page, what's the maximum expected row count? (Impacts whether we use pagination or server-side filtering. Spec implies full list — recommend pagination at 100+ rows.)

## Design details

### Cancel flow (server) — reuses FU3 OTP infra, no new infra (T014)
- Identity + keys (mirroring register L205-212):
  - `clientToken` = `crypto.randomUUID().slice(0, 48)` (register L205)
  - `flowKey` = `cancel_order:{role}:{order_id}` (legacy `_cancel_order_flow_key` L403-404; role ∈ {user, admin})
  - `fullKey` = `${clientToken}:${flowKey}` (register L207) — UNIQUE column; verify looks up by it
- Row: purpose `cancel_order`; reference = order_id; recipient = the user's email OR the admin's own email (contract L397); `otp_hash`/`otp_salt` via `generateSalt()` + `hashOtp()`; `expires_at` via `getOtpExpiry()` (10 min); attempts 0 (INSERT shape: register L210-211).
- Cookie: `signFlowCookie(clientToken, expiry)` (`src/lib/flow-cookie.ts` L96) → `fp_flow=...; Path=/api/orders; HttpOnly; Secure; SameSite=Lax` (path per PD-4; auth issuers use `Path=/api/auth` — register L244 + RFC 6265 comment L241-243). Verify side: `parseFlowCookie(raw)` → `{token, expiresAt} | null` (L115) → rebuild fullKey from the returned token.
- Verify pseudocode (signatures only — no implementation in this plan):
  1. Session + `isSessionPayloadCurrent` → else 401
  2. Parse fp_flow cookie → else 401; role derived from the session payload
  3. SELECT otp row by `full_key` → missing → 401/404; `isOtpExpired` → reject; `hasAttemptsExceeded` (≥5) → 429
  4. `verifyOtpCode(otp, otpHash, otpSalt)` → failure: increment attempts, 401
  5. Load order; RE-CHECK status == `Order Placed` (else 400 — N25 exactly-once) AND ownership (else 403)
  6. ONE `pool.begin` transaction: `UPDATE orders SET status = 'Cancelled' WHERE order_id = … AND status = 'Order Placed'` (conditional guard = exactly-once) + stock restore per item (`is_free` → `free_items` by `vf_id`; else `item_id.startsWith("V")` → `products` by `veg_id`; both `stock_g = stock_g + qty_g`) + DELETE the otp row
  7. Commit → 200 `{"status":"SUCCESS","message":"Order cancelled"}`
- Rate limiting: send-otp only (`otpSendRateLimit(email, "cancel_order")`, 3/hr per email+purpose); verify is bounded by the attempts counter.

### Receipt PDF (port of `legacy-fresh-picks/generate_receipt.py`)
- Data shape: legacy `_load_receipt_data` L496-532 — order_id, user_id, full_name, user_phone, user_email, address, slot, status, timestamp, boy_name, boy_phone, total, items[{item_id, name, qty_g, price_at_order, is_free}].
- Layout (verified markers in generate_receipt.py): A4 portrait; brand header "Fresh Picks" (L234) + "ORDER RECEIPT" right-aligned (L240); store info incl. GSTIN/FSSAI (L268); Bill To / Delivery Slot / Status block (L292); contact section; delivery-partner box; items table (#, ITEM, RATE, QTY, AMOUNT); free items get the gift-icon FREE badge (L406-475; icons → OQ-5 RESOLVED 2026-12-24: ship legacy PNGs — see Icons bullet below); Delivery Charges FREE (L518); Total Paid (L525); footer with receipt ID + generated date.
- Fonts: DejaVuSans regular + bold from `public/fonts/` via `fs.readFileSync` (D1). Verified against pdfkit docs (context7): `doc.font(buffer)` accepts a font-data Buffer directly; `doc.registerFont(name, buffer)` for named reuse across weight switches. (The stale D1 text said `addFont(Buffer)` — superseded naming.)
- Icons (OQ-5 APPROVED 2026-12-24 — ship legacy PNGs): all SIX PNGs from `legacy-fresh-picks/static/icons/` copied as-is (byte copy, unmodified — no visual re-encode; files copied exactly as shipped) into `public/receipt-icons/`, then embedded via pdfkit `doc.image()` (accepts Buffer or path — context7-verified against foliojs/pdfkit) at the legacy positions/sizes: basket 5.0mm before the brand name (L228); phone_contact 4.0mm + envelope 4.0mm in the CONTACT section (L331/L339); scooter 7.0mm centred in the delivery-partner box (L379-382); phone 3.5mm beside the boy's phone number (L393-396); gift 3.8mm in the FREE badge (L459). All six verified used — envelope/phone_contact are embedded in the CONTACT section, so they ship too (not just the four in the earlier count). Preserve the legacy graceful behavior: missing icon file → skip the embed, never crash (`_icon` returns None / `_embed_icon` no-ops, L20-23 + L158-168); the gift badge has an explicit green-pill fallback (L458-475). Units: legacy is mm (FPDF2 `unit="mm"` L193); pdfkit's default unit differs → convert at implementation (verify against pdfkit docs then — unverified here). Location justification: `public/` per the `public/fonts/` precedent (server-side `fs.readFileSync`, `runtime: "nodejs"`; D1 standalone-output note); migration task L207 permits copying legacy static assets as new files. Icons are non-sensitive brand assets (legacy served them publicly from Flask `static/`).
- API: `generateReceiptBuffer(orderData: ReceiptData): Promise<Buffer>` — failures surfaced, no silent fallback (ADR-0002); routes set the attachment headers (AC-4/18).
- Location: `src/server/receipt/receipt.ts` (PD-3 APPROVED — ADR-0002).

### My Orders UI — per DESIGN.md S11 L266-271 + U4 L153-157
Testable detail lives in AC-6/23. Flow: order card → **Cancel Order** → `userOtpModal` (U4 copy: ₹50 fee, 2-3 working days) → send-otp → OTP input + **Resend** → verify → refresh; cancelled orders remain visible with the ❌ badge (L157).

> **SUPERSEDED — Dec-19 design details (wrong tree; kept for history).** Subsections below are from the stale plan. Specifically wrong/out-of-scope: SSE Event Format + Redis Pub/Sub Channel (channel `orders:sse` is WRONG — C4: ADR-0003/contract L295 say `orders:events`; SSE is M13 scope) and Cache Key Conventions (admin caching is M10/M12). Receipt PDF Structure / Tracker Dots / Cancel Flow content is superseded by the three subsections above (re-verified against this repo's legacy files).

### Receipt PDF Structure
Ported from `legacy-fresh-picks/generate_receipt.py`:
- A4 portrait, single page (auto page-break if items overflow)
- Fonts: DejaVuSans (regular + bold), embedded via pdfkit `addFont()`
- Brand header: `#007acc` blue, "Fresh Picks" bold, "ORDER RECEIPT" label
- Order chip: border box with order_id
- Store info: address, GSTIN, FSSAI, phone, email
- Bill To / Delivery Slot / Status section (3-column layout)
- Status badge: green for delivered, orange for others
- Contact section: phone (📞), email (✉), address (4 lines)
- Delivery partner box: 🛵 icon, name + phone
- Items table: #, ITEM, RATE, QTY, AMOUNT columns
- Free items: "🎁 FREE" badge (green), rate as "₹0.00/kg"
- Non-free items: "₹X.XX/kg" rate
- Total section: subtotal, delivery FREE, total paid
- Footer: thank you message, receipt ID, generated date

### Order Status Tracker Dots (UI)
3-step visual tracker on each order card:
1. Circle filled: Order Placed
2. Circle filled: Out for Delivery
3. Circle filled: Delivered
Active step highlighted with brand accent color. Completed steps green. Unreached steps grey outline.

### Cancel Flow
1. User clicks "Cancel Order" → modal opens with ₹50 cancellation fee notice
2. User enters email → `POST /api/orders/{id}/cancel/send-otp` sends 6-digit OTP
3. Modal shows OTP input field
4. User enters OTP → `POST /api/orders/{id}/cancel/verify` validates, cancels order, restores stock
5. Success: order status updates to "Cancelled", UI refreshes

### SSE Event Format
```
event: order
id: 12345
data: {"order_id":"ORD0001","status":"Out for Delivery","total":"1250.00","slot":"Morning","timestamp":"2026-12-19T10:30:00Z"}

```

### Redis Pub/Sub Channel
- Channel name: `orders:sse`
- Publish trigger: status change (PATCH status, DELETE order, cancel verify)
- Message format: JSON string with `{ order_id, status, timestamp }`
- SSE route subscribes on connect, unsubscribes on disconnect

### Cache Key Conventions
- Active orders: `cache:admin:active_orders:{admin_id}` — 30s TTL
- Analytics: `cache:admin:analytics:*` — invalidated on status change
- Pattern for cache clear: `*` (all keys)

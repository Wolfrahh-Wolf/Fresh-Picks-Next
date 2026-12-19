# Module 8: Checkout + Payments (Razorpay)

Status: in-progress
Class: complex
Risk: high

## Goal
Implement the complete checkout and payment flow: Razorpay order creation, payment verification with signature validation, webhook handler, atomic order creation with stock decrement, freebie injection, delivery boy assignment, and cart page checkout UI.

## Constraints
- Branch: `feat/checkout` — create from `main`.
- Session pattern: `fp_session` cookie, decoded via `parseSession()` from `@/lib/session`. User ID is `subject_id`.
- Redis: `@/lib/redis` — pending-checkout key `cart:checkout_pending:{userId}`, 15-min TTL, carries `{slot, razorpay_order_id, created_at, amount_paise}`. Use `SETNX` with `EX` seconds. Re-POST overwrites.
- DB: `@/db` — postgres.js raw queries. Tables: `orders` (soft-deletable, UNIQUE `razorpay_payment_id`), `order_items` (FK CASCADE), `cart_items`, `free_items`, `delivery_boys`.
- CartService: `@/lib/cart` — `getCartItems(userId)` returns `{status, total, items, freebie}`. `getPaidTotal(items)` returns sum of non-free item_total.
- Legacy reference: `legacy-fresh-picks/app/main_routes.py:1351–1650` (checkout + webhook). Read-only.
- All money in paise internally (`* 100` for Razorpay). ₹500 minimum order. Freebie at ₹500 tiers.
- One writer per file. One logical commit per subtask.
- Test stub must be impossible to enable in production (guarded by `NODE_ENV === "test"` only).
- Production: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` must be set. Fail fast.
- No secrets in code/tests/logs — use `.env` variables only.
- `npm run typecheck` → 0 errors. `npm run lint` → 0 errors.

## Assumptions
- The `razorpay` npm package (v2.9.8) needs to be added to `package.json`.
- `FREEBIE_TRIGGER_AMOUNT` env var is in rupees (default 500). Freebie tiers = `floor(paid_total_in_rupees / 500)`. Each tier grants `free_qty_g` grams per `free_items` row.
- `MINIMUM_ORDER_AMOUNT` env var is in rupees (default 100). Needs to be added to config validation.
- CSP in `next.config.ts` already includes `checkout.razorpay.com` and `api.razorpay.com`. Need to add `*.razorpay.com` to `script-src` as well for the Razorpay JS SDK iframe.
- The legacy freebie injection grants curry leaves and coriander leaves (VF1001, VF1002) at 50g each per tier, capped by `free_items.stock_g`.

## Plan

### Step 1: Add Razorpay SDK dependency
- Add `"razorpay": "2.9.8"` to `package.json` dependencies.
- Add `@types/razorpay` if available, or use `// @ts-expect-error` with type declarations.

### Step 2: Razorpay wrapper + test stub
- `src/lib/razorpay.ts`:
  - Fail-fast if production keys are missing.
  - `createOrder(amount_paise, receipt, notes)`: wraps `rzp_client.client.order.create()`.
  - `verifySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)`: HMAC-SHA256 of `order_id|payment_id` with key secret. Returns `boolean`.
  - `verifyWebhookSignature(rawBody, signature)`: HMAC-SHA256 of raw body with webhook secret. Returns `boolean`.
  - `fetchOrder(orderId)`: wraps `rzp_client.client.order.fetch()`.
  - `if (process.env.NODE_ENV === "test") use stub; else use real SDK`.

- `src/lib/razorpay-stub.ts`:
  - Mock `createOrder()`: returns `{ id: "test_order_" + Date.now(), amount, currency: "INR", receipt }`.
  - Mock `verifySignature()`: always returns `true` for test order IDs.
  - Mock `verifyWebhookSignature()`: always returns `true`.
  - Mock `fetchOrder()`: returns `{ id, amount, currency: "INR", status: "created" }`.

### Step 3: `POST /api/checkout/razorpay-order`
- Session required → 401 if missing.
- Validate `delivery_slot` → 400 if invalid.
- Fetch cart total → 400 if below MINIMUM_ORDER_AMOUNT.
- Create Razorpay order → 502 if API fails.
- Write pending-checkout Redis key → `SETNX` with 15-min TTL. Overwrite if already exists.
- Return 200 `{status: "SUCCESS", razorpay_order_id, amount, currency: "INR", key_id, slot}`.

### Step 4: `POST /api/checkout/verify`
- Session required → 401 if missing.
- Validate all 3 fields → 400 if incomplete.
- Check pending-checkout Redis key → 400 if expired.
- Timing-safe order ID comparison → 400 if mismatch.
- Verify Razorpay signature → 400 if invalid.
- Idempotency: check `orders.razorpay_payment_id` → 200 with existing order if found.
- Cross-check Razorpay order amount vs Redis amount → 400 mismatch (±1 paise tolerance).
- Slot validation from Redis key → 400 if missing.
- Cart rows check → 400 if empty.
- **Single Postgres transaction:**
  1. Compute `paid_total` from cart.
  2. Freebie injection: `tiers = floor(paid_total / FREEBIE_TRIGGER_AMOUNT)`. Each `free_items` row contributes `tiers × free_qty_g` capped by `stock_g`.
  3. Least-recently-assigned active delivery boy.
  4. Next order ID: `ORD####` max scan + 1.
  5. Atomic stock decrement: `UPDATE products SET stock_g = stock_g - qty WHERE veg_id = id AND stock_g >= qty`. 0 rows → 409.
  6. Insert `orders` + `order_items` (cart + freebie).
  7. Delete cart items.
  8. Delete pending-checkout Redis key.
- Return 200 with order details.

### Step 5: `POST /api/webhook/razorpay`
- No session auth — HMAC-verified.
- Read raw body, verify `X-Razorpay-Signature` → 400 if invalid/malformed.
- `payment.succeeded`: look up order by `razorpay_payment_id`. If not found, reconstruct from pending Redis key. Ack all events with 200.
- `payment.failed`: if order exists and `Order Placed` → cancel + restore stock.

### Step 6: Update cart page with checkout flow
- Add steps 2–5 UI: delivery slot selection, review order, Razorpay checkout, confirmation screen.
- Client-side: call `razorpay-order` API, initialize Razorpay checkout, verify on success.

### Step 7: Add checkout UI CSS styles
- Delivery slot card styles, checkout spinner, confirmation page styles.

### Step 8: Update config and env
- Add `MINIMUM_ORDER_AMOUNT` to config validation.
- Update `.env.example` if needed.

### Step 9: Typecheck + lint
- Run `npm run typecheck` and `npm run lint`. Fix any errors.

## Files in scope
- `src/lib/razorpay.ts` — Razorpay SDK wrapper
- `src/lib/razorpay-stub.ts` — test-only stub
- `src/app/api/checkout/razorpay-order/route.ts` — POST
- `src/app/api/checkout/verify/route.ts` — POST
- `src/app/api/webhook/razorpay/route.ts` — POST
- `src/app/cart/page.tsx` — add checkout flow UI (steps 2-5)
- `src/css/dark-theme.css` — checkout UI styles
- `next.config.ts` — CSP Razorpay domains (review)
- `src/lib/config.ts` — add MINIMUM_ORDER_AMOUNT
- `package.json` — add razorpay dependency
- `src/app/cart/components/CartSummary.tsx` — change link to inline checkout

## Acceptance criteria
1. `POST /api/checkout/razorpay-order` creates Razorpay order, writes Redis pending key, returns correct payload
2. `POST /api/checkout/verify` validates signature, cross-checks amount, creates order atomically, handles idempotency
3. Atomic stock decrement with 409 on conflict (no oversell)
4. Freebie injection based on tiers × free_qty_g, capped by stock
5. Webhook HMAC-verified, payment.succeeded reconstructs from pending key, payment.failed handles both subcases
6. Pending-checkout Redis key: 15-min TTL, powers cart 409 lock
7. CSP includes Razorpay domains (`*.razorpay.com`, `checkout.razorpay.com` in both `connect-src` and `script-src`)
8. Test-only stub impossible to enable in production (`NODE_ENV === "test"` guard)
9. `npm run typecheck` → 0 errors
10. `npm run lint` → 0 errors

## Context summary
<To be filled as work progresses>

## Evidence
- <To be filled>

## What failed
<None yet>

## Failure reason
<None yet>

## Fix attempts
<None yet>

## Review findings
| Severity | Source | Finding | Status |
|---|---|---|---|

## Security audit
Required: yes

## Documentation sync
| File | Result |
|---|---|

## Handoff notes
<None yet>

## Next step
Create `feat/checkout` branch and delegate to implementer.

## Decisions and approvals
- Freebie trigger: `FREEBIE_TRIGGER_AMOUNT` is in rupees (default 500). Legacy used 500.0 rupees.
- Freebie items: VF1001 (Curry Leaves) and VF1002 (Coriander Leaves), 50g each per tier, capped by stock.
- Razorpay SDK: v2.9.8 (planned in TECH-STACK, not yet installed).
- Webhook signature: use manual HMAC-SHA256 (hex digest) since Node SDK's `verify_webhook_signature` expects string body.
- Order ID format: `ORD####` (4-digit zero-padded), max-scan + 1, never reused.

## Open questions
- None.

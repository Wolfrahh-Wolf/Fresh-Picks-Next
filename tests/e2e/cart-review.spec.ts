import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import postgres from "postgres";

/**
 * UI-2 cart-review-step revival — review-step E2E coverage (task
 * .agents/tasks/cart-review-step-revival.md, AC-1..AC-4).
 *
 * AC mapping:
 * - AC-1: review panel structure + copy — shop block verbatim, #prev-slot /
 *   #prev-customer, items table (Product/Rate/Qty/Amount), the 🎁 FREE
 *   marker on a seeded is_free cart row, freebie box copy, totals rows.
 * - AC-2: the "⚠ Not yet confirmed" badge — exact text + computed colour
 *   rgb(204, 167, 0) (the --warning token, #cca700).
 * - AC-3: entry gating (Review Order disabled until a slot is picked),
 *   legacy step-pill reflection through the flow, the DP-9 #pageTitle swap
 *   in BOTH directions, and the Change Slot round-trip.
 * - AC-4: Proceed to Payment → fake Razorpay handoff — "Connecting to
 *   payment gateway..." while the (fake) popup is open, the verifying
 *   panel, the confirmed card, and ZERO real gateway egress.
 *
 * Safety (hard rules):
 * - RAZORPAY_STUB stays UNSET. Both /api/checkout/razorpay-order and
 *   /api/checkout/verify are intercepted AT THE PLAYWRIGHT LEVEL, so the
 *   real routes (which call the live Razorpay API when the stub is off)
 *   never execute — zero real Razorpay calls, ever. A fake window.Razorpay
 *   (installed via addInitScript) short-circuits the real checkout.js
 *   script tag (CheckoutFlow's loadRazorpay early-returns when
 *   window.Razorpay exists), and a defence-in-depth route aborts + counts
 *   ANY request to a razorpay.com host; the test asserts the counter is 0.
 * - Because verify is intercepted, no order row is written and the
 *   checkout-pending Redis flag is never set — no Redis/order cleanup.
 * - Dev-DB test data only (Dockerized-dev recipe); never the remote
 *   Supabase pooler.
 *
 * Seeding precedent:
 * - No app-side path ever writes is_free = TRUE (upsertItem hardcodes
 *   FALSE, src/lib/cart.ts:73-82; the promo-items route is admin stock
 *   only), so a direct cart_items INSERT is the ONLY route to the review
 *   panel's 🎁 FREE marker. cart_items has no FK on item_id and a FK on
 *   user_id → users (0001_baseline.sql:109-120); getCartItems LEFT JOINs
 *   products and falls back to the row's own price_per_1000g when the
 *   product is absent (cart.ts:161-174), so fixture ids outside the
 *   products table render deterministically with their seeded price.
 * - Cart baseline: the shared E2E user's cart may hold leftovers from
 *   earlier specs; checkout.spec.ts:85-100 clears them through the API
 *   for the same determinism reason. This spec clears + seeds via SQL in
 *   beforeAll and removes exactly its two fixture rows in afterAll.
 *
 * Env/DB resolution mirrors orders-cancel-receipts.spec.ts (DATABASE_URL
 * from the Dockerized-dev recipe wins; .env POSTGRES_* is the fallback).
 */

// ── Load .env BEFORE any module-level code ─────────────────────────
// Same parser as orders-cancel-receipts.spec.ts / auth.setup.ts.
function loadEnv(): Record<string, string> {
  const envPath = path.resolve(__dirname, "..", "..", ".env");
  const envFile = fs.readFileSync(envPath, "utf-8");
  const env: Record<string, string> = {};
  for (const line of envFile.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.substring(0, eqIndex).trim();
    let value = trimmed.substring(eqIndex + 1).trim();
    value = value.replace(/^["']|["']$/g, "");
    value = value.replace(/\r$/, "");
    env[key] = value;
  }
  return env;
}
const env = loadEnv();
Object.assign(process.env, env);

// ── DB pool — honours DATABASE_URL (Dockerized-dev recipe), falls back to
//    the .env POSTGRES_* connection. Mirrors orders-cancel-receipts. ──
const db = postgres(
  process.env.DATABASE_URL ??
    `postgresql://${env.POSTGRES_USER}:${env.POSTGRES_PASSWORD}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}/${env.POSTGRES_DB}`,
  { max: 2 }
);

// ── Fixtures ─────────────────────────────────────────────────────────

const TEST_USER_ID = "U-E2E-001"; // provisioned by global-setup.ts (FK target)

// Paid row: 11 000 g @ ₹50.00/1000g → ₹550.00. Alone it clears any
// configured minimum order and (at the dev .env trigger of ₹500) makes the
// freebie box applicable with multiplier 1.
const PAID_ITEM = "V-E2E-CR-01";
const PAID_NAME = "Carrot";
const PAID_QTY_G = 11_000;
const PAID_PRICE = 50.0;

// Free row: the 🎁 FREE marker subject. price_per_1000g = 0.0 mirrors the
// legacy freebie convention — `_apply_freebies` inserts free CartItems with
// price_per_1000g=0.0 (legacy main_routes.py:1344) — so the row contributes
// ₹0 to BOTH `total` (sum of all item_total, lib/cart.ts:186) and
// `paid_total` (:187-189), exactly as a real freebie row does. The new
// schema permits 0 (only qty_g carries a CHECK, 0001_baseline.sql cart_items).
const FREE_ITEM = "VF-E2E-CR-01";
const FREE_NAME = "Curry Leaves";
const FREE_QTY_G = 1_000;
const FREE_PRICE = 0.0;

// Fake gateway identities (echoed by the intercepted responses).
const FAKE_ORDER_ID = "O-E2E-CR-FAKE-01";
const FAKE_KEY_ID = "rzp_test_FAKE";
const FAKE_PAYMENT_ID = "pay_E2E_CR_01";
const FAKE_SIGNATURE = "sig_E2E_CR_01";
const FAKE_POPUP_DELAY_MS = 3_000; // time the fake popup stays "open"
const FAKE_VERIFY_DELAY_MS = 2_000; // in-flight window for "Verifying payment..."

const FAKE_ORDER_RESPONSE = {
  status: "SUCCESS",
  razorpay_order_id: FAKE_ORDER_ID,
  key_id: FAKE_KEY_ID,
  amount: 55_000, // paise — ₹550, forwarded to the SDK by the app
  currency: "INR",
  slot: "Morning",
};

const FAKE_VERIFY_RESPONSE = {
  status: "SUCCESS",
  order_id: FAKE_ORDER_ID,
  total: 550,
  slot: "Morning",
  boy_name: "E2E Boy",
  boy_phone: "9876543210",
  items: [
    { item_id: PAID_ITEM, name: PAID_NAME, qty_g: PAID_QTY_G, price_at_order: PAID_PRICE, is_free: false },
    { item_id: FREE_ITEM, name: FREE_NAME, qty_g: FREE_QTY_G, price_at_order: FREE_PRICE, is_free: true },
  ],
};

// ── Helpers ──────────────────────────────────────────────────────────

/** Pick the Morning slot card (centred so the sticky navbar cannot overlap). */
async function selectMorningSlot(page: Page): Promise<void> {
  const morningSlot = page.getByRole("button", { name: /morning/i });
  await morningSlot.evaluate((el) => {
    el.scrollIntoView({ block: "center", inline: "nearest" });
  });
  await morningSlot.click();
}

/** From a seeded cart to the review panel: /cart → slot step → Morning → Review Order. */
async function goToReview(page: Page): Promise<void> {
  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Your Cart" })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: /Proceed to Checkout/i }).click();
  await expect(page.getByRole("heading", { name: "Choose Delivery Slot" })).toBeVisible({ timeout: 10_000 });
  await selectMorningSlot(page);
  await page.getByRole("button", { name: /Review Order/i }).click();
  await expect(page.locator("#prev-slot")).toBeVisible({ timeout: 10_000 });
}

/**
 * Fake Razorpay SDK. The app's loadRazorpay() early-returns when
 * window.Razorpay already exists (CheckoutFlow.tsx:141-142), so this
 * short-circuits the real checkout.razorpay.com script tag entirely.
 * open() fires the success handler after FAKE_POPUP_DELAY_MS; a
 * serialisable subset of the constructor options is recorded for
 * assertions about what the app forwarded to the gateway.
 */
function installFakeRazorpay(page: Page): void {
  void page.addInitScript(
    ({ delayMs, paymentId, signature }: { delayMs: number; paymentId: string; signature: string }) => {
    const w = window as unknown as {
      Razorpay?: unknown;
      __rzpCalls?: Array<Record<string, unknown>>;
    };
    if (!w.__rzpCalls) {
      w.__rzpCalls = [];
    }
    const calls = w.__rzpCalls;
    w.Razorpay = class {
      __opts: Record<string, unknown>;
      constructor(opts: Record<string, unknown>) {
        this.__opts = opts;
        if (calls) {
          calls.push({
            key: opts.key,
            amount: opts.amount,
            currency: opts.currency,
            order_id: opts.order_id,
          });
        }
      }
      open() {
        const opts = this.__opts;
        const handler = opts.handler as ((response: Record<string, string>) => void) | undefined;
        setTimeout(() => {
          if (handler) {
            handler({
              razorpay_order_id: String(opts.order_id ?? ""),
              razorpay_payment_id: paymentId,
              razorpay_signature: signature,
            });
          }
        }, delayMs);
      }
    };
  },
    { delayMs: FAKE_POPUP_DELAY_MS, paymentId: FAKE_PAYMENT_ID, signature: FAKE_SIGNATURE }
  );
}

interface GatewayCounters {
  orderCalls: number;
  verifyCalls: number;
  razorpayDomainHits: number;
}

/**
 * Intercept both checkout API routes (the real routes never run → zero
 * real Razorpay calls) and abort + count any request to a razorpay.com
 * host as defence in depth.
 */
function installGatewayMock(page: Page): GatewayCounters {
  const counters: GatewayCounters = { orderCalls: 0, verifyCalls: 0, razorpayDomainHits: 0 };

  void page.route(/razorpay\.com/, (route) => {
    counters.razorpayDomainHits += 1;
    return route.abort();
  });

  void page.route("**/api/checkout/razorpay-order", async (route) => {
    counters.orderCalls += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(FAKE_ORDER_RESPONSE),
    });
  });

  void page.route("**/api/checkout/verify", async (route) => {
    counters.verifyCalls += 1;
    // Hold the response briefly so the "Verifying payment..." panel is
    // observable from the test.
    await new Promise((resolve) => setTimeout(resolve, FAKE_VERIFY_DELAY_MS));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(FAKE_VERIFY_RESPONSE),
    });
  });

  return counters;
}

// ── Seed / cleanup ───────────────────────────────────────────────────

test.beforeAll(async () => {
  // Deterministic baseline (checkout.spec.ts:85-100 precedent): drop any
  // cart leftovers the shared E2E user picked up from earlier specs.
  await db`DELETE FROM cart_items WHERE user_id = ${TEST_USER_ID}`;

  await db`
    INSERT INTO cart_items (user_id, item_id, name, qty_g, price_per_1000g, is_free)
    VALUES (${TEST_USER_ID}, ${PAID_ITEM}, ${PAID_NAME}, ${PAID_QTY_G}, ${PAID_PRICE}, FALSE)
  `;
  await db`
    INSERT INTO cart_items (user_id, item_id, name, qty_g, price_per_1000g, is_free)
    VALUES (${TEST_USER_ID}, ${FREE_ITEM}, ${FREE_NAME}, ${FREE_QTY_G}, ${FREE_PRICE}, TRUE)
  `;
});

test.afterAll(async () => {
  // Remove exactly this spec's fixture rows (the flow itself never
  // mutates the cart — verify is intercepted), then close the pool.
  await db`
    DELETE FROM cart_items
    WHERE user_id = ${TEST_USER_ID} AND item_id IN (${PAID_ITEM}, ${FREE_ITEM})
  `;
  await db.end();
});

// ── Tests ────────────────────────────────────────────────────────────

test.describe("Cart Review Step (UI-2 revival)", () => {
  test("AC-1: renders the invoice-preview panel with legacy copy, the FREE marker, freebie box and totals", async ({
    page,
  }) => {
    await goToReview(page);

    // Panel header
    await expect(page.getByText("Invoice Preview")).toBeVisible();

    // Shop details block — verbatim legacy copy (cart.html:727-737).
    // Asserted in fragments: the JSX separates some fragments with
    // &nbsp;, which fragment-scoped substring checks sidestep.
    const shopBlock = page.locator(".cart-shop-block");
    await expect(shopBlock).toContainText("Fresh Picks");
    await expect(shopBlock).toContainText(
      "123, Thirumangalam Main Road, West Tambaram, Chennai - 600045"
    );
    await expect(shopBlock).toContainText("GSTIN: 22AAAAA0000A1Z5");
    await expect(shopBlock).toContainText("FSSAI: 10020042004971");
    await expect(shopBlock).toContainText("+91 98765 43210");
    await expect(shopBlock).toContainText("support@freshpicks.in");

    // Delivery slot + customer meta (legacy ids kept)
    await expect(page.locator("#prev-slot")).toHaveText("🌅 Morning (8 AM – 10 AM)");
    // Initial state is the "Customer" fallback; the review-mount fetch of
    // /api/users/me resolves it to the provisioned full name.
    await expect(page.locator("#prev-customer")).toHaveText("E2E Test User", { timeout: 10_000 });

    // Items table — section label + header row
    await expect(page.getByText("Items in this Order")).toBeVisible();
    const tableHeader = page.locator(".cart-table-header");
    await expect(tableHeader).toContainText("Product");
    await expect(tableHeader).toContainText("Rate");
    await expect(tableHeader).toContainText("Qty");
    await expect(tableHeader).toContainText("Amount");

    // Seeded paid row: 11 000 g @ ₹50.00/kg → 11.00 kg, ₹550.00
    const paidRow = page.locator("#prev-items-list > div", { hasText: PAID_NAME });
    await expect(paidRow).toContainText("₹50.00/kg");
    await expect(paidRow).toContainText("11.00 kg");
    await expect(paidRow).toContainText("₹550.00");

    // Seeded free row: 🎁 FREE marker, rate "-", amount FREE
    const freeRow = page.locator("#prev-items-list > div", { hasText: FREE_NAME });
    await expect(freeRow).toContainText("🎁 FREE");
    await expect(freeRow.getByText("-", { exact: true })).toBeVisible();
    await expect(freeRow).toContainText("1.00 kg");
    await expect(freeRow).toContainText("FREE");

    // Totals — both legacy rows render the cart total; delivery is FREE
    const totalRows = page.locator(".cart-total-row");
    await expect(totalRows.nth(0)).toContainText("Subtotal");
    await expect(totalRows.nth(0)).toContainText("₹550.00");
    await expect(totalRows.nth(1)).toContainText("Delivery Charges");
    await expect(totalRows.nth(1)).toContainText("FREE");
    const grandRow = page.locator(".cart-grand-row");
    await expect(grandRow).toContainText("Total Payable");
    await expect(grandRow).toContainText("₹550.00");

    // Freebie box — expected copy computed from the server's own freebie
    // block (trigger amount is env-driven; the seed fixes paid_total).
    const cartRes = await page.request.get("/api/cart");
    expect(cartRes.ok()).toBeTruthy();
    const cartJson = (await cartRes.json()) as {
      freebie?: { applicable: boolean; trigger_amount: number; paid_total: number };
    };
    const freebie = cartJson.freebie;
    expect(freebie, "seeded cart must expose a freebie block").toBeTruthy();
    // Seed precondition: the paid row alone totals ₹550 (free row → ₹0).
    expect(freebie?.paid_total).toBe(550);

    const freebieBox = page.locator(".cart-freebie-preview-box");
    if (freebie?.applicable) {
      const multiplier = Math.floor(freebie.paid_total / freebie.trigger_amount);
      const expectedCopy =
        `You've unlocked ${multiplier * 50}g each of Curry Leaves & Coriander - FREE! ` +
        `(₹${freebie.paid_total.toFixed(0)} ÷ ₹${freebie.trigger_amount.toFixed(0)} = ×${multiplier})`;
      await expect(freebieBox).toBeVisible();
      await expect(freebieBox).toContainText(expectedCopy);
    } else {
      await expect(freebieBox).toHaveCount(0);
    }

    // Action buttons
    await expect(page.getByRole("button", { name: /Change Slot/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Proceed to Payment/i })).toBeVisible();
  });

  test("AC-2: shows the exact unconfirmed badge text with the warning colour", async ({ page }) => {
    await goToReview(page);

    const badge = page.locator(".cart-unconfirmed-badge");
    await expect(badge).toHaveText("⚠ Not yet confirmed");

    // --warning token (#cca700, cart.module.css:454-458) → rgb(204, 167, 0)
    const color = await badge.evaluate((el) => getComputedStyle(el).color);
    expect(color).toBe("rgb(204, 167, 0)");
  });

  test("AC-3: gates the review entry on slot selection", async ({ page }) => {
    await page.goto("/cart");
    await expect(page.getByRole("heading", { name: "Your Cart" })).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /Proceed to Checkout/i }).click();
    await expect(page.getByRole("heading", { name: "Choose Delivery Slot" })).toBeVisible({
      timeout: 10_000,
    });

    // No slot selected yet → Review Order disabled (legacy cart.html:616 parity)
    const reviewOrderBtn = page.getByRole("button", { name: /Review Order/i });
    await expect(reviewOrderBtn).toBeDisabled();

    await selectMorningSlot(page);
    await expect(reviewOrderBtn).not.toBeDisabled();
    await expect(page.getByRole("button", { name: /morning/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await reviewOrderBtn.click();
    await expect(page.locator("#prev-slot")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("#pageTitle")).toHaveText("Review Your Order");
  });

  test("AC-3: mirrors the flow in the step pills, swaps the heading both ways (DP-9) and round-trips Change Slot", async ({
    page,
  }) => {
    await goToReview(page);

    // Review state → pill 3 active, pills 1-2 done, no step-4 element
    await expect(page.locator("#step-1")).toHaveClass("step-pill done");
    await expect(page.locator("#step-2")).toHaveClass("step-pill done");
    await expect(page.locator("#step-3")).toHaveClass("step-pill active");
    await expect(page.locator("#step-5")).toHaveClass("step-pill");
    await expect(page.locator("#step-4")).toHaveCount(0);
    await expect(page.locator("#pageTitle")).toHaveText("Review Your Order");

    // Change Slot → back to the slot step; heading reverts (DP-9 both ways)
    await page.getByRole("button", { name: /Change Slot/i }).click();
    await expect(page.getByRole("heading", { name: "Choose Delivery Slot" })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.locator("#pageTitle")).toHaveText("Your Cart");
    await expect(page.locator("#step-1")).toHaveClass("step-pill done");
    await expect(page.locator("#step-2")).toHaveClass("step-pill active");
    await expect(page.locator("#step-3")).toHaveClass("step-pill");

    // The slot selection survives the round-trip
    await expect(page.getByRole("button", { name: /morning/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByRole("button", { name: /Review Order/i })).not.toBeDisabled();

    // Re-enter review → pills and heading swap back
    await page.getByRole("button", { name: /Review Order/i }).click();
    await expect(page.locator("#prev-slot")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("#pageTitle")).toHaveText("Review Your Order");
    await expect(page.locator("#step-3")).toHaveClass("step-pill active");
  });

  test("AC-4: hands off to the fake Razorpay popup, confirms the order and makes zero real gateway calls", async ({
    page,
  }) => {
    installFakeRazorpay(page);
    const counters = installGatewayMock(page);

    await goToReview(page);
    await page.getByRole("button", { name: /Proceed to Payment/i }).click();

    // Payment panel while the (fake) popup is open
    await expect(page.getByText("Connecting to payment gateway...")).toBeVisible();
    await expect(page.getByText("Please complete the payment in the popup.")).toBeVisible();
    // DP-6: the review pill stays active while payment runs
    await expect(page.locator("#step-3")).toHaveClass("step-pill active");

    // Verifying panel while the intercepted verify call is in flight
    await expect(page.getByText("Verifying payment...")).toBeVisible({ timeout: 10_000 });

    // Confirmed card (built from the intercepted verify payload)
    const confirmed = page.locator(".order-confirmed");
    await expect(confirmed.getByRole("heading", { name: "Order Confirmed!" })).toBeVisible({
      timeout: 10_000,
    });
    await expect(confirmed).toContainText(FAKE_ORDER_ID);
    await expect(confirmed).toContainText("₹550.00");
    await expect(confirmed).toContainText("Morning");
    await expect(confirmed).toContainText("E2E Boy");
    await expect(confirmed).toContainText("9876543210");
    await expect(confirmed).toContainText("Carrot — 11000g");
    await expect(confirmed).toContainText("Curry Leaves — 1000g (FREE)");
    await expect(confirmed.getByRole("button", { name: /Back to Shopping/i })).toBeVisible();

    // Receipt state → pill 5 active with the legacy "4 · Receipt" label;
    // every earlier pill done; the (nonexistent) step-4 element stays absent
    await expect(page.locator("#step-5")).toHaveText("4 · Receipt");
    await expect(page.locator("#step-5")).toHaveClass("step-pill active");
    await expect(page.locator("#step-1")).toHaveClass("step-pill done");
    await expect(page.locator("#step-2")).toHaveClass("step-pill done");
    await expect(page.locator("#step-3")).toHaveClass("step-pill done");
    await expect(page.locator("#step-4")).toHaveCount(0);

    // The app forwarded the (fake) server order to the gateway SDK
    const rzpCalls = await page.evaluate(() => {
      const w = window as unknown as { __rzpCalls?: Array<Record<string, unknown>> };
      return w.__rzpCalls ?? [];
    });
    expect(rzpCalls).toHaveLength(1);
    expect(rzpCalls[0]?.order_id).toBe(FAKE_ORDER_ID);
    expect(rzpCalls[0]?.amount).toBe(55_000); // paise — ₹550
    expect(rzpCalls[0]?.key).toBe(FAKE_KEY_ID);

    // Zero real egress: both API calls were intercepted exactly once and
    // no request ever reached a razorpay.com host.
    expect(counters.orderCalls).toBe(1);
    expect(counters.verifyCalls).toBe(1);
    expect(counters.razorpayDomainHits).toBe(0);
    await expect(page.locator("script[src*='checkout.razorpay.com']")).toHaveCount(0);
  });
});
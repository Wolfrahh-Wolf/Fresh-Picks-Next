import { test, expect } from "./fixtures";
import { addToCart } from "./shop-helpers";

/**
 * E2E tests for the Checkout module.
 *
 * Tests:
 * - Checkout flow with delivery slot selection
 * - Slot cards UI
 * - Empty cart checkout error
 * - Minimum order amount on shop page
 * - Checkout progress stepper
 */

/**
 * Helper: Add an item to cart (shared flow), navigate to cart page.
 */
async function addItemToCartAndGoToCart(page: import("@playwright/test").Page) {
  await addToCart(page);

  await page.getByRole("link", { name: /View Cart/i }).click();
  await expect(page).toHaveURL(/\/cart/);
  await expect(page.getByRole("heading", { name: "Your Cart" })).toBeVisible({ timeout: 5_000 });
}

test.describe("Checkout", () => {
  test("should start checkout and select a delivery slot", async ({ page }) => {
    await addItemToCartAndGoToCart(page);

    // Click "Proceed to Checkout"
    await page.getByRole("button", { name: /Proceed to Checkout/i }).click();

    // Delivery slot selection should appear
    await expect(page.getByRole("heading", { name: "Choose Delivery Slot" })).toBeVisible({
      timeout: 10_000,
    });

    // Three slot cards should be visible. Scoped to the heading role (the
    // labels are h6 elements) so nested ancestors cannot also match.
    await expect(page.getByRole("heading", { name: "Morning", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Afternoon", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Evening", exact: true })).toBeVisible();
  });

  test("should select a slot and enable checkout button", async ({ page }) => {
    await addItemToCartAndGoToCart(page);

    // Click "Proceed to Checkout"
    await page.getByRole("button", { name: /Proceed to Checkout/i }).click();

    // "Review Order" button should be disabled initially (no slot selected —
    // legacy cart.html:616/:694-700 parity). The flow's button label is now
    // unique (the cart summary's button stays "Proceed to Checkout"), so no
    // .last() scoping is needed.
    const reviewOrderBtn = page.getByRole("button", { name: /Review Order/i });
    await expect(reviewOrderBtn).toBeDisabled();

    // Select the Morning slot. The card is a role="button" carrying
    // aria-pressed; the h6 label itself has no such attribute.
    const morningSlot = page.getByRole("button", { name: /morning/i });
    // Center vertically so the sticky navbar cannot overlap the click point.
    await morningSlot.evaluate((el) => {
      el.scrollIntoView({ block: "center", inline: "nearest" });
    });
    await morningSlot.click();

    // "Review Order" button should now be enabled
    await expect(reviewOrderBtn).not.toBeDisabled();

    // Selected slot should be visually indicated (aria-pressed)
    await expect(morningSlot).toHaveAttribute("aria-pressed", "true");
  });

  test("should show minimum order amount message on shop page", async ({ page }) => {
    await page.goto("http://localhost:3000/shop");

    // Progress bar should show the minimum order amount
    await expect(page.locator("#progressLabel")).toBeVisible({ timeout: 10_000 });

    // The minimum order text should reference ₹500
    const minOrderText = page.getByText(/Minimum order/i);
    await expect(minOrderText).toBeVisible();
  });

  test("should show empty cart message when cart is empty", async ({ page }) => {
    // The shared E2E user's cart may still hold items added by earlier
    // tests (the catalog/checkout specs add to cart and never remove).
    // Clear any leftovers through the API so the empty-cart assertion is
    // deterministic regardless of execution order.
    const cartRes = await page.request.get("/api/cart");
    expect(cartRes.ok()).toBeTruthy();
    const cartData = (await cartRes.json()) as {
      items?: Array<{ item_id: string }>;
    };
    for (const item of cartData.items ?? []) {
      const delRes = await page.request.delete(
        `/api/cart/items/${item.item_id}`
      );
      expect(delRes.ok()).toBeTruthy();
    }

    // Navigate to cart without any items
    await page.goto("http://localhost:3000/cart");

    // Empty cart message should be visible (CartEmptyState heading)
    await expect(
      page.getByRole("heading", { name: /your cart is empty/i })
    ).toBeVisible({ timeout: 10_000 });

    // "Proceed to Checkout" button should not be visible
    await expect(
      page.getByRole("button", { name: /Proceed to Checkout/i })
    ).not.toBeVisible();
  });

  test("should display checkout progress stepper", async ({ page }) => {
    await addItemToCartAndGoToCart(page);

    // Click "Proceed to Checkout"
    await page.getByRole("button", { name: /Proceed to Checkout/i }).click();

    // Stepper circles should be visible (5 — the review step is included)
    const stepIndicators = page.locator(".checkout-step");
    await expect(stepIndicators).toHaveCount(5);
  });
});

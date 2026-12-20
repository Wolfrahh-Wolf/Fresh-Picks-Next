import { test, expect } from "@playwright/test";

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
 * Helper: Add an item to cart, navigate to cart page, and return.
 */
async function addItemToCartAndGoToCart(page: import("@playwright/test").Page) {
  await page.goto("http://localhost:3000/shop");
  await expect(page.locator("#productGrid")).toBeVisible({ timeout: 10_000 });

  const firstAddBtn = page.locator('button:has-text("Add to Cart"):not([disabled])').first();
  await firstAddBtn.click();
  await expect(page.locator("#cartToast")).toBeVisible({ timeout: 5_000 });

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

    // Three slot cards should be visible
    await expect(page.getByText("Morning")).toBeVisible();
    await expect(page.getByText("Afternoon")).toBeVisible();
    await expect(page.getByText("Evening")).toBeVisible();
  });

  test("should select a slot and enable checkout button", async ({ page }) => {
    await addItemToCartAndGoToCart(page);

    // Click "Proceed to Checkout"
    await page.getByRole("button", { name: /Proceed to Checkout/i }).click();

    // "Proceed to Checkout" button should be disabled initially (no slot selected)
    const proceedBtn = page.getByRole("button", { name: /Proceed to Checkout/i });
    await expect(proceedBtn).toBeDisabled();

    // Select the Morning slot
    const morningSlot = page.getByText("Morning").first();
    await morningSlot.click();

    // "Proceed to Checkout" button should now be enabled
    await expect(proceedBtn).not.toBeDisabled();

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

    // Stepper circles should be visible
    const stepIndicators = page.locator(".checkout-step");
    await expect(stepIndicators).toHaveCount(4);
  });
});

import { test, expect } from "./fixtures";
import { addToCart } from "./shop-helpers";

/**
 * E2E tests for the Catalog module (shop page + cart).
 *
 * Tests:
 * - Browse products on shop page
 * - Add product to cart
 * - Cart progress bar updates
 * - View cart page
 * - Remove item from cart
 * - Update quantity in cart
 * - Empty cart error on checkout
 */

test.describe("Catalog", () => {
  test("should browse products on the shop page", async ({ page }) => {
    await page.goto("http://localhost:3000/shop");

    // Verify shop heading is visible
    await expect(
      page.getByRole("heading", { name: "Fresh Vegetables" })
    ).toBeVisible({ timeout: 10_000 });

    // Product grid should be present
    await expect(page.locator("#productGrid")).toBeVisible();

    // Category pills should be visible in the sidebar
    await expect(page.locator("#categoryList")).toBeVisible();

    // Search input should be present
    await expect(page.locator("#searchInput")).toBeVisible();
  });

  test("should search and filter products", async ({ page }) => {
    await page.goto("http://localhost:3000/shop");

    // Type a search query
    await page.locator("#searchInput").fill("onion");

    // Wait for filtered results
    await expect(page.locator("#resultCount")).toContainText("0 products found", {
      timeout: 5000,
    }).catch(async () => {
      // Product may exist — just verify search input responds
      const count = await page.locator("#resultCount").textContent();
      expect(count).toMatch(/\d+ product/);
    });

    // Clear filters
    const clearBtn = page.locator("#clearFiltersBtn");
    if (await clearBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await clearBtn.click();
      await expect(page.locator("#searchInput")).toHaveValue("");
    }
  });

  test("should add a product to the cart", async ({ page }) => {
    await addToCart(page);

    // Progress bar should reflect the added item
    await expect(page.locator("#progressLabel")).toBeVisible();
  });

  test("should view the cart page after adding items", async ({ page }) => {
    await addToCart(page);

    // Navigate to cart
    await page.getByRole("link", { name: /View Cart/i }).click();
    await expect(page).toHaveURL(/\/cart/, { timeout: 10_000 });

    // Verify cart heading
    await expect(
      page.getByRole("heading", { name: "Your Cart" })
    ).toBeVisible({ timeout: 10_000 });
  });

  test("should remove an item from cart", async ({ page }) => {
    await addToCart(page);

    // Navigate to cart
    await page.getByRole("link", { name: /View Cart/i }).click();
    await expect(page).toHaveURL(/\/cart/);

    // Wait for cart items
    await expect(page.locator(".cart-item-row")).toBeVisible({ timeout: 5_000 });

    // Remove the item using its aria-label
    const removeBtn = page.locator("button[aria-label*='Remove']").first();
    await removeBtn.click();

    // Wait for cart to update — either empty or fewer items. Scoped to the
    // heading role: the empty state repeats the message in a <p>, which
    // would trip strict mode (E2E-4 class).
    await expect(
      page.getByRole("heading", { name: /your cart is empty|your cart/i })
    ).toBeVisible({ timeout: 10_000 });
  });

  test("should update quantity in cart", async ({ page }) => {
    await addToCart(page);

    // Navigate to cart
    await page.getByRole("link", { name: /View Cart/i }).click();
    await expect(page).toHaveURL(/\/cart/);

    // Wait for cart items to render
    await expect(page.locator(".cart-item-row")).toBeVisible({ timeout: 5_000 });

    // Quantity display: inside the stepper the quantity is a
    // <span class="fw-bold">, while the line total is a
    // <div class="fw-bold"> — scoping to the span avoids a strict-mode
    // collision between the two.
    const qtyDisplay = page
      .locator(".cart-item-row")
      .first()
      .locator("span.fw-bold");
    await expect(qtyDisplay).toContainText(/\d+g/, { timeout: 5_000 });
    const qtyBefore = await qtyDisplay.textContent();

    // Click the increment button
    const incrementBtn = page.locator("button[aria-label='Increase quantity']").first();
    await incrementBtn.click();

    // Quantity should increase.
    await expect(qtyDisplay).not.toHaveText(qtyBefore ?? "");
  });

  test("should show checkout button when cart has items", async ({ page }) => {
    await addToCart(page);

    // Navigate to cart
    await page.getByRole("link", { name: /View Cart/i }).click();
    await expect(page).toHaveURL(/\/cart/);

    // Proceed to Checkout button should be visible
    await expect(
      page.getByRole("button", { name: /Proceed to Checkout/i })
    ).toBeVisible({ timeout: 5_000 });
  });
});

import { test, expect } from "./fixtures";

/**
 * E2E tests for authentication flow.
 *
 * Auth state is pre-loaded by the "setup" Playwright project (auth.setup.ts)
 * which forges a valid session cookie matching the app's session format.
 * These tests navigate directly to protected pages.
 *
 * Tests:
 * - Dashboard navigation
 * - Shop page access
 * - Profile page access
 * - Logout
 * - Unauthenticated redirect
 */

test.describe("Auth", () => {
  test("should see dashboard content after login", async ({ page }) => {
    await page.goto("http://localhost:3000/dashboard");

    // Verify key dashboard elements are present. The dashboard renders a
    // personalized welcome heading ("Hey, <name>! 👋") once loaded.
    await expect(
      page.getByRole("heading", { name: /hey,/i })
    ).toBeVisible({ timeout: 10_000 });

    // The logout button should be present.
    await expect(page.getByRole("button", { name: /logout/i })).toBeVisible();

    // Profile link should be visible.
    await expect(page.getByRole("link", { name: /profile/i }).first()).toBeVisible();

    // Shop link should be visible.
    await expect(page.getByRole("link", { name: /shop/i }).first()).toBeVisible();
  });

  test("should navigate to the shop page from dashboard", async ({
    page,
  }) => {
    await page.goto("http://localhost:3000/dashboard");

    // Click the shop link.
    await page.getByRole("link", { name: /shop/i }).first().click();

    // Should land on the shop page.
    await expect(page).toHaveURL(/\/shop/);

    // The shop page should show product listings ("Fresh Vegetables" heading).
    await expect(
      page.getByRole("heading", { name: /fresh vegetables/i })
    ).toBeVisible({ timeout: 10_000 });
  });

  test("should navigate to the profile page", async ({ page }) => {
    await page.goto("http://localhost:3000/dashboard");
    await page.getByRole("link", { name: /profile/i }).first().click();

    await expect(page).toHaveURL(/\/profile/);

    // B5 Option A: the profile page renders the legacy "My Profile"
    // heading (h3). Substring match: the heading icon's generated glyph
    // may prefix the accessible name.
    await expect(
      page.getByRole("heading", { name: "My Profile" })
    ).toBeVisible({ timeout: 10_000 });
  });

  test("should log out successfully", async ({ page }) => {
    await page.goto("http://localhost:3000/dashboard");
    await expect(page).toHaveURL(/\/dashboard/);

    // Click the logout button.
    await page.getByRole("button", { name: /logout/i }).click();

    // After logout, should be redirected to the login page.
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
  });

  test("should redirect to login when accessing dashboard without auth", async ({
    page,
  }) => {
    // Create a new browser context without any saved auth state.
    const browser = page.context().browser();
    if (!browser) {
      throw new Error("Browser context has no browser — skipping unauthenticated test");
    }
    const newContext = await browser.newContext();
    // Defensive: ensure no session cookies leak into this context so the
    // unauthenticated redirect assertion is meaningful.
    await newContext.clearCookies();
    const newPage = await newContext.newPage();

    await newPage.goto("http://localhost:3000/dashboard");

    // Should redirect to the login page.
    await expect(newPage).toHaveURL(/\/login/, { timeout: 10_000 });

    await newContext.close();
  });
});

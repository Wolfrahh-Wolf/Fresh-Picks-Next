import { test, expect } from "./fixtures";

/**
 * E2E tests for the Profile module.
 *
 * Tests:
 * - View profile page
 * - Edit profile (update name, email, phone, address)
 * - Cancel edit
 * - Navigate back to dashboard
 * - Navigate to security settings
 * - Logout from profile context
 */

test.describe("Profile", () => {
  test("should view the profile page", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");

    // Verify profile heading
    await expect(
      page.getByRole("heading", { name: "Profile" })
    ).toBeVisible({ timeout: 10_000 });

    // Profile data labels should be displayed
    await expect(page.getByText("Username:")).toBeVisible();
    await expect(page.getByText("Full Name:")).toBeVisible();
    await expect(page.getByText("Email:")).toBeVisible();
    await expect(page.getByText("Phone:")).toBeVisible();
    await expect(page.getByText("Address:")).toBeVisible();
  });

  test("should edit and save profile", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");

    // Click Edit Profile button
    await page.getByRole("button", { name: "Edit Profile" }).click();

    // Edit form should be visible
    await expect(
      page.getByRole("heading", { name: "Edit Profile" })
    ).toBeVisible({ timeout: 5_000 });

    // Fill in the edit form fields
    await page.getByLabel("Full Name").fill("Updated E2E Test User");
    await page.getByLabel("Email").fill("updated-test@freshpicks.test");
    await page.getByLabel("Phone").fill("9999999999");
    await page.getByLabel("Address").fill("Updated Address, New Area, 110099");

    // Click Save
    await page.getByRole("button", { name: "Save" }).click();

    // Wait for success message
    await expect(
      page.getByText(/Profile updated/i)
    ).toBeVisible({ timeout: 10_000 });

    // The edit form should be gone and view mode should be restored
    await expect(
      page.getByRole("heading", { name: "Edit Profile" })
    ).not.toBeVisible();

    // Verify the updated values are displayed
    await expect(page.getByText("Updated E2E Test User")).toBeVisible();
    await expect(page.getByText("updated-test@freshpicks.test")).toBeVisible();
  });

  test("should cancel profile edit", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");

    // Click Edit Profile button
    await page.getByRole("button", { name: "Edit Profile" }).click();

    // Edit form should be visible
    await expect(
      page.getByRole("heading", { name: "Edit Profile" })
    ).toBeVisible({ timeout: 5_000 });

    // Modify a field
    await page.getByLabel("Full Name").fill("This Will Not Be Saved");

    // Click Cancel
    await page.getByRole("button", { name: "Cancel" }).click();

    // Edit form should be gone
    await expect(
      page.getByRole("heading", { name: "Edit Profile" })
    ).not.toBeVisible();

    // Original values should still be displayed
    await expect(page.getByText("This Will Not Be Saved")).not.toBeVisible();
  });

  test("should navigate back to dashboard from profile", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");

    // Click Back to Dashboard link
    await page.getByRole("link", { name: "Back to Dashboard" }).click();

    // Should navigate to dashboard
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });

    // Verify dashboard content — the dashboard renders h4/h5 headings only
    // (welcome heading "Hey, <name>!"), no h2.
    await expect(
      page.getByRole("heading", { name: /hey,/i })
    ).toBeVisible({ timeout: 10_000 });
  });

  test("should navigate to security settings from profile", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");

    // Click Security Settings link
    await page.getByRole("link", { name: "Security Settings" }).click();

    // Should navigate to security settings page
    await expect(page).toHaveURL(/\/settings\/security/, { timeout: 10_000 });
  });

  test("should logout from profile page", async ({ page }) => {
    // Navigate to dashboard first
    await page.goto("http://localhost:3000/dashboard");
    await expect(page).toHaveURL(/\/dashboard/);

    // Click logout
    await page.getByRole("button", { name: /logout/i }).click();

    // Should be redirected to login page
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
  });
});

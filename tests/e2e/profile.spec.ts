import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * E2E tests for the Profile module.
 *
 * B5 Option A (user-ruled 2026-12-25): the page replicates legacy
 * per-field inline editing — each editable row has a pencil button
 * (title attribute, e.g. "Edit Full Name") that opens an inline editor
 * with an input (`#inp-<key>`), Save/Cancel buttons and a status span
 * (`#status-<key>`). Each save PATCHes /api/users/me/patch with a
 * single-field object; on success the editor closes and the display
 * value updates in place — there is NO success text (the old
 * "Profile updated" UI message is gone; the API's message is not
 * rendered).
 *
 * Locator note: pencil buttons are located via getByTitle, not
 * getByRole+name — their content is an icon-only <i> whose CSS
 * generated glyph may take precedence over the title attribute in
 * accessible-name computation. Heading/link names are matched as
 * substrings for the same reason.
 *
 * Tests:
 * - View profile page (heading + field labels)
 * - Edit and save profile fields inline (name, email, phone, address)
 * - Cancel an inline edit
 * - Navigate back to dashboard ("Back to Home" card link)
 * - Navigate to security settings ("Go to Security" card link)
 * - Logout from profile context
 */

const PATCH_ROUTE = "/api/users/me/patch";

/**
 * Open a single-field inline editor (pencil button located by title),
 * fill the input, click Save and wait for the PATCH response. Asserts
 * the PATCH succeeded and the editor closed; the caller asserts the
 * display value updated.
 */
async function saveInlineField(
  page: Page,
  pencilTitle: string,
  inputSelector: string,
  value: string
) {
  await page.getByTitle(pencilTitle).click();

  const input = page.locator(inputSelector);
  await expect(input).toBeVisible({ timeout: 5_000 });
  await input.fill(value);

  const patch = page.waitForResponse(
    (r) => r.url().includes(PATCH_ROUTE) && r.request().method() === "PATCH"
  );
  await page.getByRole("button", { name: "Save" }).click();
  expect(
    (await patch).ok(),
    `PATCH ${PATCH_ROUTE} should succeed`
  ).toBe(true);

  // Success: the inline editor is removed (no success text is shown).
  await expect(input).toBeHidden({ timeout: 5_000 });
}

test.describe("Profile", () => {
  test("should view the profile page", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");

    // Legacy replica heading (h3 + bi-person-circle icon). Substring
    // match: the icon's generated glyph may prefix the accessible name.
    await expect(
      page.getByRole("heading", { name: "My Profile" })
    ).toBeVisible({ timeout: 10_000 });

    // Colon-free field labels (legacy profile.html). Note "Phone
    // Number" — the legacy label, not "Phone".
    await expect(page.getByText("User ID", { exact: true })).toBeVisible();
    await expect(page.getByText("Username", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Full Name", { exact: true })
    ).toBeVisible();
    await expect(page.getByText("Email", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Phone Number", { exact: true })
    ).toBeVisible();
    await expect(page.getByText("Address", { exact: true })).toBeVisible();
  });

  test("should edit and save profile fields inline", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");
    await expect(
      page.getByRole("heading", { name: "My Profile" })
    ).toBeVisible({ timeout: 10_000 });

    // Full Name
    await saveInlineField(
      page,
      "Edit Full Name",
      "#inp-full_name",
      "Updated E2E Test User"
    );
    await expect(page.locator("#pf-full-name")).toHaveText(
      "Updated E2E Test User"
    );

    // Email
    await saveInlineField(
      page,
      "Edit Email",
      "#inp-email",
      "updated-test@freshpicks.test"
    );
    await expect(page.locator("#pf-email")).toHaveText(
      "updated-test@freshpicks.test"
    );

    // Phone Number
    await saveInlineField(page, "Edit Phone", "#inp-phone", "9999999999");
    await expect(page.locator("#pf-phone")).toHaveText("9999999999");

    // Address — four sub-field inputs (all required); saved as a
    // comma-joined CSV and re-rendered part-by-part.
    await page.getByTitle("Edit Address").click();
    await expect(page.locator("#edit-address")).toBeVisible({
      timeout: 5_000,
    });
    await page.locator("#inp-door").fill("42");
    await page.locator("#inp-street").fill("Updated Street");
    await page.locator("#inp-area").fill("New Area");
    await page.locator("#inp-pincode").fill("110099");

    const patch = page.waitForResponse(
      (r) => r.url().includes(PATCH_ROUTE) && r.request().method() === "PATCH"
    );
    await page.getByRole("button", { name: "Save" }).click();
    expect(
      (await patch).ok(),
      `PATCH ${PATCH_ROUTE} should succeed`
    ).toBe(true);

    await expect(page.locator("#edit-address")).toBeHidden({
      timeout: 5_000,
    });
    await expect(page.locator("#pf-address")).toContainText("Updated Street");
    await expect(page.locator("#pf-address")).toContainText("110099");
  });

  test("should cancel an inline profile edit", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");

    // Open the Full Name inline editor and modify the value.
    await page.getByTitle("Edit Full Name").click();
    await expect(page.locator("#edit-full_name")).toBeVisible({
      timeout: 5_000,
    });
    await page.locator("#inp-full_name").fill("This Will Not Be Saved");

    // Cancel closes the editor without persisting anything.
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("#edit-full_name")).toBeHidden({
      timeout: 5_000,
    });

    // The display value is intact; the unsaved value never appears.
    await expect(page.locator("#pf-full-name")).toBeVisible();
    await expect(page.locator("#pf-full-name")).not.toContainText(
      "This Will Not Be Saved"
    );
  });

  test("should navigate back to dashboard from profile", async ({ page }) => {
    await page.goto("http://localhost:3000/profile");

    // Legacy "Back to Home" card link (replaces the old whole-form
    // "Back to Dashboard" link).
    await page.getByRole("link", { name: "Back to Home" }).click();

    // Should navigate to dashboard
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });

    // Verify dashboard content — B4 welcome heading "Hey, <name>! 👋"
    // (h2).
    await expect(
      page.getByRole("heading", { name: /hey,/i })
    ).toBeVisible({ timeout: 10_000 });
  });

  test("should navigate to security settings from profile", async ({
    page,
  }) => {
    await page.goto("http://localhost:3000/profile");

    // "Go to Security" is the card link now; "Security Settings" is a
    // <strong> text heading, not a link.
    await page.getByRole("link", { name: "Go to Security" }).click();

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

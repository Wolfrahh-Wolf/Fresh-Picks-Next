import { expect, type Page } from "@playwright/test";

/**
 * Shared Add-to-Cart flow for shop-page tests (catalog + checkout specs).
 *
 * Mirrors real user behavior on /shop:
 *
 * 1. Wait for the product grid.
 * 2. Category sections render collapsed by default (`.cat-grid-wrap` uses
 *    max-height: 0 + overflow: hidden), so product buttons inside them are
 *    clipped — Playwright still reports them "visible", but clicks are
 *    intercepted by the section header/grid wrapper. Expand the first
 *    section via its header (role="button", aria-expanded) and wait for the
 *    expanded state, exactly like a user opening a category.
 * 3. Scope the Add-to-Cart button to an expanded grid wrapper so the
 *    locator can never resolve to a clipped button in a collapsed section.
 * 4. The navbar is sticky (top: 0), so a minimally-scrolled button can end
 *    up underneath it and be intercepted. Scroll the target to the vertical
 *    center of the viewport for a deterministic clear view, then click with
 *    full actionability checks (no force).
 * 5. Wait for the cart toast.
 */
export async function addToCart(page: Page) {
  await page.goto("http://localhost:3000/shop");
  await expect(page.locator("#productGrid")).toBeVisible({ timeout: 10_000 });

  // Expand the first category section if it is collapsed.
  const header = page.locator(".cat-section-header").first();
  await expect(header).toBeVisible({ timeout: 5_000 });
  if ((await header.getAttribute("aria-expanded")) !== "true") {
    await header.click();
    await expect(header).toHaveAttribute("aria-expanded", "true");
  }

  // The section's grid wrapper enters the expanded state on toggle; the
  // max-height transition is handled by the click's stability checks.
  const gridId = await header.getAttribute("aria-controls");
  expect(
    gridId,
    "category header must reference its grid via aria-controls"
  ).toBeTruthy();
  await expect(page.locator(`#${gridId}`)).toHaveClass(/expanded/, {
    timeout: 5_000,
  });

  // Scope to a button inside an expanded grid — clipped buttons inside
  // collapsed sections can never receive the click.
  const addBtn = page
    .locator('.cat-grid-wrap.expanded button:has-text("Add to Cart"):not([disabled])')
    .first();
  await expect(addBtn).toBeVisible({ timeout: 5_000 });

  // Center vertically so the sticky navbar cannot overlap the click point.
  await addBtn.evaluate((el) => {
    el.scrollIntoView({ block: "center", inline: "nearest" });
  });

  await addBtn.click();

  // Wait for toast notification.
  await expect(page.locator("#cartToast")).toBeVisible({ timeout: 5_000 });
}
/* eslint-disable react-hooks/rules-of-hooks */
import { test as base, expect } from "@playwright/test";

/**
 * Shared E2E fixtures for all FreshPicks specs.
 *
 * RC-2 (E2E click stability): the app inherits `scroll-behavior: smooth`
 * from Bootstrap 5.3's `@media (prefers-reduced-motion: no-preference)`
 * `:root` rule. While the page animates, Playwright's click hit-testing
 * lands on different elements between retries, so Add-to-Cart clicks
 * never register. This fixture injects an inline `scroll-behavior: auto`
 * on `<html>` before any page script runs — an inline style overrides
 * the stylesheet rule without any app CSS changes.
 *
 * The init script runs on every document load; the inline style persists
 * across Next.js client-side navigations (the `<html>` element is not
 * replaced), so a single injection covers the whole test.
 */
export const test = base.extend({
  // Attach to the page before first navigation; covers every page the
  // test opens through the fixture.
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      const disableSmoothScroll = () => {
        if (document.documentElement) {
          document.documentElement.style.scrollBehavior = "auto";
        }
      };
      disableSmoothScroll();
      // Defensive: documentElement may not exist yet at document-start.
      if (!document.documentElement) {
        document.addEventListener("DOMContentLoaded", disableSmoothScroll, {
          once: true,
        });
      }
    });
    await use(page);
  },
});

export { expect };
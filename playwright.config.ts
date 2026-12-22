import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E configuration for FreshPicks.
 *
 * - Tests against a live dev server (webServer auto-start).
 * - Uses Playwright setup project to authenticate once and save state.
 * - Chromium-only (can be extended to Firefox/WebKit).
 * - 30s per-test timeout, 1 retry for flakiness.
 */

export default defineConfig({
  testDir: "./tests/e2e",

  // Folder for test artifacts (screenshots, videos, traces).
  outputDir: "test-results/e2e",

  // Seed/tear down the shared E2E test user once per run. Playwright
  // starts the top-level webServer below BEFORE globalSetup and stops it
  // AFTER globalTeardown, so the dev server is already up when global
  // setup runs. Both files resolve the DB like auth.setup.ts
  // (DATABASE_URL wins; .env POSTGRES_* fallback).
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",

  // Run tests in parallel; limit to 2 workers to keep resource usage low.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 1,

  // Retry once for flakiness.
  retries: process.env.CI ? 1 : 0,

  // Report to HTML on failure (useful for CI).
  reporter: process.env.CI
    ? [["html", { outputFolder: "test-results/e2e/html" }], ["list"]]
    : [["list"]],

  // Auto-start the dev server before running tests; shut it down after.
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
  },

  // Projects
  projects: [
    // Setup project: authenticates once, saves storage state.
    {
      name: "setup",
      testMatch: /.*\.setup\.ts/,
    },
    // Main testing project — uses saved auth state.
    {
      name: "chromium",
      // Per-test timeout is a project-level property (not a `use` option).
      timeout: 30_000,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: "http://localhost:3000",
        storageState: "tests/e2e/.auth/user.json",
        screenshot: "only-on-failure",
        trace: "retain-on-failure",
        video: "retain-on-failure",
      },
      dependencies: ["setup"],
    },
  ],
});

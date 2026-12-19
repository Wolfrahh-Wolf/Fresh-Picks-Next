import type { FullConfig } from "@playwright/test";
import pool from "../../src/db";

/**
 * Global teardown: runs ONCE after all E2E tests.
 * Cleans up the test user account created by global-setup.
 *
 * If teardown fails, the test user remains — no harm, it will be
 * reused on the next run.
 */

export default async function globalTeardown(_config: FullConfig) {
  const username = "e2e-test-user";

  try {
    await pool`DELETE FROM users WHERE username = ${username}`;
    console.log("[global-teardown] Test user removed:", username);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[global-teardown] Cleanup failed (non-fatal):", message);
  }
}

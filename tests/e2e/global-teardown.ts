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
  } finally {
    // Close the pool so the runner process can exit — postgres.js keeps
    // idle sockets ref'd otherwise (README: teardown/cleanup). DELETE
    // semantics unchanged; a FK-blocked delete (cart leftovers) still
    // lands in the catch above and leaves the user for the next run.
    await pool.end();
  }
}

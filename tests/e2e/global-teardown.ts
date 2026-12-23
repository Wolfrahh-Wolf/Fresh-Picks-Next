import type { FullConfig } from "@playwright/test";
import pool from "../../src/db";

/**
 * Global teardown: runs ONCE after all E2E tests.
 * Cleans up the test user account created by global-setup — FK-safe
 * (FU3 #12): children first, in dependency order
 *   cart_items → order_items → orders → users.
 *
 * Why: cart_items.user_id → users and order_items.order_id → orders are
 * ON DELETE no action. The old bare users-delete was FK-blocked by any
 * cart leftover (checkout specs add to cart and never remove), so the
 * test user + rows persisted in the dev DB between runs. Deleting the
 * children first makes the users-delete succeed; the order legs are
 * defensive (current specs never complete an order, but a future
 * checkout-to-order spec must not be able to wedge teardown).
 *
 * If teardown fails, the leftovers remain — non-fatal by design; the
 * next run's global-setup is idempotent (existing user is reused).
 */

export default async function globalTeardown(_config: FullConfig) {
  const username = "e2e-test-user";

  try {
    // Resolve the test user's id first so the child deletes can scope to
    // it. If the user is absent (already cleaned or never created), the
    // child deletes are skipped and the final users-delete is a no-op.
    const rows = await pool`SELECT user_id FROM users WHERE username = ${username}`;
    const userId = rows[0]?.user_id as string | undefined;

    if (userId) {
      await pool`DELETE FROM cart_items WHERE user_id = ${userId}`;
      await pool`
        DELETE FROM order_items
        WHERE order_id IN (
          SELECT order_id FROM orders WHERE user_id = ${userId}
        )
      `;
      await pool`DELETE FROM orders WHERE user_id = ${userId}`;
    }
    await pool`DELETE FROM users WHERE username = ${username}`;
    console.log("[global-teardown] Test user removed (FK-safe):", username);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[global-teardown] Cleanup failed (non-fatal):", message);
  } finally {
    // Close the pool so the runner process can exit — postgres.js keeps
    // idle sockets ref'd otherwise (README: teardown/cleanup).
    await pool.end();
  }
}

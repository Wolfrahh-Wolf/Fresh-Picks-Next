/**
 * CartService — raw-SQL cart queries (postgres.js).
 *
 * Subtask A1: getCartItems     — fetch a user's cart with live prices, totals, freebie eligibility
 * Subtask A2: upsertItem       — INSERT or UPDATE quantity (ON CONFLICT)
 * Subtask A3: updateItemQty    — UPDATE qty_g; fail if item not in cart
 * Subtask A4: removeItem       — DELETE item; fail if item not in cart
 * Subtask A5: isCheckoutPending— check Redis key for pending checkout flag
 * Subtask A6: getPaidTotal     — sum of non-free item_total
 */

import pool from "@/db";

// ── Types ───────────────────────────────────────────────────────────────────

export interface CartItem {
  item_id: string;
  name: string;
  qty_g: number;
  price_per_1000g: number;
  is_free: boolean;
  item_total: number;
}

interface FreebieStatus {
  applicable: boolean;
  trigger_amount: number;
  paid_total: number;
}

type GetCartItemsResult =
  | { status: "SUCCESS"; total: number; items: CartItem[]; freebie: FreebieStatus }
  | { status: "ERROR"; message: string };

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Round a monetary value to 2 decimal places. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// ── Service ─────────────────────────────────────────────────────────────────

const FREEBIE_TRIGGER_AMOUNT = Number(process.env.FREEBIE_TRIGGER_AMOUNT) || 50000;

export class CartService {
  /**
   * Fetch a user's cart items with live product prices.
   *
   * - item_total = round2(qty_g / 1000 × live_price)
   * - total = sum of all item_total
   * - paid_total = sum of non-free item_total
   * - freebie block = { applicable, trigger_amount, paid_total }
   */
  // ── A2: Upsert cart item ─────────────────────────────────────────────

  /**
   * INSERT a cart item or UPDATE its quantity if it already exists.
   * Throws if the product does not exist in the products table.
   */
  async upsertItem(userId: string, itemId: string, qtyG: number): Promise<void> {
    // Verify product exists first
    const productRow = await pool`SELECT veg_id FROM products WHERE veg_id = ${itemId}`;
    if (productRow.length === 0) {
      throw new Error(`Product not found: ${itemId}`);
    }

    // is_free is written explicitly: the live dev database was created
    // without the column DEFAULT that src/db/schema.ts and
    // migrations/0001_baseline.sql define (`DEFAULT FALSE`), so relying on
    // the default would violate the NOT NULL constraint (SQLSTATE 23502).
    // Cart rows added by a user are never free at insert time.
    await pool`
      INSERT INTO cart_items (item_id, user_id, name, qty_g, price_per_1000g, is_free)
      SELECT p.veg_id, ${userId}, p.name, ${qtyG}, p.price_per_1000g, FALSE
      FROM products p
      WHERE p.veg_id = ${itemId}
      ON CONFLICT (user_id, item_id) DO UPDATE SET
        qty_g = EXCLUDED.qty_g,
        name = EXCLUDED.name,
        price_per_1000g = EXCLUDED.price_per_1000g
    `;
  }

  // ── A3: Update item quantity ─────────────────────────────────────────

  /**
   * Update qty_g for an existing cart item.
   * Throws if the item is not in the user's cart.
   */
  async updateItemQty(userId: string, itemId: string, qtyG: number): Promise<void> {
    const result = await pool`
      UPDATE cart_items SET qty_g = ${qtyG}
      WHERE user_id = ${userId} AND item_id = ${itemId}
    `;

    const count = (result as unknown as { count: number }).count;
    if (count === 0) {
      throw new Error(`Item ${itemId} not found in cart for user ${userId}`);
    }
  }

  // ── A4: Remove cart item ─────────────────────────────────────────────

  /**
   * Remove an item from the user's cart.
   * Throws if the item is not in the cart.
   */
  async removeItem(userId: string, itemId: string): Promise<void> {
    const result = await pool`
      DELETE FROM cart_items WHERE user_id = ${userId} AND item_id = ${itemId}
    `;

    const count = (result as unknown as { count: number }).count;
    if (count === 0) {
      throw new Error(`Item ${itemId} not found in cart for user ${userId}`);
    }
  }

  // ── A5: Check pending checkout flag ──────────────────────────────────

  /**
   * Returns true if a checkout is pending for this user (Redis key exists).
   * Fail open: returns false if Redis is unavailable.
   */
  async isCheckoutPending(userId: string): Promise<boolean> {
    try {
      const redisModule = await import("@/lib/redis");
      await redisModule.ensureConnected();
      const redisClient = redisModule.default;
      const key = `cart:checkout_pending:${userId}`;
      const result = await redisClient.get(key);
      return result !== null;
    } catch {
      // Fail open — Redis down means cart remains usable
      return false;
    }
  }

  // ── A6: Paid total helper ────────────────────────────────────────────

  /**
   * Return the sum of item_total for non-free items only.
   */
  getPaidTotal(items: CartItem[]): number {
    return round2(
      items.filter((item) => !item.is_free).reduce((sum, item) => sum + item.item_total, 0),
    );
  }

  /**
   * Fetch a user's cart items with live product prices.
   *
   * - item_total = round2(qty_g / 1000 × live_price)
   * - total = sum of all item_total
   * - paid_total = sum of non-free item_total
   * - freebie block = { applicable, trigger_amount, paid_total }
   */
  async getCartItems(userId: string): Promise<GetCartItemsResult> {
    try {
      const rows = await pool`
        SELECT
          ci.item_id, ci.name, ci.qty_g, ci.price_per_1000g, ci.is_free,
          p.price_per_1000g AS live_price
        FROM cart_items ci
        LEFT JOIN products p ON ci.item_id = p.veg_id
        WHERE ci.user_id = ${userId}
        ORDER BY ci.name
      `;

      const items: CartItem[] = rows.map((row: Record<string, unknown>) => {
        const qty_g = Number(row.qty_g);
        const live_price = Number(row.live_price ?? row.price_per_1000g ?? 0);
        const item_total = round2(qty_g / 1000 * live_price);

        return {
          item_id: String(row.item_id),
          name: String(row.name),
          qty_g,
          price_per_1000g: Number(row.price_per_1000g),
          is_free: Boolean(row.is_free),
          item_total,
        };
      });

      const total = round2(items.reduce((sum, it) => sum + it.item_total, 0));
      const paid_total = round2(
        items.filter((it) => !it.is_free).reduce((sum, it) => sum + it.item_total, 0)
      );

      const freebie: FreebieStatus = {
        applicable: paid_total >= FREEBIE_TRIGGER_AMOUNT,
        trigger_amount: FREEBIE_TRIGGER_AMOUNT,
        paid_total,
      };

      return { status: "SUCCESS", total, items, freebie };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error fetching cart";
      return { status: "ERROR", message };
    }
  }
}

// ── Singleton ────────────────────────────────────────────────────────────────

export const cartService = new CartService();
export default cartService;

/**
 * CartService — raw-SQL cart queries (postgres.js).
 *
 * Subtask A1: getCartItems — fetch a user's cart with live product prices,
 * compute totals, and report freebie eligibility.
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

/**
 * Cancel-order service (Module 9 — T014/FR-021).
 *
 * Guards shared by the cancel send-otp and verify routes (plan Steps 2-3):
 * load the order with its items, enforce ownership (N1) and the
 * Order-Placed-only guard. Business logic lives here so it is testable
 * without HTTP (ADR-0002 `src/server/` convention; PD-3).
 *
 * Skeleton lands in Step 1. Step 3 adds the transactional cancel + stock
 * restore on top of these guards — T014 requires the verify route to
 * RE-CHECK status + ownership at verify time, which this loader provides.
 */

import pool from "@/db";

// ── Types ───────────────────────────────────────────────────────────────────

/** Session roles allowed to start a cancellation (contract L397). */
export type CancelRole = "user" | "admin";

export interface CancelOrderRow {
  order_id: string;
  user_id: string;
  status: string;
}

export interface CancelOrderItem {
  item_id: string;
  name: string;
  qty_g: number;
  price_at_order: number;
  is_free: boolean;
}

/**
 * Guard outcome: the success payload, or an HTTP failure for the route to
 * map to a JSON error response (status + message are contract-exact).
 */
export type CancelGuardResult<T> =
  | { ok: true; data: T }
  | { ok: false; httpStatus: 400 | 403 | 404; message: string };

// ── Guards ──────────────────────────────────────────────────────────────────

/**
 * Load an order (with its items) for the cancel flow, applying the shared
 * guards in fail-closed order:
 *
 * 1. unknown or soft-deleted order      → 404 "Order not found"
 * 2. user role on a foreign order (N1)  → 403 "Order does not belong to this user"
 * 3. status not "Order Placed"          → 400 "Only Order Placed orders can be cancelled"
 *
 * Ownership is checked BEFORE the status guard so a foreign caller cannot
 * probe another user's order state (legacy checked status first —
 * main_routes.py L1745-1752; the new app fails closed, AC-2 ordering).
 * Admins may act on any order — an admin cancelling on the customer's
 * behalf; the OTP recipient handling is the send-otp route's job
 * (contract L397).
 */
export async function loadCancelableOrder(
  orderId: string,
  role: CancelRole,
  userId: string
): Promise<
  CancelGuardResult<{ order: CancelOrderRow; items: CancelOrderItem[] }>
> {
  const orderRows = await pool`
    SELECT order_id, user_id, status
    FROM orders
    WHERE order_id = ${orderId} AND deleted_at IS NULL
  `;

  const first = orderRows[0];
  if (!first) {
    return { ok: false, httpStatus: 404, message: "Order not found" };
  }

  const order: CancelOrderRow = {
    order_id: String(first.order_id),
    user_id: String(first.user_id),
    status: String(first.status),
  };

  if (role === "user" && order.user_id !== userId) {
    return {
      ok: false,
      httpStatus: 403,
      message: "Order does not belong to this user",
    };
  }

  if (order.status !== "Order Placed") {
    return {
      ok: false,
      httpStatus: 400,
      message: "Only Order Placed orders can be cancelled",
    };
  }

  const itemRows = await pool`
    SELECT item_id, name, qty_g, price_at_order, is_free
    FROM order_items
    WHERE order_id = ${orderId}
    ORDER BY id ASC
  `;

  const items: CancelOrderItem[] = itemRows.map((row) => ({
    item_id: String(row.item_id),
    name: String(row.name),
    qty_g: Number(row.qty_g),
    price_at_order: Number(row.price_at_order),
    is_free: Boolean(row.is_free),
  }));

  return { ok: true, data: { order, items } };
}

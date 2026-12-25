/**
 * Receipt service (Module 9 — plan Step 5).
 *
 * Shared loader for the receipt download (GET) and receipt-email (POST)
 * routes: loads the order with its user, delivery boy and line items and
 * assembles the `ReceiptData` the PDF library consumes (legacy
 * `_load_receipt_data` parity — main_routes.py L496-532).
 *
 * Guards follow the cancel-service fail-closed ordering (cancel-service.ts
 * L45-58): unknown-or-soft-deleted 404 BEFORE the ownership 403, so a
 * foreign caller cannot probe other users' order state.  The legacy
 * receipt routes checked ownership AFTER building the PDF (the email route)
 * or not at all (the download route — the N1 IDOR, contract L423); the new
 * app enforces ownership for role=user on both endpoints (contract
 * L419/L427).
 *
 * Business logic lives here so it is testable without HTTP (ADR-0002
 * `src/server/` convention; PD-3).
 */

import pool from "@/db";
import type { ReceiptData } from "./receipt";

// ── Types ───────────────────────────────────────────────────────────────────

/** Session roles allowed to view a receipt (contract L419: owner-or-admin). */
export type ReceiptRole = "user" | "admin";

/**
 * Guard outcome: the success payload, or an HTTP failure for the route to
 * map to a JSON error response (status + message are contract-exact).
 */
export type ReceiptGuardResult<T> =
  | { ok: true; data: T }
  | { ok: false; httpStatus: 403 | 404; message: string };

// ── Helpers ─────────────────────────────────────────────────────────────────

const pad2 = (n: number): string => String(n).padStart(2, "0");

/**
 * Legacy rendered `order.timestamp.strftime("%Y-%m-%d %H:%M:%S")` (L527).
 * The legacy column was naive server-local time; this schema stores
 * timestamptz in UTC (DB.md — ISO-8601 UTC), so the same instant is
 * rendered in UTC — consistent with the `created_at` ISO-8601 UTC the
 * orders list API exposes (orders route L114).
 */
function formatLegacyTimestamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-` +
    `${pad2(date.getUTCDate())} ` +
    `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:` +
    `${pad2(date.getUTCSeconds())}`
  );
}

// ── Loader ──────────────────────────────────────────────────────────────────

/**
 * Load the order's receipt data, applying the shared guards in fail-closed
 * order:
 *
 * 1. unknown or soft-deleted order  → 404 "Order not found"
 * 2. user role on a foreign order   → 403 "Order does not belong to this
 *    user" (closes the legacy N1 IDOR — contract L419/L423)
 *
 * Admins may view any order.  A missing user row is unreachable under the
 * orders→users FK and fails closed with a thrown error (route 500),
 * mirroring legacy L501-503 and the send-otp "Admin account not found"
 * precedent.  Delivery boy defaults are legacy parity (L505-511):
 * "Unknown" / "N/A" when unassigned or the boy row is missing.
 */
export async function loadReceiptData(
  orderId: string,
  role: ReceiptRole,
  userId: string
): Promise<ReceiptGuardResult<{ receiptData: ReceiptData }>> {
  const orderRows = await pool`
    SELECT order_id, user_id, total_amount, delivery_slot,
           delivery_boy_id, status, created_at
    FROM orders
    WHERE order_id = ${orderId} AND deleted_at IS NULL
  `;

  const first = orderRows[0];
  if (!first) {
    return { ok: false, httpStatus: 404, message: "Order not found" };
  }

  const orderUserId = String(first.user_id);

  if (role === "user" && orderUserId !== userId) {
    return {
      ok: false,
      httpStatus: 403,
      message: "Order does not belong to this user",
    };
  }

  // ── Customer record (legacy L501-503) ────────────────────────────────────
  const userRows = await pool`
    SELECT full_name, phone, email, address
    FROM users
    WHERE user_id = ${orderUserId}
  `;

  const user = userRows[0];
  if (!user) {
    // Unreachable under the orders→users FK; fail closed (route 500).
    throw new Error("User not found");
  }

  // ── Delivery boy (legacy L505-511) ───────────────────────────────────────
  let boyName = "Unknown";
  let boyPhone = "N/A";
  if (first.delivery_boy_id !== null && first.delivery_boy_id !== undefined) {
    const boyRows = await pool`
      SELECT name, phone
      FROM delivery_boys
      WHERE boy_id = ${String(first.delivery_boy_id)}
    `;
    const boy = boyRows[0];
    if (boy) {
      boyName = String(boy.name);
      boyPhone = String(boy.phone);
    }
  }

  // ── Line items → legacy items_string (L513-516) ──────────────────────────
  // "item_id:name:qty_g:price_at_order:.2f" rows joined with ",".  The
  // receipt library re-parses this exact shape (parseItems legacy parity);
  // names containing ":" are not escaped — legacy behaviour, preserved.
  const itemRows = await pool`
    SELECT item_id, name, qty_g, price_at_order
    FROM order_items
    WHERE order_id = ${orderId}
    ORDER BY id ASC
  `;

  const itemsString = itemRows
    .map(
      (row) =>
        `${String(row.item_id)}:${String(row.name)}:${Number(row.qty_g)}:` +
        `${Number(row.price_at_order).toFixed(2)}`
    )
    .join(",");

  const createdAt =
    first.created_at instanceof Date
      ? first.created_at
      : new Date(String(first.created_at));

  const receiptData: ReceiptData = {
    order_id: String(first.order_id),
    user_id: orderUserId,
    full_name: String(user.full_name),
    user_phone: String(user.phone),
    user_email: String(user.email),
    address: String(user.address),
    slot: String(first.delivery_slot),
    status: String(first.status),
    timestamp: formatLegacyTimestamp(createdAt),
    boy_name: boyName,
    boy_phone: boyPhone,
    total: Number(first.total_amount),
    items_string: itemsString,
  };

  return { ok: true, data: { receiptData } };
}
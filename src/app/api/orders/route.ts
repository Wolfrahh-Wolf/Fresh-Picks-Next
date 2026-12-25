/**
 * GET /api/orders
 *
 * The logged-in customer's own orders — owner-only (N1: the query is always
 * filtered to the session's user_id), newest first, with nested line items.
 * Soft-deleted orders never appear.
 *
 * Logged-out requests never reach this handler: src/proxy.ts protects
 * /api/orders and answers 401 JSON there (PD-6/C7 — the contract's 401 wins
 * over the legacy 200+ERROR quirk, main_routes.py L1629-1630). The 401s
 * below are defence-in-depth for direct invocation.
 *
 * Response shapes: Order.to_dict / OrderItem.to_dict (legacy main_routes.py
 * L164-174, L192-199) with `timestamp` renamed `created_at` (DB.md —
 * ISO-8601 UTC; API-CONTRACTS L314-320).
 */

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";
import pool from "@/db";

interface OrderItemPayload {
  item_id: string;
  name: string;
  qty_g: number;
  price_at_order: number;
  is_free: boolean;
}

interface OrderPayload {
  order_id: string;
  user_id: string;
  total_amount: number;
  delivery_slot: string;
  delivery_boy_id: string | null;
  status: string;
  created_at: string;
  items: OrderItemPayload[];
}

export async function GET(): Promise<NextResponse> {
  // ── Session auth (checkout/verify route L44-70 pattern) ────────────────
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get("fp_session")?.value;

  if (!sessionToken) {
    return NextResponse.json(
      { status: "ERROR", message: "Unauthorized" },
      { status: 401 }
    );
  }

  const parsed = await parseSession(sessionToken);
  if (!parsed.valid || !parsed.payload?.subject_id) {
    return NextResponse.json(
      { status: "ERROR", message: "Unauthorized" },
      { status: 401 }
    );
  }

  // FU3: per-request session_version re-check (ADR-0004) — parseSession
  // alone does NOT validate the version; a bumped/stale cookie is rejected
  // here before any data is read.
  if (!(await isSessionPayloadCurrent(parsed.payload))) {
    return NextResponse.json(
      { status: "ERROR", message: "Session expired. Please log in again." },
      { status: 401 }
    );
  }

  const userId = parsed.payload.subject_id;

  try {
    // Owner-only (N1) + soft-deleted excluded. LEFT JOIN mirrors legacy's
    // joinedload(Order.items) in one round trip; ORDER BY created_at DESC =
    // newest first (contract L315/L320).
    const rows = await pool`
      SELECT o.order_id, o.user_id, o.total_amount, o.delivery_slot,
             o.delivery_boy_id, o.status, o.created_at,
             i.item_id, i.name, i.qty_g, i.price_at_order, i.is_free
      FROM orders o
      LEFT JOIN order_items i ON i.order_id = o.order_id
      WHERE o.user_id = ${userId} AND o.deleted_at IS NULL
      ORDER BY o.created_at DESC, i.id ASC
    `;

    // Group the joined rows into orders with nested items, preserving the
    // newest-first order in which orders were first seen.
    const orders: OrderPayload[] = [];
    const byId = new Map<string, OrderPayload>();

    for (const row of rows) {
      const orderId = String(row.order_id);
      let order = byId.get(orderId);

      if (!order) {
        const createdAt =
          row.created_at instanceof Date
            ? row.created_at
            : new Date(String(row.created_at));

        order = {
          order_id: orderId,
          user_id: String(row.user_id),
          total_amount: Number(row.total_amount),
          delivery_slot: String(row.delivery_slot),
          delivery_boy_id:
            row.delivery_boy_id === null || row.delivery_boy_id === undefined
              ? null
              : String(row.delivery_boy_id),
          status: String(row.status),
          created_at: createdAt.toISOString(),
          items: [],
        };
        byId.set(orderId, order);
        orders.push(order);
      }

      // LEFT JOIN yields a null item row for orders with no items.
      if (row.item_id !== null && row.item_id !== undefined) {
        order.items.push({
          item_id: String(row.item_id),
          name: String(row.name),
          qty_g: Number(row.qty_g),
          price_at_order: Number(row.price_at_order),
          is_free: Boolean(row.is_free),
        });
      }
    }

    return NextResponse.json({ status: "SUCCESS", orders });
  } catch (err) {
    console.error(
      "GET /api/orders error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

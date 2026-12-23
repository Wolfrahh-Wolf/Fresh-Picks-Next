/**
 * POST /api/checkout/verify
 *
 * Verifies Razorpay payment, atomically creates the order (with freebie
 * injection, stock decrement, delivery boy assignment) and clears the
 * cart. All DB operations run in a single transaction.
 */

import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";
import { cartService } from "@/lib/cart";
import redis, { ensureConnected } from "@/lib/redis";
import { verifySignature, fetchOrder } from "@/lib/razorpay";
import { nextOrderId, isOrderPkViolation } from "@/lib/ids";
import pool from "@/db";

const VALID_SLOTS = ["Morning", "Afternoon", "Evening"];

interface PendingCheckout {
  slot: string;
  razorpay_order_id: string;
  amount_paise: number;
  created_at: string;
}

interface CartItemRow {
  item_id: string;
  name: string;
  qty_g: number;
  price_per_1000g: number;
  is_free: boolean;
}

interface DeliveryBoyRow {
  boy_id: string;
  name: string;
  phone: string;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  // ── Session auth ────────────────────────────────────────────────────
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

  // FU3 commit 2b: per-request session_version check (ADR-0004) — a
  // bumped/stale cookie is rejected here, before any payment verification.
  if (!(await isSessionPayloadCurrent(parsed.payload))) {
    return NextResponse.json(
      { status: "ERROR", message: "Session expired. Please log in again." },
      { status: 401 }
    );
  }

  const userId = parsed.payload.subject_id;

  // ── Parse body ──────────────────────────────────────────────────────
  let data: Record<string, unknown>;
  try {
    data = await req.json();
  } catch {
    return NextResponse.json(
      { status: "ERROR", message: "Invalid request body" },
      { status: 400 }
    );
  }

  const razorpayOrderId = String(data.razorpay_order_id ?? "").trim();
  const razorpayPaymentId = String(data.razorpay_payment_id ?? "").trim();
  const razorpaySignature = String(data.razorpay_signature ?? "").trim();

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return NextResponse.json(
      { status: "ERROR", message: "Incomplete payment response" },
      { status: 400 }
    );
  }

  // ── Check pending-checkout Redis key ────────────────────────────────
  const redisKey = `cart:checkout_pending:${userId}`;
  let pending: PendingCheckout;

  try {
    await ensureConnected();
    const raw = await redis.get(redisKey);
    if (!raw) {
      return NextResponse.json(
        { status: "ERROR", message: "Checkout session expired. Please start over." },
        { status: 400 }
      );
    }
    pending = JSON.parse(raw) as PendingCheckout;
  } catch {
    return NextResponse.json(
      { status: "ERROR", message: "Checkout session expired. Please start over." },
      { status: 400 }
    );
  }

  // ── Timing-safe order ID comparison ─────────────────────────────────
  const pendingOrderId = pending.razorpay_order_id;
  if (
    razorpayOrderId.length !== pendingOrderId.length ||
    !crypto.timingSafeEqual(
      Buffer.from(razorpayOrderId),
      Buffer.from(pendingOrderId)
    )
  ) {
    try {
      await ensureConnected();
      await redis.del(redisKey);
    } catch {
      /* best effort */
    }

    return NextResponse.json(
      { status: "ERROR", message: "Order ID mismatch - possible replay attempt" },
      { status: 400 }
    );
  }

  // ── Verify Razorpay signature ───────────────────────────────────────
  const isValid = await verifySignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
  if (!isValid) {
    return NextResponse.json(
      { status: "ERROR", message: "Payment verification failed - invalid signature" },
      { status: 400 }
    );
  }

  // ── Idempotency: check if payment already linked ────────────────────
  const existingOrderResult = await pool`
    SELECT o.order_id, o.total_amount, o.delivery_slot,
           o.delivery_boy_id, b.name AS boy_name, b.phone AS boy_phone
    FROM orders o
    LEFT JOIN delivery_boys b ON o.delivery_boy_id = b.boy_id
    WHERE o.razorpay_payment_id = ${razorpayPaymentId}
      AND o.deleted_at IS NULL
    LIMIT 1
  `;

  if (existingOrderResult.length > 0) {
    const row = existingOrderResult[0] as Record<string, unknown>;
    const itemsResult = await pool`
      SELECT item_id, name, qty_g, price_at_order, is_free
      FROM order_items
      WHERE order_id = ${String(row.order_id)}
      ORDER BY id
    `;

    return NextResponse.json({
      status: "SUCCESS",
      order_id: String(row.order_id),
      total: Number(row.total_amount),
      slot: String(row.delivery_slot),
      boy_name: String(row.boy_name ?? "Unknown"),
      boy_phone: String(row.boy_phone ?? "N/A"),
      items: itemsResult.map((it: Record<string, unknown>) => ({
        item_id: String(it.item_id),
        name: String(it.name),
        qty_g: Number(it.qty_g),
        price_at_order: Number(it.price_at_order),
        is_free: Boolean(it.is_free),
      })),
    });
  }

  // ── Cross-check Razorpay order amount ───────────────────────────────
  const expectedAmount = pending.amount_paise;

  try {
    const razorpayOrder = await fetchOrder(razorpayOrderId);
    const razorpayAmount = razorpayOrder.amount;
    if (Math.abs(razorpayAmount - expectedAmount) > 0) {
      try {
        await ensureConnected();
        await redis.del(redisKey);
      } catch {
        /* best effort */
      }
      return NextResponse.json(
        { status: "ERROR", message: "Payment amount mismatch. Please contact support." },
        { status: 400 }
      );
    }
  } catch {
    // Cross-check skipped — log and continue
    console.error('[Verify] Amount cross-check skipped: Razorpay API unavailable');
  }

  // ── Slot validation ─────────────────────────────────────────────────
  const slot = pending.slot;
  if (!VALID_SLOTS.includes(slot)) {
    return NextResponse.json(
      { status: "ERROR", message: "Session slot missing" },
      { status: 400 }
    );
  }

  // ── Fetch cart rows ─────────────────────────────────────────────────
  const cartResult = await cartService.getCartItems(userId);

  if (cartResult.status === "ERROR") {
    return NextResponse.json(
      { status: "ERROR", message: cartResult.message },
      { status: 400 }
    );
  }

  if (cartResult.items.length === 0) {
    return NextResponse.json(
      { status: "ERROR", message: "Cart is empty" },
      { status: 400 }
    );
  }

  const cartItems: CartItemRow[] = cartResult.items.map((it) => ({
    item_id: String(it.item_id),
    name: String(it.name),
    qty_g: Number(it.qty_g),
    price_per_1000g: Number(it.price_per_1000g),
    is_free: Boolean(it.is_free),
  }));

  const paidTotal = cartService.getPaidTotal(cartResult.items);

  // ── Single Postgres transaction with retry-once on the PK race ──────
  // Order id allocation lives in src/lib/ids (nextOrderId) and runs INSIDE
  // each transaction attempt (DB.md:243 — max-scan + 1 in the same
  // transaction as the INSERT; soft-deleted rows stay visible so ORD####
  // is never reused, DB.md:118). DB.md:243 retry semantics: on an
  // orders_pkey conflict retry ONCE, re-allocating in the retried
  // transaction (never silently reuse a collided id); a second conflict —
  // or any non-PK unique violation, e.g. uq_orders_razorpay_payment_id
  // (payment idempotency, DB.md:125), which re-allocation cannot fix —
  // surfaces via the handler's error path.
  const MAX_ATTEMPTS = 2;

  let orderResult: {
    orderId: string;
    total: number;
    boyName: string;
    boyPhone: string;
  } | null = null;

  try {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      orderResult = await pool.begin(async (tx) => {
        // 1. Freebie injection
        const freebieTriggerAmount = Number(process.env.FREEBIE_TRIGGER_AMOUNT) || 500;
        const tiers = Math.floor(paidTotal / freebieTriggerAmount);
        const freebieItems: Array<{
          item_id: string;
          name: string;
          qty_g: number;
          price_at_order: number;
          is_free: boolean;
        }> = [];

        if (tiers > 0) {
          const freeRows = await tx`SELECT vf_id, name, free_qty_g, stock_g FROM free_items`;

          for (const fr of freeRows) {
            const freeQty = (Number(fr.free_qty_g) || 0) * tiers;
            const stockCap = Number(fr.stock_g) || 0;
            const actualQty = Math.min(freeQty, stockCap);
            if (actualQty > 0) {
              freebieItems.push({
                item_id: String(fr.vf_id),
                name: String(fr.name),
                qty_g: actualQty,
                price_at_order: 0,
                is_free: true,
              });
              // Decrement freebie stock
              await tx`
                UPDATE free_items
                SET stock_g = stock_g - ${actualQty}
                WHERE vf_id = ${String(fr.vf_id)} AND stock_g >= ${actualQty}
              `;
            }
          }
        }

        // 2. Delivery boy assignment
        let deliveryBoyId: string | null = null;

        const boys = await tx`
          SELECT boy_id, name, phone
          FROM delivery_boys
          WHERE is_active = true
          ORDER BY COALESCE(last_assigned, '1970-01-01') ASC
          LIMIT 1
        ` as DeliveryBoyRow[];

        if (boys.length > 0) {
          const chosen = boys[0];
          deliveryBoyId = String(chosen.boy_id);
          await tx`
            UPDATE delivery_boys
            SET last_assigned = now()
            WHERE boy_id = ${chosen.boy_id}
          `;
        }

        // 3. Allocate order_id INSIDE this transaction (DB.md:243 max-scan;
        // src/lib/ids nextOrderId — numeric max over ALL retained rows
        // including soft-deleted, so ORD#### is never reused, DB.md:118).
        const orderId = await nextOrderId(tx);

        // 4. Atomic stock decrement for purchased items
        const nonFreeItems = cartItems.filter(
          (it) => !it.is_free && it.item_id.startsWith("V")
        );

        for (const item of nonFreeItems) {
          const result = await tx`
            UPDATE products
            SET stock_g = stock_g - ${item.qty_g}
            WHERE veg_id = ${item.item_id} AND stock_g >= ${item.qty_g}
          `;

          // postgres.js 4.x resolves a no-RETURNING statement to an EMPTY
          // rows array (Result extends Array); the affected-row count comes
          // from the server's CommandComplete tag and is exposed on
          // Result.count — reading `.length` here would ALWAYS be 0 and
          // reject every purchase (F1, fixed 2026-12-22). `?? 0` keeps the
          // check fail-closed.
          const affected = result.count ?? 0;
          if (affected === 0) {
            throw new Error(`INSUFFICIENT_STOCK:${item.item_id}`);
          }
        }

        // 5. Insert order
        await tx`
          INSERT INTO orders (order_id, user_id, total_amount, delivery_slot,
                             delivery_boy_id, status, razorpay_payment_id, created_at)
          VALUES (${orderId}, ${userId}, ${paidTotal}, ${slot},
                  ${deliveryBoyId}, 'Order Placed', ${razorpayPaymentId}, now())
        `;

        // 6. Insert order items (cart items)
        for (const item of cartItems) {
          await tx`
            INSERT INTO order_items (order_id, item_id, name, qty_g, price_at_order, is_free)
            VALUES (${orderId}, ${item.item_id}, ${item.name}, ${item.qty_g},
                    ${item.price_per_1000g}, ${item.is_free})
          `;
        }

        // 7. Insert freebie items
        for (const fb of freebieItems) {
          await tx`
            INSERT INTO order_items (order_id, item_id, name, qty_g, price_at_order, is_free)
            VALUES (${orderId}, ${fb.item_id}, ${fb.name}, ${fb.qty_g},
                    ${fb.price_at_order}, ${fb.is_free})
          `;
        }

        // 8. Delete cart items
        await tx`DELETE FROM cart_items WHERE user_id = ${userId}`;

        // Return order metadata for response
        const boyRow = boys.length > 0 ? boys[0] : null;

        return {
          orderId,
          total: paidTotal,
          boyName: boyRow ? String(boyRow.name) : "Unknown",
          boyPhone: boyRow ? String(boyRow.phone) : "N/A",
        };
      });

      // Transaction committed successfully
      break;
    } catch (err) {
      // PK race only (DB.md:243 retry-once): the retry re-allocates inside
      // its own transaction (never silently reuse the collided id); a
      // second conflict — or any non-PK unique violation, e.g.
      // uq_orders_razorpay_payment_id (bundle (a) precedent) — surfaces.
      if (isOrderPkViolation(err) && attempt < MAX_ATTEMPTS - 1) {
        continue;
      }

      // Re-throw other errors
      throw err;
    }
  }

  // If we reach here, the transaction succeeded on one of the attempts
  if (!orderResult) {
    return NextResponse.json(
      { status: "ERROR", message: "Order creation failed after retries. Please try again." },
      { status: 500 }
    );
  }

  // ── Delete pending-checkout Redis key (outside transaction) ────────
  try {
    await ensureConnected();
    await redis.del(redisKey);
  } catch {
    /* best effort */
  }

  // ── Fetch order items for response ─────────────────────────────────
  const itemsResult = await pool`
    SELECT item_id, name, qty_g, price_at_order, is_free
    FROM order_items
    WHERE order_id = ${orderResult.orderId}
    ORDER BY id
  `;

  return NextResponse.json({
    status: "SUCCESS",
    order_id: orderResult.orderId,
    total: orderResult.total,
    slot,
    boy_name: orderResult.boyName,
    boy_phone: orderResult.boyPhone,
    items: itemsResult.map((it: Record<string, unknown>) => ({
      item_id: String(it.item_id),
      name: String(it.name),
      qty_g: Number(it.qty_g),
      price_at_order: Number(it.price_at_order),
      is_free: Boolean(it.is_free),
    })),
  });
  } catch (err) {
  const message = err instanceof Error ? err.message : "Order creation failed";

  if (message.startsWith("INSUFFICIENT_STOCK:")) {
    return NextResponse.json(
      { status: "ERROR", message: "One or more items are no longer available in the requested quantity." },
      { status: 409 }
    );
  }

  return NextResponse.json(
    { status: "ERROR", message: "Order creation failed. Please try again." },
    { status: 500 }
  );
  }
}

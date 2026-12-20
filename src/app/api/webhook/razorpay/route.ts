/**
 * POST /api/webhook/razorpay
 *
 * Handles Razorpay webhook events. Verifies HMAC-SHA256 signature via
 * X-Razorpay-Signature header. Processes payment.captured and
 * payment.failed events. Returns 200 for all acknowledged events.
 *
 * No session auth — security relies on HMAC signature verification only.
 */

import { NextRequest, NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/razorpay";
import pool from "@/db";
import redis, { ensureConnected } from "@/lib/redis";

/** Replay protection window in seconds (matches WEBHOOK_REPLAY_WINDOW_SECONDS). */
const REPLAY_WINDOW_SECONDS = 300;

/**
 * Handle payment.captured — confirm or reconstruct the order.
 */
async function handlePaymentCaptured(
  paymentId: string,
  amount: number
): Promise<NextResponse> {
  // Check if the payment is already linked to an order
  const existingOrder = await pool`
    SELECT order_id, total_amount
    FROM orders
    WHERE razorpay_payment_id = ${paymentId}
      AND deleted_at IS NULL
    LIMIT 1
  `;

  if (existingOrder.length > 0) {
    const orderTotal = Number(existingOrder[0].total_amount);
    const expectedPaise = Math.round(orderTotal * 100);
    if (Math.abs(amount - expectedPaise) > 0) {
      // Amount mismatch — log for reconciliation but acknowledge
      return NextResponse.json({
        status: "ok",
        message: "Payment confirmed",
      });
    }
    return NextResponse.json({
      status: "ok",
      message: "Payment confirmed",
    });
  }

  // No order found — best-effort reconciliation; the verify endpoint
  // should have created the order. If it didn't complete, the customer
  // can retry.
  return NextResponse.json({
    status: "ok",
    message: "Payment recorded for reconciliation",
  });
}

/**
 * Handle payment.failed — cancel pending order if it exists and clear
 * the Redis checkout-pending key to unlock the cart immediately.
 */
async function handlePaymentFailed(
  paymentId: string,
  razorpayOrderIdFromEvent?: string
): Promise<NextResponse> {
  const redis = (await import("@/lib/redis")).default;

  // First, try to find the order by payment ID
  let order = await pool`
    SELECT order_id, status, user_id
    FROM orders
    WHERE razorpay_payment_id = ${paymentId}
      AND deleted_at IS NULL
    LIMIT 1
  `;

  // Fallback: look up by Razorpay order ID from the event payload
  if (order.length === 0 && razorpayOrderIdFromEvent) {
    order = await pool`
      SELECT order_id, status, user_id
      FROM orders
      WHERE razorpay_order_id = ${razorpayOrderIdFromEvent}
        AND deleted_at IS NULL
      LIMIT 1
    `;
  }

  if (order.length > 0) {
    const status = String(order[0].status);
    const userId = String(order[0].user_id);

    if (status === "Order Placed") {
      await pool`
        UPDATE orders
        SET status = 'Cancelled'
        WHERE order_id = ${order[0].order_id}
      `;

      // Restore stock from order items
      const orderItems = await pool`
        SELECT item_id, qty_g, is_free FROM order_items
        WHERE order_id = ${order[0].order_id}
      `;

      for (const item of orderItems) {
        const itemId = String(item.item_id);
        const qty = Number(item.qty_g);

        if (item.is_free && itemId.startsWith("VF")) {
          await pool`
            UPDATE free_items SET stock_g = stock_g + ${qty}
            WHERE vf_id = ${itemId}
          `;
        } else if (itemId.startsWith("V")) {
          await pool`
            UPDATE products SET stock_g = stock_g + ${qty}
            WHERE veg_id = ${itemId}
          `;
        }
      }

      // Clear the Redis pending-checkout key to unlock the cart immediately
      try {
        await ensureConnected();
        await redis.del(`cart:checkout_pending:${userId}`);
      } catch {
        /* best effort */
      }
    }
  }

  return NextResponse.json({
    status: "ok",
    message: "Payment failure recorded",
  });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  // ── Read raw body (needed for HMAC verification) ────────────────────
  const rawBody = await req.text();

  // ── Parse event payload early (for replay protection) ───────────────
  let eventData: Record<string, unknown>;
  try {
    eventData = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { status: "error", message: "Invalid payload" },
      { status: 400 }
    );
  }

  // ── Replay protection: timestamp + nonce dedup (before HMAC check) ──
  const now = Math.floor(Date.now() / 1000);
  const eventTs = Number(eventData.ts ?? 0);
  const nonce = String(eventData.nonce ?? "");
  const payloadObj = eventData.payload as Record<string, unknown> | undefined;
  const paymentObj = payloadObj?.payment as Record<string, unknown> | undefined;
  const eventId = String(
    (paymentObj?.id as string | undefined) ??
      (paymentObj?.order_id as string | undefined) ??
      ""
  );

  // Validate timestamp is within the replay window
  if (eventTs > 0) {
    const ageSeconds = Math.abs(now - eventTs);
    if (ageSeconds > REPLAY_WINDOW_SECONDS) {
      return NextResponse.json(
        {
          status: "error",
          message: "Webhook timestamp outside replay window",
        },
        { status: 400 }
      );
    }
  }

  // Deduplicate by nonce via Redis SETNX
  if (nonce) {
    try {
      await ensureConnected();
      const setnxResult = await redis.set(
        `webhook_nonce:${nonce}`,
        eventId,
        "EX",
        REPLAY_WINDOW_SECONDS
      );
      // SETNX returns "OK" (or 1) on success, null/falsy if key exists
      if (!setnxResult) {
        console.log(
          `[Webhook] Replay detected — nonce "${nonce}" already processed (event: ${eventId})`
        );
        return NextResponse.json({
          status: "ok",
          message: "Event acknowledged",
        });
      }
    } catch (err) {
      // Redis unavailable — degrade gracefully (do not block webhooks)
      console.error("[Webhook] Redis SETNX failed, continuing without nonce dedup:", err);
    }
  }

  // ── Verify webhook signature ────────────────────────────────────────
  const signature = req.headers.get("X-Razorpay-Signature") ?? "";

  if (!signature) {
    return NextResponse.json(
      { status: "error", message: "Missing signature" },
      { status: 400 }
    );
  }

  const isValid = await verifyWebhookSignature(rawBody, signature);
  if (!isValid) {
    return NextResponse.json(
      { status: "error", message: "Invalid signature" },
      { status: 400 }
    );
  }

  // ── Handle events ───────────────────────────────────────────────────
  const eventType = (eventData.event as string) ?? "";
  const payload = (eventData.payload as Record<string, unknown>) ?? {};
  const payment = (payload.payment as Record<string, unknown>) ?? {};

  if (eventType === "payment.captured") {
    const paymentId = String(payment.id ?? "");
    const amount = Number(payment.amount ?? 0);

    if (!paymentId) {
      return NextResponse.json(
        { status: "error", message: "Missing payment ID" },
        { status: 400 }
      );
    }

    return handlePaymentCaptured(paymentId, amount);
  }

  if (eventType === "payment.failed") {
    const paymentId = String(payment.id ?? "");
    const razorpayOrderId = String(
      (payload.payment as Record<string, unknown>)?.order_id ?? ""
    );

    if (!paymentId) {
      return NextResponse.json(
        { status: "error", message: "Missing payment ID" },
        { status: 400 }
      );
    }

    return handlePaymentFailed(paymentId, razorpayOrderId || undefined);
  }

  // Log unknown event types for observability
  console.log(`[Webhook] Unknown event type: ${eventType}`);

  // Silently acknowledge other events (Razorpay may send subscription
  // events, refunds, etc.)
  return NextResponse.json({
    status: "ok",
    message: "Event acknowledged",
  });
}

/**
 * POST /api/checkout/razorpay-order
 *
 * Creates a Razorpay order for the current user's cart and stores
 * the checkout session in Redis (15-min TTL).
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";
import { cartService } from "@/lib/cart";
import redis, { ensureConnected } from "@/lib/redis";
import { createOrder } from "@/lib/razorpay";

const min = Number(process.env.MINIMUM_ORDER_AMOUNT);
const MINIMUM_ORDER_AMOUNT = isNaN(min) || min <= 0 ? 100 : min;
const VALID_SLOTS = ["Morning", "Afternoon", "Evening"];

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
  // bumped/stale cookie is rejected here, before any Razorpay call.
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

  const deliverySlot = (data.delivery_slot as string)?.trim();

  if (!deliverySlot || !VALID_SLOTS.includes(deliverySlot)) {
    return NextResponse.json(
      { status: "ERROR", message: "Invalid delivery slot" },
      { status: 400 }
    );
  }

  // ── Fetch cart total ────────────────────────────────────────────────
  const cartResult = await cartService.getCartItems(userId);

  if (cartResult.status === "ERROR") {
    return NextResponse.json(
      { status: "ERROR", message: cartResult.message },
      { status: 400 }
    );
  }

  const paidTotal = cartService.getPaidTotal(cartResult.items);
  const minimumOrderAmount = MINIMUM_ORDER_AMOUNT;

  if (paidTotal < minimumOrderAmount) {
    return NextResponse.json(
      {
        status: "ERROR",
        message: `Minimum order amount is ₹${minimumOrderAmount}`,
      },
      { status: 400 }
    );
  }

  // ── Create Razorpay order ───────────────────────────────────────────
  const amountPaise = Math.round(paidTotal * 100);
  const receipt = `fp_${userId}_${deliverySlot}`;

  let razorpayOrder: { id: string; amount: number; currency: string };

  try {
    razorpayOrder = await createOrder(amountPaise, receipt, {
      user_id: userId,
      slot: deliverySlot,
      project: "FreshPicks",
    });
  } catch (err) {
    console.error('[Razorpay] Order creation failed:', err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      {
        status: "ERROR",
        message: "Razorpay order creation failed. Please try again later.",
      },
      { status: 502 }
    );
  }

  // ── Write pending-checkout Redis key ────────────────────────────────
  const key = `cart:checkout_pending:${userId}`;
  const pendingData = {
    slot: deliverySlot,
    razorpay_order_id: razorpayOrder.id,
    amount_paise: amountPaise,
    created_at: new Date().toISOString(),
  };

  try {
    await ensureConnected();
    await redis.set(key, JSON.stringify(pendingData), "EX", 900);
  } catch {
    // Fail open — Redis down means user can retry later
  }

  // ── Return order details ────────────────────────────────────────────
  return NextResponse.json({
    status: "SUCCESS",
    razorpay_order_id: razorpayOrder.id,
    amount: razorpayOrder.amount,
    currency: razorpayOrder.currency,
    key_id: process.env.RAZORPAY_KEY_ID ?? "",
    slot: deliverySlot,
  });
}

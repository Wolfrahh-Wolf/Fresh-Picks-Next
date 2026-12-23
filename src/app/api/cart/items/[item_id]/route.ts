/**
 * PATCH /api/cart/items/[item_id]
 * DELETE /api/cart/items/[item_id]
 *
 * Update quantity or remove a cart item.
 *
 * - Requires authenticated session (fp_session cookie).
 * - Returns 409 if checkout is pending for this user.
 * - Returns 404 if the item is not in the user's cart.
 * - Returns 200 on success.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import cartService from "@/lib/cart";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";

// ── Shared session validation ────────────────────────────────────────────────

async function validateSession(): Promise<
  | { userId: string }
  | NextResponse
> {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get("fp_session")?.value;

  if (!sessionToken) {
    return NextResponse.json(
      { status: "ERROR", message: "Unauthorized" },
      { status: 401 },
    );
  }

  const parsed = await parseSession(sessionToken);
  if (!parsed.valid || !parsed.payload?.subject_id) {
    return NextResponse.json(
      { status: "ERROR", message: "Unauthorized" },
      { status: 401 },
    );
  }

  // FU3 commit 2b: per-request session_version check (ADR-0004) — a
  // bumped/stale cookie is rejected here, before any business logic.
  // One check covers BOTH PATCH and DELETE (shared validateSession).
  if (!(await isSessionPayloadCurrent(parsed.payload))) {
    return NextResponse.json(
      { status: "ERROR", message: "Session expired. Please log in again." },
      { status: 401 },
    );
  }

  return { userId: parsed.payload.subject_id };
}

// ── PATCH — update item quantity ─────────────────────────────────────────────

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ item_id: string }> },
) {
  try {
    const { item_id: itemId } = await params;

    // ── Session validation ────────────────────────────────────────

    const sessionResult = await validateSession();
    if ("status" in sessionResult) return sessionResult;

    const userId = sessionResult.userId;

    // ── Checkout-pending check ────────────────────────────────────

    const pending = await cartService.isCheckoutPending(userId);
    if (pending) {
      return NextResponse.json(
        { status: "ERROR", message: "Cart locked: checkout in progress" },
        { status: 409 },
      );
    }

    // ── Parse and validate body ───────────────────────────────────

    let body: { qty_g?: unknown };
    try {
      body = (await req.json()) as { qty_g?: unknown };
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 },
      );
    }
    const qtyG = body.qty_g;

    const qty = Number(qtyG);
    if (!Number.isInteger(qty) || qty <= 0) {
      return NextResponse.json(
        { status: "ERROR", message: "qty_g must be a positive integer" },
        { status: 400 },
      );
    }

    // ── Update quantity ───────────────────────────────────────────

    await cartService.updateItemQty(userId, itemId, qty);

    return NextResponse.json(
      { status: "SUCCESS", message: "Cart updated" },
      { status: 200 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("PATCH /api/cart/items/[item_id] error:", message);

    // Item not in cart from CartService → 404
    if (message.includes("not found in cart")) {
      return NextResponse.json(
        { status: "ERROR", message },
        { status: 404 },
      );
    }

    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 },
    );
  }
}

// ── DELETE — remove item from cart ───────────────────────────────────────────

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ item_id: string }> },
) {
  try {
    const { item_id: itemId } = await params;

    // ── Session validation ────────────────────────────────────────

    const sessionResult = await validateSession();
    if ("status" in sessionResult) return sessionResult;

    const userId = sessionResult.userId;

    // ── Checkout-pending check ────────────────────────────────────

    const pending = await cartService.isCheckoutPending(userId);
    if (pending) {
      return NextResponse.json(
        { status: "ERROR", message: "Cart locked: checkout in progress" },
        { status: 409 },
      );
    }

    // ── Remove item ───────────────────────────────────────────────

    await cartService.removeItem(userId, itemId);

    return NextResponse.json(
      { status: "SUCCESS", message: "Item removed" },
      { status: 200 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("DELETE /api/cart/items/[item_id] error:", message);

    // Item not in cart from CartService → 404
    if (message.includes("not found in cart")) {
      return NextResponse.json(
        { status: "ERROR", message },
        { status: 404 },
      );
    }

    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 },
    );
  }
}

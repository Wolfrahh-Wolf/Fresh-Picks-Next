/**
 * POST /api/cart/items
 *
 * Add or update a cart item.
 *
 * - Requires authenticated session (fp_session cookie).
 * - Validates veg_id (non-empty string) + qty_g (integer > 0).
 * - Returns 409 if checkout is pending for this user.
 * - Returns 404 if the product does not exist.
 * - Returns 200 on success.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import cartService from "@/lib/cart";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";

export async function POST(req: NextRequest) {
  try {
    // ── Session validation ────────────────────────────────────────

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
    if (!(await isSessionPayloadCurrent(parsed.payload))) {
      return NextResponse.json(
        { status: "ERROR", message: "Session expired. Please log in again." },
        { status: 401 },
      );
    }

    const userId = parsed.payload.subject_id;

    // ── Checkout-pending check ────────────────────────────────────

    const pending = await cartService.isCheckoutPending(userId);
    if (pending) {
      return NextResponse.json(
        { status: "ERROR", message: "Cart locked: checkout in progress" },
        { status: 409 },
      );
    }

    // ── Parse and validate body ───────────────────────────────────

    let body: { veg_id?: unknown; qty_g?: unknown };
    try {
      body = (await req.json()) as { veg_id?: unknown; qty_g?: unknown };
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 },
      );
    }
    const vegId = body.veg_id;
    const qtyG = body.qty_g;

    if (
      typeof vegId !== "string" ||
      vegId.trim().length === 0
    ) {
      return NextResponse.json(
        { status: "ERROR", message: "veg_id is required" },
        { status: 400 },
      );
    }

    const qty = Number(qtyG);
    if (!Number.isInteger(qty) || qty <= 0) {
      return NextResponse.json(
        { status: "ERROR", message: "qty_g must be a positive integer" },
        { status: 400 },
      );
    }

    // ── Upsert item ───────────────────────────────────────────────

    await cartService.upsertItem(userId, vegId.trim(), qty);

    return NextResponse.json(
      { status: "SUCCESS", message: "Item added to cart" },
      { status: 200 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("POST /api/cart/items error:", message);

    // Product not found from CartService → 404
    if (message.includes("Product not found")) {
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

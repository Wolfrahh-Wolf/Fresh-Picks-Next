/**
 * GET /api/cart
 *
 * Return the current user's cart items with live prices, totals, and freebie
 * eligibility.
 *
 * - Requires authenticated session (fp_session cookie).
 * - No cache headers — totals reflect live DB prices.
 * - Returns 200 on success or 500 on DB failure.
 */

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import cartService from "@/lib/cart";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";

export async function GET() {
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

    // ── Fetch cart ────────────────────────────────────────────────

    const result = await cartService.getCartItems(userId);

    if (result.status === "ERROR") {
      console.error("GET /api/cart error:", result.message);
      return NextResponse.json(
        { status: "ERROR", message: "Internal server error" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      status: "SUCCESS",
      total: result.total,
      items: result.items,
      freebie: result.freebie,
    });
  } catch (err) {
    console.error("GET /api/cart error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 },
    );
  }
}

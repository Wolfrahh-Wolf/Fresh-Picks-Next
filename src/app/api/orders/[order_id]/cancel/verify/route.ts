/**
 * POST /api/orders/[order_id]/cancel/verify
 *
 * Verify the cancellation OTP and cancel the order (FR-021/T014; contract
 * L407-413). Order-scoped flow per PD-4: the fp_flow cookie (issued by
 * send-otp with Path=/api/orders) carries the client token; the OTP record
 * is looked up by the full order+role-scoped key
 * `${token}:cancel_order:{role}:{orderId}` — a token from another flow can
 * never consume this order's OTP.
 *
 * Flow: session auth → body/otp → flow cookie (missing/invalid/expired →
 * 401, AC-3.11) → OTP lookup → expiry/attempts (verify-otp precedent) →
 * salted-hash verify (increment + 400 on mismatch) → T014 RE-CHECK of
 * status + ownership (cancel-service guards) → ONE transaction: guarded
 * status flip (N25 exactly-once) + stock restore → OTP record deleted
 * (single-use) + flow cookie cleared (issuer path, verify-otp bundle-(b)
 * precedent). NO SSE publish in M9 (M13 scope — AC-3.15).
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import pool from "@/db";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";
import { verifyOtpCode, isOtpExpired, hasAttemptsExceeded } from "@/lib/otp";
import { parseFlowCookie } from "@/lib/flow-cookie";
import {
  loadCancelableOrder,
  cancelOrderWithStockRestore,
} from "@/server/orders/cancel-service";

// PD-4: must match the send-otp issuer's path so the success clear targets
// the same cookie identity (RFC 6265 §5.2.3 — name + domain + path).
const FLOW_COOKIE_PATH = "/api/orders";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ order_id: string }> }
): Promise<NextResponse> {
  try {
    // Next 16.5.1: dynamic-segment params is a Promise (dynamic-routes.md).
    const { order_id: orderId } = await params;

    // ── Session auth (send-otp route pattern) ────────────────────────────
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
    // alone does NOT validate the version.
    if (!(await isSessionPayloadCurrent(parsed.payload))) {
      return NextResponse.json(
        { status: "ERROR", message: "Session expired. Please log in again." },
        { status: 401 }
      );
    }

    const { subject_id: userId, role } = parsed.payload;

    // Contract L407 ("as send-otp"): owner-or-admin. SessionPayload types
    // role as "user" | "admin"; the runtime check is defence-in-depth.
    if (role !== "user" && role !== "admin") {
      return NextResponse.json(
        { status: "ERROR", message: "Login required" },
        { status: 403 }
      );
    }

    // ── Request body (verify-otp precedent) ──────────────────────────────
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }

    // Legacy strips whitespace (main_routes.py L1786); non-string input is
    // treated as missing — fail closed.
    const rawOtp = body.otp;
    const otp = typeof rawOtp === "string" ? rawOtp.trim() : "";
    if (!otp) {
      return NextResponse.json(
        { status: "ERROR", message: "OTP is required" },
        { status: 400 }
      );
    }

    // ── Flow cookie (AC-3.11: missing/invalid/expired → 401) ─────────────
    const flowCookie = cookieStore.get("fp_flow")?.value;
    if (!flowCookie) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Missing flow cookie. Please request a new OTP.",
        },
        { status: 401 }
      );
    }

    // parseFlowCookie returns null for tampered/malformed/expired cookies
    // (flow-cookie.ts L115-134) — invalid and expired share this path.
    const parsedFlow = await parseFlowCookie(flowCookie);
    if (!parsedFlow) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid flow cookie. Please start over." },
        { status: 401 }
      );
    }

    // ── OTP lookup: order+role-scoped full key (PD-4) ────────────────────
    const flowKey = `cancel_order:${role}:${orderId}`;
    const fullKey = `${parsedFlow.token}:${flowKey}`;

    const rows = (await pool`
      SELECT id, otp_hash, otp_salt, expires_at, attempts
      FROM otp_verifications
      WHERE full_key = ${fullKey}
    `) as unknown as Array<{
      id: number;
      otp_hash: string;
      otp_salt: string;
      expires_at: Date;
      attempts: number;
    }>;

    const record = rows[0];
    if (!record) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP expired or not found. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    if (isOtpExpired(record.expires_at)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP expired or not found. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    if (hasAttemptsExceeded(record.attempts)) {
      return NextResponse.json(
        { status: "ERROR", message: "Too many attempts. Please request a new OTP." },
        { status: 429 }
      );
    }

    // ── Constant-time salted-hash verify (verify-otp L137-147 pattern) ───
    const valid = verifyOtpCode(otp, record.otp_hash, record.otp_salt);
    if (!valid) {
      await pool`UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ${record.id}`;
      return NextResponse.json(
        { status: "ERROR", message: "Incorrect OTP. Please try again." },
        { status: 400 }
      );
    }

    // ── T014 RE-CHECK at verify time: ownership + Order-Placed status ────
    // (cancel-service guards: 404 → 403 → 400; the status guard is also
    // the friendly-face N25 exactly-once protection — the atomic guard
    // lives inside the transaction below.)
    const guard = await loadCancelableOrder(orderId, role, userId);
    if (!guard.ok) {
      return NextResponse.json(
        { status: "ERROR", message: guard.message },
        { status: guard.httpStatus }
      );
    }

    // ── ONE transaction: guarded status flip (N25) + stock restore ───────
    const commit = await cancelOrderWithStockRestore(orderId, guard.data.items);
    if (!commit.ok) {
      // A concurrent request cancelled first (N25 exactly-once). The OTP
      // record stays — this request did not consume the flow.
      return NextResponse.json(
        { status: "ERROR", message: "Only Order Placed orders can be cancelled" },
        { status: 400 }
      );
    }

    // ── Single-use consumption (verify-otp L256 precedent) ───────────────
    await pool`DELETE FROM otp_verifications WHERE id = ${record.id}`;

    const response = NextResponse.json(
      // Success shape EXACTLY per contract L407-413 (AC-3.15).
      { status: "SUCCESS", message: "Order cancelled" },
      { status: 200 }
    );

    // Clear the flow cookie on success — append, not set (verify-otp
    // bundle-(b)): the Path MUST match the issuer's (PD-4 Path=/api/orders),
    // or the clear targets a different cookie identity (RFC 6265 §5.2.3).
    response.headers.append(
      "Set-Cookie",
      `fp_flow=; Path=${FLOW_COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
    );

    return response;
  } catch (err) {
    console.error(
      "Cancel verify error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}
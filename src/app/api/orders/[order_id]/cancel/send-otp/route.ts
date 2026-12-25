/**
 * POST /api/orders/[order_id]/cancel/send-otp
 *
 * Start the customer cancellation flow (FR-021/T014): validate the order,
 * store a salted cancel OTP, email it, and issue the signed fp_flow cookie
 * the verify endpoint consumes (PD-4).
 *
 * Guards live in src/server/orders/cancel-service.ts (404 → 403 ownership →
 * 400 status — fail-closed order so a foreign caller cannot probe order
 * state). Recipient: the order's customer email for role=user, the admin's
 * OWN email for role=admin (contract L397/L403; legacy
 * main_routes.py L1755-1763). Rate limit: shared otpSendRateLimit,
 * 3/hr per email+purpose (AC-2.7).
 *
 * Cookie: fp_flow with Path=/api/orders (PD-4) — auth issuers use
 * Path=/api/auth; RFC 6265 path-match means the cookie must be visible at
 * the order-scoped verify endpoint, and path-scoped coexistence avoids
 * colliding with auth flows (register L239-245 pattern).
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "crypto";
import pool from "@/db";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import { otpSendRateLimit } from "@/lib/rate-limit";
import { sendOtpCancelOrderEmail } from "@/lib/auth/otp-email";
import { signFlowCookie } from "@/lib/flow-cookie";
import { loadCancelableOrder } from "@/server/orders/cancel-service";

// PD-4: the cancel flow cookie must reach /api/orders/[id]/cancel/verify.
const FLOW_COOKIE_PATH = "/api/orders";
const FLOW_COOKIE_TTL_MS = 10 * 60 * 1000;

/** Same shape as register's validateEmail (register route L23-25). */
function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ order_id: string }> }
): Promise<NextResponse> {
  try {
    // Next 16.5.1: dynamic-segment params is a Promise (dynamic-routes.md).
    const { order_id: orderId } = await params;

    // ── Session auth (Step 1 orders-route / checkout-verify pattern) ─────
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

    // Contract L397: owner-or-admin. SessionPayload types role as
    // "user" | "admin"; the runtime check is defence-in-depth (legacy
    // parity: main_routes.py L1737-1738 → 403 "Login required").
    if (role !== "user" && role !== "admin") {
      return NextResponse.json(
        { status: "ERROR", message: "Login required" },
        { status: 403 }
      );
    }

    // ── Shared guards (cancel-service: 404 → 403 → 400) ──────────────────
    const guard = await loadCancelableOrder(orderId, role, userId);
    if (!guard.ok) {
      return NextResponse.json(
        { status: "ERROR", message: guard.message },
        { status: guard.httpStatus }
      );
    }
    const { order } = guard.data;

    // ── Recipient resolution (contract L397/L403-404) ────────────────────
    // The customer record supplies full_name for the email template —
    // legacy passes the customer's name regardless of caller role
    // (main_routes.py L1768: full_name=receipt_data["full_name"]).
    const customerRows = await pool`
      SELECT full_name, email FROM users WHERE user_id = ${order.user_id}
    `;
    const customer = customerRows[0];
    const fullName = customer ? String(customer.full_name) : undefined;

    let recipient: string;
    if (role === "admin") {
      // Admin cancels on the customer's behalf; the OTP goes to the
      // admin's OWN email (contract L397/L403).
      const adminRows = await pool`
        SELECT email FROM admins WHERE admin_id = ${userId}
      `;
      const adminEmail = adminRows[0] ? String(adminRows[0].email).trim() : "";
      if (!adminEmail) {
        // Unreachable under FK + session integrity; fail closed.
        throw new Error("Admin account not found");
      }
      recipient = adminEmail;
    } else {
      const email = customer ? String(customer.email).trim() : "";
      if (!validateEmail(email)) {
        return NextResponse.json(
          { status: "ERROR", message: "No valid email found for this order" },
          { status: 400 }
        );
      }
      recipient = email;
    }

    // ── Rate limit: 3 sends/hr per email+purpose (password-send-otp
    // precedent: temporary → 503 fail-closed; exceeded → 429) ────────────
    const rateResult = await otpSendRateLimit(recipient, "cancel_order");
    if (rateResult.temporary) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Service temporarily unavailable. Please try again later.",
        },
        { status: 503 }
      );
    }
    if (!rateResult.allowed) {
      return NextResponse.json(
        { status: "ERROR", message: "Too many OTP requests. Try again in 1 hour." },
        { status: 429 }
      );
    }

    // ── OTP generation + storage (register L199-212 pattern) ─────────────
    const otp = generateOtp();
    const salt = generateSalt();
    const otpHash = hashOtp(otp, salt);
    const expiresAt = getOtpExpiry();

    const clientToken = crypto.randomUUID().slice(0, 48);
    // Legacy flow key shape (main_routes.py L403-404).
    const flowKey = `cancel_order:${role}:${orderId}`;
    const fullKey = `${clientToken}:${flowKey}`;

    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, reference, expires_at, attempts)
      VALUES (${clientToken}, ${flowKey}, ${fullKey}, ${otpHash}, ${salt}, ${recipient}, 'cancel_order', ${orderId}, ${expiresAt}, 0)
    `;

    // ── OTP email (register precedent: failure is NON-FATAL — the response
    // still reports success; never log the plaintext OTP) ─────────────────
    const emailResult = await sendOtpCancelOrderEmail(recipient, otp, orderId, fullName);
    if (!emailResult.success) {
      console.warn(
        `Cancel OTP email failed for order ${orderId}:`,
        emailResult.error
      );
    }

    // ── Flow cookie (PD-4: Path=/api/orders) ─────────────────────────────
    const flowExpire = new Date(Date.now() + FLOW_COOKIE_TTL_MS);
    const flowCookie = await signFlowCookie(clientToken, flowExpire);

    const response = NextResponse.json(
      {
        // Success shape EXACTLY per contract L399-405 (AC-2.10).
        status: "SUCCESS",
        message: "Cancellation OTP sent successfully",
        user_email: recipient,
      },
      { status: 200 }
    );

    response.headers.set(
      "Set-Cookie",
      `fp_flow=${flowCookie}; Path=${FLOW_COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax; Expires=${flowExpire.toUTCString()}`
    );

    return response;
  } catch (err) {
    console.error(
      "Cancel send-otp error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

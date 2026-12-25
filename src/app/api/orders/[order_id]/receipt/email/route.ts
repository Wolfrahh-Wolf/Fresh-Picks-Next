/**
 * POST /api/orders/[order_id]/receipt/email
 *
 * Emails the order receipt PDF to the customer (contract L425-431).
 * USER-ROLE-ONLY: admin sessions are rejected with 403 (legacy
 * main_routes.py L1915-1916 bare 403; contract L427/L431 now requires an
 * explicit message) — the receipt email is a customer-facing convenience,
 * unlike the cancel flow which admins may run on the customer's behalf.
 *
 * Failure semantics (PD-5/C6, contract L430): mailer failure → 502, never
 * silent success, never 500. Contract L295 "best-effort, never fails the
 * request" is scoped to CHECKOUT side-effects only; the legacy 200-ERROR-
 * on-exception path (D6) is stale — do not reuse. 502 envelope follows the
 * razorpay-order precedent (razorpay-order/route.ts L106-115).
 *
 * Attachment (PD-7 mailer extension): filename "{order_id}_receipt.pdf"
 * (legacy L1946 — distinct from the download route's
 * "{order_id}_{user_id}.pdf"). PDF generation failure → 500 (legacy
 * _build_receipt_pdf L547-559 parity; cause logged, never leaked).
 *
 * runtime: "nodejs" — pdfkit reads fonts/icons via fs.readFileSync.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";
import { loadReceiptData } from "@/server/receipt/receipt-service";
import { generateReceiptBuffer } from "@/server/receipt/receipt";
import { sendEmail } from "@/lib/mailer";

export const runtime = "nodejs";

/** Sibling precedent: cancel send-otp validateEmail (route L38-40). */
function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ order_id: string }> }
): Promise<NextResponse> {
  try {
    // Next 16.5.1: dynamic-segment params is a Promise (dynamic-routes.md).
    const { order_id: orderId } = await params;

    // ── Session auth (orders-route / cancel send-otp pattern) ────────────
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

    // Contract L427/L431: user role only (legacy L1915 — bare 403 there;
    // the contract now requires a message). Admins get the same message as
    // any other non-user role.
    if (role !== "user") {
      return NextResponse.json(
        { status: "ERROR", message: "Login required" },
        { status: 403 }
      );
    }

    // ── Shared guards (receipt-service: 404 → 403 ownership) ─────────────
    const guard = await loadReceiptData(orderId, "user", userId);
    if (!guard.ok) {
      return NextResponse.json(
        { status: "ERROR", message: guard.message },
        { status: guard.httpStatus }
      );
    }

    const { receiptData } = guard.data;

    // ── Recipient email (contract L429-430) ───────────────────────────────
    // Legacy L1928-1931: strip + "@" substring check; the stricter regex
    // matches the sibling send-otp precedent (fail-closed on malformed
    // addresses — same 400 message).
    const recipient = receiptData.user_email.trim();
    if (!validateEmail(recipient)) {
      return NextResponse.json(
        { status: "ERROR", message: "No valid email found for this order" },
        { status: 400 }
      );
    }

    // ── PDF generation (Step 4 library; legacy builds before sending) ────
    let pdf: Buffer;
    try {
      pdf = await generateReceiptBuffer(receiptData);
    } catch (err) {
      console.error(
        `Receipt generation failed for order ${orderId} (email):`,
        err instanceof Error ? err.message : String(err)
      );
      return NextResponse.json(
        { status: "ERROR", message: "PDF generation failed" },
        { status: 500 }
      );
    }

    // ── Send (PD-7 attachments; legacy subject/body/attachment L1934-1947) ─
    // PD-5: ANY mailer failure — ERROR result or a throw (e.g. mailer
    // config validation) — maps to 502, never silent success, never 500
    // (razorpay-order precedent wraps the external call the same way).
    let result;
    try {
      result = await sendEmail({
        to: recipient,
        subject: `FreshPicks Receipt - ${orderId}`,
        text:
          `Dear ${receiptData.full_name},\n\n` +
          `Please find your FreshPicks receipt for order ${orderId} attached.\n\n` +
          `Thank you for shopping with us!\n\n` +
          `Regards,\nFreshPicks`,
        attachments: [{ filename: `${orderId}_receipt.pdf`, content: pdf }],
      });
    } catch (err) {
      console.error(
        `Receipt email threw for order ${orderId}:`,
        err instanceof Error ? err.message : String(err)
      );
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Failed to send receipt email. Please try again later.",
        },
        { status: 502 }
      );
    }

    if (result.status !== "SUCCESS") {
      console.error(
        `Receipt email failed for order ${orderId}:`,
        result.message
      );
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Failed to send receipt email. Please try again later.",
        },
        { status: 502 }
      );
    }

    // Success shape EXACTLY per contract L429.
    return NextResponse.json(
      {
        status: "SUCCESS",
        message: "Email sent",
        user_email: recipient,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "Receipt email error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}
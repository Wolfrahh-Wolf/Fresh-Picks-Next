/**
 * GET /api/orders/[order_id]/receipt
 *
 * Renders the order receipt as a downloadable PDF (contract L417-423,
 * DESIGN U5 L162). Owner-or-admin gate closes the legacy N1 IDOR — the
 * legacy route served the PDF to ANY logged-in user for any order id
 * (main_routes.py L1890-1907; contract L419/L423).
 *
 * Guards live in src/server/receipt/receipt-service.ts (404 → 403
 * fail-closed ordering, cancel-service precedent). PDF generation lives in
 * src/server/receipt/receipt.ts (Step 4); generation failure → 500
 * (legacy _build_receipt_pdf L547-559 parity — the legacy message embedded
 * str(e); we log the cause but never leak it, contract pins only the 500).
 *
 * Logged-out requests never reach this handler: src/proxy.ts protects
 * /api/orders (startsWith subsumes the receipt subpath) and answers 401
 * JSON there (PD-6). The 401s below are defence-in-depth for direct
 * invocation, mirroring the orders-route/sibling-route pattern.
 *
 * runtime: "nodejs" — pdfkit reads fonts/icons via fs.readFileSync
 * (receipt.ts; pdfkit needs Node APIs).
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { parseSession } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";
import { loadReceiptData } from "@/server/receipt/receipt-service";
import { generateReceiptBuffer } from "@/server/receipt/receipt";

export const runtime = "nodejs";

export async function GET(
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

    // Contract L419: owner-or-admin. SessionPayload types role as
    // "user" | "admin"; the runtime check is defence-in-depth (legacy
    // parity: main_routes.py L1891-1893 → 403 "Login required").
    if (role !== "user" && role !== "admin") {
      return NextResponse.json(
        { status: "ERROR", message: "Login required" },
        { status: 403 }
      );
    }

    // ── Shared guards (receipt-service: 404 → 403 ownership) ─────────────
    const guard = await loadReceiptData(orderId, role, userId);
    if (!guard.ok) {
      return NextResponse.json(
        { status: "ERROR", message: guard.message },
        { status: guard.httpStatus }
      );
    }

    const { receiptData } = guard.data;

    // ── PDF generation (Step 4 library) ──────────────────────────────────
    let pdf: Buffer;
    try {
      pdf = await generateReceiptBuffer(receiptData);
    } catch (err) {
      console.error(
        `Receipt generation failed for order ${orderId}:`,
        err instanceof Error ? err.message : String(err)
      );
      return NextResponse.json(
        { status: "ERROR", message: "PDF generation failed" },
        { status: 500 }
      );
    }

    // Contract L421 + DESIGN U5 L162: attachment filename
    // "{order_id}_{user_id}.pdf" — the order's owner id (legacy
    // main_routes.py L1903-1906 send_file as_attachment).
    // Buffer → Uint8Array: @types/node Buffer<ArrayBufferLike> is not
    // structurally assignable to the DOM BodyInit union (TS2345).
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${orderId}_${receiptData.user_id}.pdf"`,
      },
    });
  } catch (err) {
    console.error(
      "Receipt download error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}
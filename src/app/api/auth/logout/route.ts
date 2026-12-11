/**
 * POST /api/auth/logout
 *
 * Invalidate the current session cookie.
 * Stateless app — deletes the cookie only; other devices stay signed in.
 *
 * API-CONTRACTS § POST /api/auth/logout:
 * - Returns 200 {"status":"SUCCESS","redirect":"/"} + session cookie cleared
 * - Returns 401 if no valid session cookie
 */

import { NextRequest, NextResponse } from "next/server";
import { parseSession, clearSessionCookie } from "@/lib/session";

export async function POST(req: NextRequest) {
  try {
    const rawCookie = req.cookies.get("fp_session")?.value;

    if (!rawCookie) {
      return NextResponse.json(
        { status: "ERROR", message: "Not logged in" },
        { status: 401 }
      );
    }

    // Parse and verify session (for audit — we always clear the cookie anyway)
    const parsed = parseSession(rawCookie);

    // Always clear the cookie
    const response = NextResponse.json(
      { status: "SUCCESS", redirect: "/" },
      { status: 200 }
    );

    response.headers.set("Set-Cookie", clearSessionCookie());

    return response;
  } catch (err) {
    console.error("Logout error:", err);
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

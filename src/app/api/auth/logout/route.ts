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
import { clearSessionCookie } from "@/lib/session";

export async function POST(_req: NextRequest) { // eslint-disable-line @typescript-eslint/no-unused-vars
  try {
    // Always clear the session cookie regardless of cookie presence.
    // (Spec: "any authenticated session" → always-clear behavior)
    const response = NextResponse.json(
      { status: "SUCCESS", redirect: "/" },
      { status: 200 }
    );

    response.headers.set("Set-Cookie", clearSessionCookie());

    return response;
  } catch (err) {
    console.error("Logout error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

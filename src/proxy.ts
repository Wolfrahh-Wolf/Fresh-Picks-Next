/**
 * Next.js proxy — thin session gate.
 *
 * Per ARCHITECTURE.md:
 * - Verifies session-cookie presence on protected paths
 * - /admin/* and /api/admin/* → requires admin role
 * - Full authorization is re-checked in services — this never makes authz decisions
 * - Response family depends on the path class:
 *   - Pages → 307 redirects: unauthenticated user-protected pages → /login/user;
 *     unauthenticated /admin* pages → /login/admin; non-admin on /admin* →
 *     /dashboard (service layer then returns 403)
 *   - /api/* → JSON auth errors (global envelope): unauthenticated → 401
 *     "Not logged in"; authenticated non-admin on /api/admin/* → 403 "Admin only"
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/session";

// Public paths — bypass both Origin/CORS gate and session auth.
// SECURITY.md § CSRF: origin check is skipped for these paths.
// The webhook handler relies on its own HMAC-SHA256 verification instead.
const PUBLIC_PATHS = [
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/verify-otp",
  "/api/auth/logout",
  "/api/auth/password-reset",
  "/api/health",
  "/api/mailer",
  "/api/webhook/razorpay",
  "/product_images",
];

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // F5: API paths get JSON auth errors; page paths keep 307 redirects.
  const isApiPath = path.startsWith("/api/");

  // ── Public paths — skip Origin check + session auth ───────────────────
  if (PUBLIC_PATHS.some((p) => path.startsWith(p))) {
    return NextResponse.next();
  }

  // ── CSRF Origin/Referer check on mutating requests ─────────────────────
  // SECURITY.md § CSRF — validate Origin on POST/PATCH/DELETE.
  if (["POST", "PATCH", "DELETE"].includes(req.method ?? "")) {
    const origin = req.headers.get("origin") || "";
    const allowedOrigins = [process.env.APP_URL || "http://localhost:3000"];
    if (origin && !allowedOrigins.includes(origin)) {
      return NextResponse.json(
        { status: "ERROR", message: "Forbidden: invalid origin" },
        { status: 403 }
      );
    }
  }


  // ── Authenticated paths require a session ──────────────────────────────
  const protectedPaths = [
    "/dashboard",
    "/profile",
    "/settings",
    "/reset-password",
    "/shop",
    "/cart",
    "/orders",
    "/api/users/me",
    "/api/users/me/patch",
    "/api/users/me/password",
    "/api/users",
    "/api/users/me",
    "/api/users/me/patch",
    "/api/users/me/password",
    "/api/orders",
    "/api/cart",
    "/api/checkout",
  ];

  if (protectedPaths.some((p) => path.startsWith(p))) {
    const sessionResult = await getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid) {
      if (isApiPath) {
        return NextResponse.json(
          { status: "ERROR", message: "Not logged in" },
          { status: 401 }
        );
      }
      return NextResponse.redirect(new URL("/login/user", req.nextUrl));
    }
  }

  // ── Admin paths require admin role ─────────────────────────────────────
  if (path.startsWith("/admin") || path.startsWith("/api/admin")) {
    const sessionResult = await getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid) {
      if (isApiPath) {
        return NextResponse.json(
          { status: "ERROR", message: "Not logged in" },
          { status: 401 }
        );
      }
      return NextResponse.redirect(new URL("/login/admin", req.nextUrl));
    }

    if (sessionResult.payload?.role !== "admin") {
      if (isApiPath) {
        return NextResponse.json(
          { status: "ERROR", message: "Admin only" },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
    }
  }

  return NextResponse.next();
}

// Routes middleware should not run on
export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpeg|jpg|gif|webp)$).*)",
  ],
};
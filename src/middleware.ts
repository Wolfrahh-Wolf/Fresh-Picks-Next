/**
 * Next.js middleware — thin session gate.
 *
 * Per ARCHITECTURE.md:
 * - Verifies session-cookie presence on protected paths
 * - /admin/* → requires admin role
 * - Full authorization is re-checked in services — this never makes authz decisions
 * - Unauthenticated → redirect to /login
 * - Non-admin on /admin/* → redirect to dashboard (will get 403 from service layer)
 *
 * SECURITY.md § Authorization & Access Control → Page-level gate:
 * - All 12 protected page routes are server-gated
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
  "/api/health",
  "/api/mailer",
  "/api/webhook/razorpay",
  "/product_images",
];

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;

  // ── Public paths — skip Origin check + session auth ───────────────────
  if (PUBLIC_PATHS.some((p) => path.startsWith(p))) {
    return NextResponse.next();
  }

  // ── CSRF Origin/Referer check on mutating requests ─────────────────────
  // SECURITY.md § CSRF — validate Origin on POST/PATCH/DELETE.
  // Same-origin requests may omit Origin; block only when present but disallowed.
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
    "/api/users",
    "/api/users/me",
    "/api/users/me/patch",
    "/api/users/me/password",
    "/api/orders",
    "/api/cart",
    "/api/checkout",
  ];

  if (protectedPaths.some((p) => path.startsWith(p))) {
    const sessionResult = getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid) {
      return NextResponse.redirect(new URL("/login/user", req.nextUrl));
    }
  }

  // ── Admin paths require admin role ─────────────────────────────────────
  if (path.startsWith("/admin") || path.startsWith("/api/admin")) {
    const sessionResult = getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid) {
      return NextResponse.redirect(new URL("/login/admin", req.nextUrl));
    }

    // Role guard: /admin/* requires admin role
    if (sessionResult.payload?.role !== "admin") {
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
     * - api (API routes except auth which we handle)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpeg|jpg|gif|webp)$).*)",
  ],
};
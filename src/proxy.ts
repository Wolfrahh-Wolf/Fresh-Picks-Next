/**
 * Next.js proxy — thin session gate.
 *
 * Per ARCHITECTURE.md:
 * - Verifies session-cookie presence on protected paths
 * - /admin/* and /api/admin/* → requires admin role
 * - Full authorization is re-checked in services — this never makes authz decisions
 * - CSRF (FU3 D3): state-changing requests (POST/PATCH/DELETE) are
 *   Origin/Referer-checked; ONLY the Razorpay webhook is exempt (it
 *   authenticates via its own HMAC-SHA256 signature). Public paths remain
 *   session-exempt but are NO LONGER CSRF-exempt. Missing Origin AND
 *   Referer is allowed for non-browser clients (documented policy).
 * - Response family depends on the path class:
 *   - Pages → 307 redirects: unauthenticated user-protected pages → /login/user;
 *     unauthenticated /admin* pages → /login/admin; non-admin on /admin* →
 *     /dashboard (service layer then returns 403)
 *   - /api/* → JSON auth errors (global envelope): unauthenticated → 401
 *     "Not logged in"; authenticated non-admin on /api/admin/* → 403 "Admin only"
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/session";

// Public paths — bypass the SESSION gate only.
// FU3 D3 narrowed the CSRF exemption: these paths no longer skip the
// Origin/Referer check below (only the Razorpay webhook does — it relies on
// its own HMAC-SHA256 verification instead). The list itself is unchanged:
// login/register obviously have no session yet, so they stay session-exempt.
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

// FU3 D3: production requires a real APP_URL — the localhost dev default is
// never silently accepted there. Missing APP_URL in production yields an
// empty allowlist, so every presented Origin/Referer fails closed (the
// misconfiguration surfaces as blanket 403s on mutating requests).
function getAllowedOrigins(): string[] {
  // Trailing slashes stripped: Origin/Referer origins never carry one, so an
  // "https://app.example.com/" APP_URL must not break every check.
  const appUrl = process.env.APP_URL?.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") {
    return appUrl ? [appUrl] : [];
  }
  return [appUrl || "http://localhost:3000"];
}

function forbiddenOrigin() {
  return NextResponse.json(
    { status: "ERROR", message: "Forbidden: invalid origin" },
    { status: 403 }
  );
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // F5: API paths get JSON auth errors; page paths keep 307 redirects.
  const isApiPath = path.startsWith("/api/");

  // ── CSRF Origin/Referer check on mutating requests (FU3 D3) ────────────
  // SECURITY.md § CSRF. Runs BEFORE the public-path bypass so auth routes
  // are no longer CSRF-exempt (the old prefix exemption let
  // /api/auth/login* skip the check — the drift fixed here).
  // - ONLY the Razorpay webhook is exempt: it authenticates via its own
  //   HMAC-SHA256 signature instead of cookies.
  // - Origin is validated first; the Referer's origin is the fallback.
  //   A malformed Referer is unverifiable → fail closed (browsers always
  //   send well-formed ones).
  // - Missing BOTH Origin and Referer is ALLOWED by design: non-browser
  //   clients (curl, scripts, Playwright APIRequestContext) cannot send
  //   them, while browsers always send Origin on POST/PATCH/DELETE — so
  //   the allowance does not weaken browser CSRF protection. Documented
  //   in SECURITY.md (FU3 docs batch).
  if (["POST", "PATCH", "DELETE"].includes(req.method ?? "")) {
    const isWebhook = path.startsWith("/api/webhook/razorpay");
    if (!isWebhook) {
      const allowedOrigins = getAllowedOrigins();
      const origin = req.headers.get("origin");
      const referer = req.headers.get("referer");

      if (origin) {
        if (!allowedOrigins.includes(origin)) return forbiddenOrigin();
      } else if (referer) {
        let refererOrigin: string | null = null;
        try {
          refererOrigin = new URL(referer).origin;
        } catch {
          refererOrigin = null; // malformed → fail closed below
        }
        if (!refererOrigin || !allowedOrigins.includes(refererOrigin)) {
          return forbiddenOrigin();
        }
      }
      // Both headers absent → allowed (documented non-browser policy).
    }
  }

  // ── Public paths — skip session auth (NOT the CSRF check above) ────────
  if (PUBLIC_PATHS.some((p) => path.startsWith(p))) {
    return NextResponse.next();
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
import Link from "next/link";
import { decodeSessionCookie } from "@/lib/session-edge";

/**
 * 404 not-found page (DESIGN.md S17 / G1, OQ-3 ruling 2026-12-06).
 *
 * No legacy precedent: the 17 legacy templates contain no error page
 * (G1), so this is a minimal token-consistent design in the shared
 * shell — the root layout supplies the navbar + footer, and every
 * colour comes from the design tokens (no hardcoded hex, D-12).
 *
 * Next 16.5.1 conventions (bundled node_modules/next/dist/docs
 * file-conventions/not-found.md + context7, verified): the root
 * app/not-found.tsx catches ALL unmatched URLs and renders INSIDE the
 * root layout; it accepts no props; and it is sent with every route —
 * hence Server Component + <Link> only, no interactive UI. The
 * experimental global-not-found.js is NOT used: it bypasses the
 * layout, contradicting S17's shared-shell requirement.
 *
 * Role-appropriate home link (S17): session read follows the Navbar
 * pattern (decodeSessionCookie, try/catch → anonymous).
 */

export const metadata = {
  title: "Page Not Found — FreshPicks",
  description: "The page you are looking for does not exist.",
};

export default async function NotFound() {
  // Role-appropriate home (S17): anonymous → /, user → /dashboard,
  // admin → /admin/dashboard. Same cookie-decode pattern as Navbar.
  let home = { href: "/", label: "Back to Home" };

  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("fp_session")?.value;
    const decoded = decodeSessionCookie(sessionCookie);
    if (decoded?.role === "user") {
      home = { href: "/dashboard", label: "Back to Dashboard" };
    } else if (decoded?.role === "admin") {
      home = { href: "/admin/dashboard", label: "Back to Dashboard" };
    }
  } catch {
    // Session parsing failed — fall back to the anonymous home
  }

  return (
    <div className="container py-5">
      <div className="text-center mx-auto" style={{ maxWidth: "480px" }}>
        <i
          className="bi bi-compass"
          aria-hidden="true"
          style={{ fontSize: "4rem", color: "var(--accent)" }}
        ></i>
        <h1 className="mt-3 mb-2">404 &mdash; Page Not Found</h1>
        <p className="text-muted mb-4">
          Sorry, the page you are looking for does not exist or has been
          moved.
        </p>
        <Link href={home.href} className="btn btn-primary px-4">
          <i className="bi bi-arrow-left me-2" aria-hidden="true"></i>
          {home.label}
        </Link>
      </div>
    </div>
  );
}

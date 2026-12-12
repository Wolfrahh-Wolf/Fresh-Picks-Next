import Link from "next/link";
import { getSessionFromRequest } from "@/lib/session";

/**
 * Navbar component — Bootstrap navbar with role-based links.
 *
 * Server component that reads session cookie to determine role.
 *
 * Role-based links (anonymous / guest):
 *   Login, Register
 * Role-based links (user):
 *   Shop, Cart, Profile, My Orders, Dashboard, Settings, Logout
 * Role-based links (admin):
 *   Dashboard, Inventory, Orders, Users, Analytics, Logout
 *
 * A11y fixes:
 * 1. nav role="navigation" + aria-label on <nav>
 * 2. aria-hidden on decorative icons (bi-basket3-fill brand)
 * 3. aria-controls/aria-expanded/aria-label on hamburger toggle
 */

export default async function Navbar() {
  // Read session cookie via server component
  let role: "anonymous" | "user" | "admin" = "anonymous";

  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("fp_session")?.value;
    if (sessionCookie) {
      // Re-implement session parsing for server component
      const { parseSession } = await import("@/lib/session");
      const parsed = parseSession(sessionCookie);
      if (parsed?.valid && parsed.payload) {
        role = parsed.payload.role;
      }
    }
  } catch {
    // Session parsing failed — default to anonymous
    role = "anonymous";
  }

  return (
    <nav
      className="navbar navbar-expand-lg navbar-dark sticky-top"
      role="navigation"
      aria-label="Main navigation"
    >
      <div className="container">
        {/* Brand — aria-hidden on decorative basket icon (a11y fix #2) */}
        <Link
          className="navbar-brand"
          href="/"
          aria-label="Fresh Picks home"
        >
          <i
            className="bi bi-basket3-fill me-2"
            style={{ color: "var(--accent)" }}
            aria-hidden="true"
          ></i>
          FreshPicks
        </Link>

        {/* Hamburger toggle — aria-controls/aria-expanded/aria-label (a11y fix #3) */}
        <button
          className="navbar-toggler"
          type="button"
          data-bs-toggle="collapse"
          data-bs-target="#navbarNav"
          aria-controls="navbarNav"
          aria-expanded="false"
          aria-label="Toggle navigation"
        >
          <span className="navbar-toggler-icon"></span>
        </button>

        <div className="collapse navbar-collapse" id="navbarNav">
          {/* LEFT side nav links */}
          <ul className="navbar-nav me-auto">
            {role === "user" && (
              <>
                <li className="nav-item">
                  <Link className="nav-link" href="/shop">
                    <i className="bi bi-shop me-1" aria-hidden="true"></i>Shop
                  </Link>
                </li>
                <li className="nav-item">
                  <Link className="nav-link" href="/cart">
                    <i className="bi bi-cart3 me-1" aria-hidden="true"></i>Cart
                  </Link>
                </li>
              </>
            )}

            {role === "admin" && (
              <>
                <li className="nav-item">
                  <Link className="nav-link" href="/admin/inventory">
                    <i className="bi bi-box-seam me-1" aria-hidden="true"></i>Inventory
                  </Link>
                </li>
                <li className="nav-item">
                  <Link className="nav-link" href="/admin/orders">
                    <i className="bi bi-receipt me-1" aria-hidden="true"></i>Orders
                  </Link>
                </li>
                <li className="nav-item">
                  <Link className="nav-link" href="/admin/users">
                    <i className="bi bi-people me-1" aria-hidden="true"></i>Users
                  </Link>
                </li>
                <li className="nav-item">
                  <Link className="nav-link" href="/admin/analytics">
                    <i className="bi bi-bar-chart-line me-1" aria-hidden="true"></i>Analytics
                  </Link>
                </li>
              </>
            )}
          </ul>

          {/* RIGHT side nav links */}
          <ul className="navbar-nav ms-auto">
            {/* Dashboard — user & admin */}
            {(role === "user" || role === "admin") && (
              <li className="nav-item">
                <Link
                  className="nav-link"
                  href={
                    role === "admin" ? "/admin/dashboard" : "/dashboard"
                  }
                >
                  <i
                    className="bi bi-speedometer2 me-1"
                    aria-hidden="true"
                  ></i>
                  Dashboard
                </Link>
              </li>
            )}

            {/* User-only links */}
            {role === "user" && (
              <>
                <li className="nav-item">
                  <Link className="nav-link" href="/profile">
                    <i
                      className="bi bi-person-circle me-1"
                      aria-hidden="true"
                    ></i>
                    Profile
                  </Link>
                </li>
                <li className="nav-item">
                  <Link className="nav-link" href="/orders">
                    <i
                      className="bi bi-box-seam me-1"
                      aria-hidden="true"
                    ></i>
                    My Orders
                  </Link>
                </li>
                <li className="nav-item">
                  <Link className="nav-link" href="/settings/security">
                    <i
                      className="bi bi-gear me-1"
                      aria-hidden="true"
                    ></i>
                    Settings
                  </Link>
                </li>
              </>
            )}

            {/* Logout — logged-in roles */}
            {(role === "user" || role === "admin") && (
              <li className="nav-item">
                <Link className="nav-link text-danger" href="/logout">
                  <i
                    className="bi bi-box-arrow-right me-1"
                    aria-hidden="true"
                  ></i>
                  Logout
                </Link>
              </li>
            )}

            {/* Anonymous: Login + Register */}
            {role === "anonymous" && (
              <>
                <li className="nav-item">
                  <Link className="nav-link" href="/login/user">
                    <i
                      className="bi bi-box-arrow-in-right me-1"
                      aria-hidden="true"
                    ></i>
                    Login
                  </Link>
                </li>
                <li className="nav-item">
                  <Link className="nav-link" href="/register">
                    <i
                      className="bi bi-person-plus me-1"
                      aria-hidden="true"
                    ></i>
                    Register
                  </Link>
                </li>
              </>
            )}
          </ul>
        </div>
      </div>
    </nav>
  );
}

/**
 * GET /logout — Logout page with OQ-2 copy.
 *
 * Displays the exact copy from OQ-2: "End your current session."
 * Uses a form POST to /api/auth/logout to clear the session cookie.
 */

import Link from "next/link";

export const metadata = {
  title: "Logout — FreshPicks",
  description: "End your current session.",
};

export default async function LogoutPage() {
  return (
    <div
      className="min-vh-100 d-flex align-items-center justify-content-center"
      style={{ backgroundColor: "var(--bg-primary)" }}
    >
      <div
        className="card border-0 shadow-lg text-center"
        style={{
          maxWidth: "400px",
          width: "100%",
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-color)",
        }}
      >
        <div className="card-body p-4 p-md-5">
          <h2
            className="mb-3"
            style={{ color: "var(--text-primary)" }}
          >
            Logout
          </h2>
          <p
            className="mb-4"
            style={{ color: "var(--text-muted)" }}
          >
            End your current session.
          </p>

          <form action="/api/auth/logout" method="POST" className="d-inline-block">
            <button
              type="submit"
              className="btn w-100 mb-3"
              style={{
                backgroundColor: "var(--danger)",
                color: "#ffffff",
                fontWeight: "600",
                border: "none",
              }}
              onMouseOver={(e) =>
                (e.currentTarget.style.opacity = "0.85")
              }
              onMouseOut={(e) =>
                (e.currentTarget.style.opacity = "1")
              }
            >
              Logout
            </button>
          </form>

          <Link
            href="/"
            className="d-block text-center"
            style={{ color: "var(--accent-light)" }}
          >
            &larr; Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}

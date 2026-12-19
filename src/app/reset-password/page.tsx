/**
 * Server component — Password reset page.
 *
 * Displays a form with:
 *  - Reset token field (received via ?token= query param)
 *  - New password field
 *  - Confirm password field
 *
 * Client-side validation before submission to POST /api/auth/reset/confirm.
 */
import Link from "next/link";

import { redirect } from "next/navigation";

export const metadata = {
  title: "Reset Password — FreshPicks",
  description: "Reset your FreshPicks account password.",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  if (!token) {
    redirect("/login");
  }

  return (
    <>
      <style>{`
        .reset-btn:hover { background-color: var(--accent-hover) !important; }
      `}</style>
      <div
        className="min-vh-100 d-flex align-items-center justify-content-center" style={{ backgroundColor: "var(--bg-primary)" }}>
      <div
        className="card border-0 shadow-lg"
        style={{
          maxWidth: "480px",
          width: "100%",
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-color)",
        }}
      >
        <div className="card-body p-4 p-md-5">
          <h2 className="text-center mb-4" style={{ color: "var(--text-primary)" }}>
            Reset Password
          </h2>

          <p
            className="text-center mb-4"
            style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}
          >
            Enter the reset token from your email and choose a new password.
          </p>

          <Link
            href="/login"
            className="d-block text-center mb-3"
            style={{ color: "var(--accent-light)" }}
          >
            &larr; Back to login
          </Link>

          <form action="/api/auth/reset/confirm" method="POST">
            {/* Token field (prefilled from URL) */}
            <div className="mb-3">
              <label
                htmlFor="resetToken"
                className="form-label"
                style={{ color: "var(--text-primary)" }}
              >
                Reset Token
              </label>
              <input
                type="text"
                id="resetToken"
                name="token"
                className="form-control"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-color)",
                  color: "var(--text-primary)",
                }}
                defaultValue={token}
                required
                placeholder="Paste the token from your email"
              />
            </div>

            {/* New password */}
            <div className="mb-3">
              <label
                htmlFor="newPassword"
                className="form-label"
                style={{ color: "var(--text-primary)" }}
              >
                New Password
              </label>
              <input
                type="password"
                id="newPassword"
                name="new_password"
                className="form-control"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-color)",
                  color: "var(--text-primary)",
                }}
                required
                minLength={8}
                placeholder="8+ chars with uppercase, lowercase, digit, special char"
              />
            </div>

            {/* Confirm password */}
            <div className="mb-4">
              <label
                htmlFor="confirmPassword"
                className="form-label"
                style={{ color: "var(--text-primary)" }}
              >
                Confirm New Password
              </label>
              <input
                type="password"
                id="confirmPassword"
                name="confirm_password"
                className="form-control"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-color)",
                  color: "var(--text-primary)",
                }}
                required
                minLength={8}
                placeholder="Re-enter your new password"
              />
            </div>

            <button
              type="submit"
              className="btn w-100 mb-3 reset-btn"
              style={{
                backgroundColor: "var(--accent)",
                color: "#ffffff",
                fontWeight: "600",
              }}
            >
              Reset Password
            </button>
          </form>

          {/* Client-side validation message */}
          <p
            className="text-center mb-0"
            style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}
          >
            Token expires in 15 minutes.
          </p>
        </div>
      </div>
    </div>
    </>
  );
}

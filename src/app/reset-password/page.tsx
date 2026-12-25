/**
 * Server component — password reset page (legacy-faithful replica).
 *
 * Legacy (reset_password.html) reads the token from ?token= client-side;
 * a missing token shows the "Invalid reset link. Please request a new
 * password reset." alert and hides the form (L150-156). Next reads
 * searchParams here and passes the token to the colocated client form
 * (./ResetPasswordForm); the invalid-link state renders the same alert
 * without the form. The previous Next page redirected to /login on a
 * missing token — that route 404s (only /login/[role] exists).
 *
 * Structure mirrors login/[role]/page.tsx: server wrapper (metadata +
 * card/header) + client form. Wrapper/card/header classes are shared with
 * the login/register family in ../auth.module.css (the legacy
 * .reset-wrapper/.reset-header rules are identical); the card max-width
 * and strength bar live in ./reset.module.css (shared-first import order).
 */
import Link from "next/link";
import ResetPasswordForm from "./ResetPasswordForm";
import authStyles from "../auth.module.css";
import styles from "./reset.module.css";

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

  return (
    <div className={authStyles["auth-wrapper"]}>
      {/* Legacy .reset-card card (reset_password.html:63) */}
      <div
        className={`card ${authStyles["auth-card"]} ${styles["reset-card"]}`}
      >
        <div className="card-body">
          {/* Page header (legacy L66-71) */}
          <div className={authStyles["auth-header"]}>
            <div style={{ fontSize: "2.5rem", marginBottom: "0.75rem" }}>
              🔑
            </div>
            <h2>Reset Your Password</h2>
            <p>Enter your new password below.</p>
          </div>

          {token ? (
            <ResetPasswordForm token={token} />
          ) : (
            /* Invalid link (legacy L150-156): alert, no form */
            <div className="alert alert-danger" role="alert">
              Invalid reset link. Please request a new password reset.
            </div>
          )}

          {/* Back to login (legacy L125-130) — outside the form container:
              legacy hides only #resetFormContainer on an invalid link
              (L155), so this link stays visible */}
          <div className="text-center mt-3">
            <Link
              href="/login/user"
              className="text-muted"
              style={{ fontSize: "0.85rem" }}
            >
              <i className="bi bi-arrow-left me-1"></i>Back to Login
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

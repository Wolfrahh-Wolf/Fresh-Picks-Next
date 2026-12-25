"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./reset.module.css";

/**
 * Reset-password form — legacy-faithful replica (legacy-fresh-picks/templates/
 * reset_password.html: markup L62-134, JS L138-276). The parent server page
 * passes the token read from ?token=; this component validates the new
 * password in real time with the 5-check strength bar and submits it.
 *
 * Recorded deviations from legacy:
 * 1. Confirm endpoint is /api/auth/reset/confirm — the legacy fetch target
 *    /api/auth/password-reset/confirm (reset_password.html:238) also exists
 *    in Next but requires `email` in the body; only /api/auth/reset/confirm
 *    accepts the legacy {token, new_password} shape. The dual-path drift is
 *    recorded as an out-of-scope API finding.
 * 2. Legacy catch copy "Could not connect to server. Is Flask running?"
 *    (reset_password.html:264) is generalized — Next has no Flask.
 * 3. Missing-token handling (legacy alert + hidden form container,
 *    reset_password.html:150-156) lives in page.tsx; the previous Next page
 *    redirected to /login, which 404s (only /login/[role] exists).
 * 4. Strength label: legacy leaves it empty until the first keystroke
 *    (reset_password.html:96); the initial render here already shows the
 *    score-0 copy "Needs: uppercase, lowercase, digit, special char" — the
 *    exact text legacy computes on the first oninput.
 *
 * ADR-0007: wrapper/card/header shared with the login/register family in
 * ../auth.module.css (legacy .reset-wrapper/.reset-header are identical);
 * card max-width + strength bar here; the submit-button green #2ecc71 is a
 * legacy-only literal (no token match, D-12). A11y: label association,
 * role="alert". Legacy used onclick buttons rather than a <form>, so there
 * is no native validation; Enter on the confirm field submits
 * (reset_password.html:271-275).
 */

type UiAlert = {
  icon: string | null;
  message: string;
  type: "success" | "danger" | "info" | "warning";
};

/* Legacy complexity regex (reset_password.html:225) */
const PW_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

export default function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();

  // Form fields (legacy ids: new_password, confirm_password)
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [alertBox, setAlertBox] = useState<UiAlert | null>(null);
  const [resetting, setResetting] = useState(false);

  // ── Strength bar (legacy updateStrengthBar L167-206): 5-check score →
  // width 0/30/60/80/100% + weak/fair/good/strong class + label.
  const hasUpper = /[A-Z]/.test(newPassword);
  const hasLower = /[a-z]/.test(newPassword);
  const hasDigit = /[0-9]/.test(newPassword);
  const hasSpecial = /[^a-zA-Z0-9]/.test(newPassword);
  const hasLength = newPassword.length >= 8;

  let score = 0;
  if (hasLength) score++;
  if (hasUpper) score++;
  if (hasLower) score++;
  if (hasDigit) score++;
  if (hasSpecial) score++;

  let width = 0;
  let fillClass = styles["strength-weak"];
  let strengthText = "Needs: uppercase, lowercase, digit, special char";

  if (score >= 5) {
    width = 100;
    fillClass = styles["strength-strong"];
    strengthText = "Strong password";
  } else if (score >= 4) {
    width = 80;
    fillClass = styles["strength-good"];
    strengthText = "Good password";
  } else if (score >= 3) {
    width = 60;
    fillClass = styles["strength-fair"];
    strengthText = "Fair — add more character types";
  } else if (score >= 1) {
    width = 30;
    strengthText = "Weak — needs more variety";
  }

  // ── Submit (legacy handleReset L209-268) ──
  const handleReset = async () => {
    setAlertBox(null);

    const pw = newPassword.trim();
    const confirm = confirmPassword.trim();

    // Legacy L214-231: both fields, match, then complexity regex
    if (!pw || !confirm) {
      setAlertBox({
        icon: null,
        message: "Please fill in both password fields.",
        type: "danger",
      });
      return;
    }
    if (pw !== confirm) {
      setAlertBox({
        icon: null,
        message: "Passwords do not match.",
        type: "danger",
      });
      return;
    }
    if (!PW_REGEX.test(pw)) {
      setAlertBox({
        icon: null,
        message:
          "Password must be 8+ characters with uppercase, lowercase, digit, and special character.",
        type: "danger",
      });
      return;
    }

    setResetting(true);

    try {
      const res = await fetch("/api/auth/reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, new_password: pw }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        // Legacy L249-256: success alert + 2s redirect to /login/user
        setAlertBox({
          icon: "bi-check-circle",
          message: "Password reset successful! Redirecting to login...",
          type: "success",
        });
        setTimeout(() => router.push("/login/user"), 2000);
      } else {
        setAlertBox({
          icon: null,
          message: data.message || "Password reset failed. Please try again.",
          type: "danger",
        });
        setResetting(false);
      }
    } catch {
      // Legacy L263-267 — "Is Flask running?" generalized (deviation 2)
      setAlertBox({
        icon: null,
        message: "Could not connect to server. Please try again.",
        type: "danger",
      });
      setResetting(false);
    }
  };

  return (
    <>
      {/* Alert box (legacy #alertBox L74; shown state drops mb-3 via the
          legacy class swap, L161 — same quirk as the register page) */}
      {alertBox && (
        <div
          id="alertBox"
          className={`alert alert-${alertBox.type}`}
          role="alert"
        >
          {alertBox.icon && (
            <i className={`bi ${alertBox.icon} me-1`}></i>
          )}
          {alertBox.message}
        </div>
      )}

      {/* Form container (legacy #resetFormContainer L77-123 — page.tsx
          hides the whole form when the token is missing) */}
      <div>
        {/* New Password (legacy L79-98) */}
        <div className="mb-3">
          <label htmlFor="new_password" className="form-label">
            <i className="bi bi-lock me-1"></i>New Password
          </label>
          <input
            type="password"
            className="form-control"
            id="new_password"
            placeholder="Min. 8 chars with uppercase, lowercase, digit, and special char"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          {/* Strength bar (legacy L91-97) */}
          <div className={styles["strength-bar-container"]}>
            <div className={styles["strength-bar-bg"]}>
              <div
                id="strengthFill"
                className={`${styles["strength-bar-fill"]} ${fillClass}`}
                style={{ width: `${width}%` }}
              ></div>
            </div>
            <div className={styles["strength-label"]} id="strengthLabel">
              {strengthText}
            </div>
          </div>
        </div>

        {/* Confirm New Password (legacy L100-112) — Enter submits (L271-275) */}
        <div className="mb-4">
          <label htmlFor="confirm_password" className="form-label">
            <i className="bi bi-lock-fill me-1"></i>Confirm New Password
          </label>
          <input
            type="password"
            className="form-control"
            id="confirm_password"
            placeholder="Repeat your new password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleReset();
            }}
          />
        </div>

        {/* Submit (legacy L114-122) — green #2ecc71 is a legacy-only
            literal, no design-token match (D-12); the #fff text tokenizes
            to var(--text-bright) per D-12. */}
        <button
          type="button"
          className="btn btn-full"
          id="resetBtn"
          style={{ background: "#2ecc71", color: "var(--text-bright)", border: "none" }}
          disabled={resetting}
          onClick={handleReset}
        >
          {resetting ? (
            <>
              <span className="spinner-sm"></span> Resetting...
            </>
          ) : (
            <>
              <i className="bi bi-key me-2"></i>Reset Password
            </>
          )}
        </button>
      </div>

    </>
  );
}

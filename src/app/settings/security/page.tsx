"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import styles from "./security.module.css";

/**
 * Security Center page — legacy-faithful replica (legacy-fresh-picks/
 * templates/security.html: markup L6-277, JS L283-612). Three-step password
 * change flow: step 1 captures the current password (client-side only — it
 * is sent solely in the final PATCH, legacy L370-374 comment: avoids a
 * brute-force oracle), step 2 captures + validates the new password with the
 * 4-segment strength bar, then the static-backdrop OTP modal sends, resends
 * and verifies the email OTP.
 *
 * Recorded deviations from legacy:
 * 1. OTP maxlength 4 → 6 + placeholder "0 0 0 0 0 0": the legacy 4-digit
 *    field (security.html:250-251) is a legacy bug — the OTP is 6 digits
 *    (src/lib/otp.ts). The register page carries the same adaptation.
 * 2. send-otp/resend envelopes carry no user_email, so the legacy
 *    "OTP sent to <email>." / "OTP resent to <email>." status copy is not
 *    replicable; data.message is shown instead (register deviation-4
 *    precedent).
 * 3. The Next PATCH route never returns otp_error, so the legacy otp_error
 *    branch (security.html:583-592 — inline modal alert + refocus) is
 *    unreachable; the legacy else-branch (L593-601: close modal + main
 *    alert + restore step 1) is the reachable failure path.
 * 4. Role badge/subtitle are static ("User" / "Change your account password
 *    securely."): legacy read localStorage "role" (security.html:300-314);
 *    Next has no localStorage role key and this page is user-only.
 * 5. Success: legacy localStorage.clear() + POST logout + redirect "/"
 *    (security.html:577-581) → Next POSTs /api/auth/logout and redirects
 *    /login/user (no localStorage; keeps the user logged out). The legacy
 *    copy "Redirecting to login..." is kept although legacy itself
 *    redirected to "/" — recorded as out-of-scope legacy drift.
 * 6. PATCH body keeps the Next client_token field (legacy sent `otp`; the
 *    Next route requires client_token — zero server changes per B3 ruling).
 * 7. send-otp/resend bodies are "{}" per legacy (the previous Next page
 *    sent {old_password, new_password} to send-otp; the route reads no
 *    fields).
 * 8. OQ-9: the "Session" logout card is additive (no legacy counterpart) —
 *    kept per ruling, recorded in DESIGN.md at B8. "Back to Profile"
 *    removed (not in legacy).
 *
 * ADR-0007: the legacy template has no style block — everything is inline;
 * the two card overrides that dark-theme.css !important would defeat live in
 * security.module.css as (0,2,0) compound selectors. D-12: legacy hex
 * literals tokenized where a token matches (#fff → var(--text-bright),
 * #1E1E1E → var(--bg-primary)); rgba(244,71,71,0.08) kept with comment.
 * A11y: label association, role="alert", dialog semantics, aria-label on the
 * icon-only back button.
 */

/* Fixed-position modal backdrop (house inline-style pattern, register/
   page.tsx L40-54; z-index 1055 = Bootstrap modal layer). Static backdrop:
   no close on click-outside or Escape (legacy data-bs-backdrop="static" /
   data-bs-keyboard="false", security.html:204-205). */
const MODAL_BACKDROP_STYLE: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1055,
  background: "rgba(0, 0, 0, 0.5)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
  overflowY: "auto",
};

/* Legacy step circle (security.html:63-66, L101-104): 24px danger disc. */
const STEP_CIRCLE_STYLE: React.CSSProperties = {
  width: "24px",
  height: "24px",
  borderRadius: "50%",
  background: "var(--danger)",
  color: "var(--text-bright)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: "0.75rem",
  fontWeight: 700,
  flexShrink: 0,
};

type UiAlert = {
  icon: string | null;
  message: React.ReactNode;
  type: "success" | "danger" | "info" | "warning";
};

export default function SecurityPage() {
  const router = useRouter();

  // Form fields (legacy ids: old_password, new_password, confirm_password,
  // otpInput). The old password is never sent before the final PATCH.
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otp, setOtp] = useState("");
  // Strength label shows static "Needs: ..." copy until the first input
  // (legacy oninput, security.html:117) — register page precedent.
  const [passwordTouched, setPasswordTouched] = useState(false);
  // true once step 2 is revealed (legacy step2Section shown, step1Btn
  // hidden, old_password disabled); resetPasswordFlowUi() sets it back.
  const [advanced, setAdvanced] = useState(false);

  // UI state
  const [mainAlert, setMainAlert] = useState<UiAlert | null>(null);
  const [otpAlert, setOtpAlert] = useState<UiAlert | null>(null);
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otpStatus, setOtpStatus] = useState(
    "We will send the OTP when you continue.",
  );
  const [sendingOtp, setSendingOtp] = useState(false);
  const [changing, setChanging] = useState(false);
  const [resending, setResending] = useState(false);
  const newPasswordRef = useRef<HTMLInputElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);

  // Focus the new-password field 100ms after step 2 is revealed (legacy
  // L388).
  useEffect(() => {
    if (!advanced) return;
    const t = setTimeout(() => newPasswordRef.current?.focus(), 100);
    return () => clearTimeout(t);
  }, [advanced]);

  // Focus the OTP input inside the modal 400ms after it shows (legacy L485).
  useEffect(() => {
    if (!otpModalOpen) return;
    const t = setTimeout(() => otpInputRef.current?.focus(), 400);
    return () => clearTimeout(t);
  }, [otpModalOpen]);

  // ── Strength bar (legacy updateStrengthBar L395-425): 4 flex segments
  // sb1-sb4 fill var(--success) per condition; label lists what's missing.
  const hasUpper = /[A-Z]/.test(newPassword);
  const hasLower = /[a-z]/.test(newPassword);
  const hasDigit = /[0-9]/.test(newPassword);
  const hasSpecial = /[^a-zA-Z0-9]/.test(newPassword);
  const hasLength = newPassword.length >= 8;

  const missing: string[] = [];
  if (!hasLength) missing.push("8+ chars");
  if (!hasUpper) missing.push("uppercase");
  if (!hasLower) missing.push("lowercase");
  if (!hasDigit) missing.push("digit");
  if (!hasSpecial) missing.push("special char");

  const strengthLabelText = !passwordTouched
    ? "Needs: uppercase, lowercase, digit, special char"
    : missing.length === 0
      ? "\u2713 Password meets all requirements"
      : `Still needs: ${missing.join(", ")}`;

  const segmentStyle = (filled: boolean): React.CSSProperties => ({
    height: "4px",
    borderRadius: "2px",
    background: filled ? "var(--success)" : "var(--border-color)",
    transition: "background 0.2s",
  });

  // ── Step 1 → Step 2 (legacy proceedToStep2 L375-389): validation is
  // client-side only; the old password is NOT sent to the server here.
  const proceedToStep2 = () => {
    if (!oldPassword.trim()) {
      setMainAlert({
        icon: null,
        message: "Please enter your current password.",
        type: "danger",
      });
      return;
    }
    setMainAlert(null);
    setAdvanced(true);
  };

  // ── Step 2 → OTP modal (legacy proceedToOtp L431-496) ──
  const proceedToOtp = async () => {
    const newPass = newPassword.trim();
    const confirm = confirmPassword.trim();

    // Legacy L435-458: both fields, match, then the 5 complexity checks
    if (!newPass || !confirm) {
      setMainAlert({
        icon: null,
        message: "Please fill in both new password fields.",
        type: "danger",
      });
      return;
    }
    if (newPass !== confirm) {
      setMainAlert({
        icon: null,
        message: "New passwords do not match.",
        type: "danger",
      });
      return;
    }
    if (!hasLength || !hasUpper || !hasLower || !hasDigit || !hasSpecial) {
      setMainAlert({
        icon: "bi-exclamation-triangle",
        message:
          "Password doesn't meet complexity requirements. Check the indicator above.",
        type: "danger",
      });
      return;
    }

    setSendingOtp(true);

    try {
      // Legacy sends body "{}" (L465-469) — the route reads no fields.
      const res = await fetch("/api/users/me/password/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json();

      if (data.status !== "SUCCESS") {
        setMainAlert({
          icon: "bi-exclamation-triangle",
          message: data.message || "Could not send OTP right now.",
          type: "danger",
        });
        return;
      }

      setMainAlert(null);
      setOtpAlert(null);
      setOtp("");
      // Legacy: `OTP sent to ${result.user_email}.` — no user_email in the
      // Next envelope; data.message shown instead (deviation 2).
      setOtpStatus(data.message || "OTP sent to your registered email.");
      setOtpModalOpen(true);
    } catch {
      setMainAlert({
        icon: "bi-exclamation-triangle",
        message: "Could not send OTP right now. Please try again.",
        type: "danger",
      });
    } finally {
      setSendingOtp(false);
    }
  };

  // ── Resend (legacy resendPasswordChangeOtp L501-536) ──
  const handleResendOtp = async () => {
    setResending(true);
    setOtpStatus("Resending OTP...");

    try {
      const res = await fetch("/api/users/me/password/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        // Legacy: `OTP resent to ${result.user_email}.` (deviation 2).
        setOtpStatus(data.message || "OTP resent to your registered email.");
        setOtpAlert({
          icon: "bi-envelope-check",
          message: "Password OTP resent successfully.",
          type: "info",
        });
      } else {
        setOtpStatus(data.message || "Could not resend OTP.");
        setOtpAlert({
          icon: "bi-exclamation-triangle",
          message: data.message || "Could not resend OTP.",
          type: "warning",
        });
      }
    } catch {
      setOtpStatus("Could not resend OTP right now.");
      setOtpAlert({
        icon: "bi-exclamation-triangle",
        message: "Could not resend OTP right now.",
        type: "warning",
      });
    } finally {
      setResending(false);
    }
  };

  // ── Final step (legacy handleOtpAndChangePassword L543-611): PATCH with
  // old + new + OTP; the route re-verifies everything server-side.
  const handleChangePassword = async () => {
    const entered = otp.trim();

    if (!entered) {
      setOtpAlert({
        icon: null,
        message: "Please enter the OTP.",
        type: "danger",
      });
      return;
    }

    setChanging(true);

    try {
      const res = await fetch("/api/users/me/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          old_password: oldPassword,
          new_password: newPassword,
          client_token: entered,
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setOtpModalOpen(false);
        setMainAlert({
          icon: "bi-check-circle",
          message: (
            <>
              <strong>Password changed successfully!</strong> Redirecting to
              login...
            </>
          ),
          type: "success",
        });
        // Legacy L577-581: localStorage.clear() + POST logout + redirect
        // "/" — Next: POST logout + /login/user (deviation 5).
        setTimeout(async () => {
          try {
            await fetch("/api/auth/logout", { method: "POST" });
          } catch {
            // ignore — redirect regardless (legacy L579)
          }
          router.push("/login/user");
        }, 2200);
      } else {
        // Legacy otp_error branch is unreachable in Next (deviation 3);
        // the else-branch (L593-601) is the failure path: close modal,
        // main alert, restore step 1.
        setOtpModalOpen(false);
        setMainAlert({
          icon: "bi-x-circle",
          message:
            data.message ||
            "Could not change password. Start OTP verification again.",
          type: "danger",
        });
        resetPasswordFlowUi();
      }
    } catch {
      setOtpModalOpen(false);
      setMainAlert({
        icon: null,
        message:
          "Could not change password right now. Start OTP verification again.",
        type: "danger",
      });
      resetPasswordFlowUi();
    } finally {
      setChanging(false);
    }
  };

  // Legacy resetPasswordFlowUi L360-367: restore step 1 (old password
  // editable again, Continue visible, step 2 hidden) + reset the verify
  // button state.
  const resetPasswordFlowUi = () => {
    setAdvanced(false);
    setChanging(false);
  };

  // OQ-9 logout card handler (kept from the previous page; additive
  // element — deviation 8).
  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore — redirect regardless
    }
    router.replace("/login/user");
  };

  return (
    <div className="container py-4">
      {/* Page heading (legacy L8-27) */}
      <div className="d-flex align-items-center mb-4">
        <button
          type="button"
          className="btn btn-secondary btn-sm me-3"
          aria-label="Go back"
          onClick={() => router.back()}
        >
          <i className="bi bi-arrow-left"></i>
        </button>
        <div>
          <h3 className="mb-0 text-bright">
            {/* Red shield: "security = danger red" design rule (legacy
                L15-18 comment) */}
            <i
              className="bi bi-shield-lock-fill me-2"
              style={{ color: "var(--danger)" }}
            ></i>
            Security Center
          </h3>
          <p
            className="text-muted mb-0"
            style={{ fontSize: "0.85rem" }}
          >
            {/* Legacy #roleSubtitle span (security.html:24) — legacy JS
                rewrites it from localStorage; static here (deviation 4) */}
            <span id="roleSubtitle">
              Change your account password securely.
            </span>
          </p>
        </div>
      </div>

      <div className="row justify-content-center">
        <div className="col-lg-6 col-md-8">
          {/* Main security card (legacy L32-49): danger top border +
              red-tinted header via security.module.css compound selectors */}
          <div className={`card ${styles.securityCard}`}>
            <div className={`card-header ${styles.securityCardHeader}`}>
              <div className="d-flex align-items-center gap-2">
                <i
                  className="bi bi-lock-fill"
                  style={{ color: "var(--danger)" }}
                ></i>
                <span className="text-bright fw-semibold">
                  Change Password
                </span>
                {/* Static User badge (legacy L43-47 + L309-314): legacy
                    drove this from localStorage "role" — deviation 4 */}
                <span
                  className="badge ms-auto"
                  id="roleBadge"
                  style={{
                    background: "var(--success)",
                    color: "var(--bg-primary)",
                  }}
                >
                  User
                </span>
              </div>
            </div>

            <div className="card-body p-4">
              {/* Main alert (legacy #mainAlertBox L54; shown state drops
                  mb-4 via the legacy class swap, L339 — same quirk as the
                  register page) */}
              {mainAlert && (
                <div
                  id="mainAlertBox"
                  className={`alert alert-${mainAlert.type}`}
                  role="alert"
                >
                  {mainAlert.icon && (
                    <i className={`bi ${mainAlert.icon} me-1`}></i>
                  )}
                  {mainAlert.message}
                </div>
              )}

              {/* ══════════════════════════════════════
                  STEP 1: Current Password (legacy L56-89)
                  ══════════════════════════════════════ */}
              <div id="step1Section">
                <div className="d-flex align-items-center gap-2 mb-3">
                  <div style={STEP_CIRCLE_STYLE}>1</div>
                  <span className="text-bright fw-semibold">
                    Verify Current Password
                  </span>
                </div>

                <div className="mb-3">
                  <label htmlFor="old_password" className="form-label">
                    <i className="bi bi-lock me-1"></i>Current Password
                  </label>
                  <input
                    type="password"
                    className="form-control"
                    id="old_password"
                    placeholder="Enter your current password"
                    autoFocus
                    disabled={advanced}
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    onKeyDown={(e) => {
                      // Legacy L317-319: Enter proceeds to step 2.
                      if (e.key === "Enter") proceedToStep2();
                    }}
                  />
                </div>

                {!advanced && (
                  <button
                    type="button"
                    className="btn btn-full"
                    id="step1Btn"
                    style={{
                      background: "var(--danger)",
                      color: "var(--text-bright)",
                      border: "none",
                    }}
                    onClick={proceedToStep2}
                  >
                    <i className="bi bi-arrow-right me-2"></i>Continue
                  </button>
                )}
              </div>
              {/* End Step 1 */}

              {/* ══════════════════════════════════════
                  STEP 2: New Password (legacy L91-154)
                  Hidden initially, revealed after step 1
                  ══════════════════════════════════════ */}
              {advanced && (
                <div id="step2Section">
                  <hr
                    style={{
                      borderColor: "var(--border-color)",
                      margin: "1.5rem 0",
                    }}
                  />

                  <div className="d-flex align-items-center gap-2 mb-3">
                    <div style={STEP_CIRCLE_STYLE}>2</div>
                    <span className="text-bright fw-semibold">
                      Set New Password
                    </span>
                  </div>

                  {/* New Password field with live strength bar (legacy
                      L108-132) */}
                  <div className="mb-3">
                    <label htmlFor="new_password" className="form-label">
                      <i className="bi bi-lock-fill me-1"></i>New Password
                    </label>
                    <input
                      type="password"
                      className="form-control"
                      id="new_password"
                      placeholder="Min. 8 chars"
                      ref={newPasswordRef}
                      value={newPassword}
                      onChange={(e) => {
                        setPasswordTouched(true);
                        setNewPassword(e.target.value);
                      }}
                    />
                    {/* Password strength bar (4 segments, legacy L118-128) */}
                    <div className="mt-2 d-flex gap-1" id="strengthBar">
                      <div
                        className="flex-fill"
                        id="sb1"
                        style={segmentStyle(hasUpper)}
                      ></div>
                      <div
                        className="flex-fill"
                        id="sb2"
                        style={segmentStyle(hasLower)}
                      ></div>
                      <div
                        className="flex-fill"
                        id="sb3"
                        style={segmentStyle(hasDigit)}
                      ></div>
                      <div
                        className="flex-fill"
                        id="sb4"
                        style={segmentStyle(hasSpecial)}
                      ></div>
                    </div>
                    <div
                      className="form-text"
                      id="strengthLabel"
                      style={{
                        color:
                          passwordTouched && missing.length === 0
                            ? "var(--success)"
                            : "var(--text-muted)",
                      }}
                    >
                      {strengthLabelText}
                    </div>
                  </div>

                  {/* Confirm Password (legacy L134-143) */}
                  <div className="mb-4">
                    <label htmlFor="confirm_password" className="form-label">
                      <i className="bi bi-lock-fill me-1"></i>Confirm New
                      Password
                    </label>
                    <input
                      type="password"
                      className="form-control"
                      id="confirm_password"
                      placeholder="Repeat new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>

                  {/* This button opens the OTP modal (legacy L145-151) */}
                  <button
                    type="button"
                    className="btn btn-full"
                    id="step2Btn"
                    style={{
                      background: "var(--danger)",
                      color: "var(--text-bright)",
                      border: "none",
                    }}
                    disabled={sendingOtp}
                    onClick={proceedToOtp}
                  >
                    {sendingOtp ? (
                      <>
                        <span className="spinner-sm"></span> Sending OTP...
                      </>
                    ) : (
                      <>
                        <i className="bi bi-key me-2"></i>Verify with OTP
                      </>
                    )}
                  </button>
                </div>
              )}
              {/* End Step 2 */}

              {/* Rules reminder (legacy L156-170) */}
              <div
                className="mt-4 p-3"
                style={{
                  background: "var(--bg-elevated)",
                  borderRadius: "var(--radius)",
                  borderLeft: "3px solid var(--danger)",
                }}
              >
                <div
                  style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}
                >
                  <strong className="text-bright">
                    Password Requirements:
                  </strong>
                  <ul
                    className="mb-0 mt-1"
                    style={{ paddingLeft: "1.2rem" }}
                  >
                    <li>Minimum 8 characters</li>
                    <li>At least 1 uppercase letter (A-Z)</li>
                    <li>At least 1 lowercase letter (a-z)</li>
                    <li>At least 1 digit (0-9)</li>
                    <li>At least 1 special character (!@#$%...)</li>
                  </ul>
                </div>
              </div>

              {/* Forgot password note (legacy L172-182) */}
              <div
                className="mt-3 p-3"
                style={{
                  background: "var(--bg-elevated)",
                  borderRadius: "var(--radius)",
                  borderLeft: "3px solid var(--accent)",
                }}
              >
                <div
                  style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}
                >
                  <i className="bi bi-info-circle me-1"></i>
                  If you&apos;ve forgotten your current password and
                  can&apos;t log in, use the{" "}
                  <Link href="/reset-password" className="text-decoration-none">
                    Forgot Password
                  </Link>{" "}
                  link on the login page instead of changing it here.
                </div>
              </div>
            </div>
          </div>
          {/* End Main Security Card */}
        </div>
      </div>

      {/* Logout card — additive Next element, not in legacy (OQ-9; kept
          per ruling, recorded in DESIGN.md at B8). Tokenized per D-12. */}
      <div className="card mt-4">
        <div className="card-body">
          <h5 className="card-title" style={{ color: "var(--danger)" }}>
            Session
          </h5>
          <p className="card-text">End your current session.</p>
          <button
            type="button"
            className="btn"
            style={{
              background: "var(--danger)",
              color: "var(--text-bright)",
              border: "none",
            }}
            onClick={handleLogout}
          >
            Logout
          </button>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════
          OTP VERIFICATION MODAL (legacy #otpModal L202-276)
          Opens when step 2 is complete and the server has emailed an OTP.
          Static backdrop — cannot be dismissed without verifying or
          resending. React-state overlay (house pattern, register/page.tsx
          L580-688) keeping the legacy Bootstrap inner classes.
          ══════════════════════════════════════════════════════ */}
      {otpModalOpen && (
        <div style={MODAL_BACKDROP_STYLE}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="securityOtpModalLabel"
            style={{ width: "100%", maxWidth: "500px" }}
          >
            <div
              className="modal-content"
              style={{
                background: "var(--bg-surface)",
                border: "1px solid var(--danger)",
                borderRadius: "var(--radius-lg)",
              }}
            >
              {/* Modal header — red accent for the security context (legacy
                  L214-222). rgba(244,71,71,0.08) is a legacy-only literal
                  (8% of --danger), no token equivalent (D-12). */}
              <div
                className="modal-header"
                style={{
                  borderBottom: "1px solid var(--border-color)",
                  background: "rgba(244, 71, 71, 0.08)",
                }}
              >
                <h5 className="modal-title" id="securityOtpModalLabel">
                  <i
                    className="bi bi-shield-lock me-2"
                    style={{ color: "var(--danger)" }}
                  ></i>
                  Security Verification
                </h5>
              </div>

              {/* Modal body (legacy L224-253) */}
              <div className="modal-body p-4">
                {/* OTP delivery status (legacy L227-238) */}
                <div className="alert alert-info mb-4">
                  <strong>
                    <i className="bi bi-envelope-check me-1"></i>
                    Email Verification Required
                  </strong>
                  <br />
                  <span
                    style={{
                      fontSize: "0.82rem",
                      color: "var(--text-muted)",
                    }}
                  >
                    We will send a one-time password to your registered email
                    address. The code remains valid for 10 minutes.
                  </span>
                  <div
                    id="otpStatusText"
                    className="mt-2"
                    style={{
                      fontSize: "0.82rem",
                      color: "var(--text-muted)",
                    }}
                  >
                    {otpStatus}
                  </div>
                </div>

                {/* OTP alert (wrong OTP, resend results) — legacy
                    #otpAlertBox L241, same class-swap quirk */}
                {otpAlert && (
                  <div
                    id="otpAlertBox"
                    className={`alert alert-${otpAlert.type}`}
                    role="alert"
                  >
                    {otpAlert.icon && (
                      <i className={`bi ${otpAlert.icon} me-1`}></i>
                    )}
                    {otpAlert.message}
                  </div>
                )}

                {/* OTP input (legacy L243-251): maxlength 4 → 6 (legacy
                    bug — the OTP is 6 digits per src/lib/otp.ts;
                    deviation 1); otp-field kept as the legacy hook (no CSS
                    definition exists anywhere — register precedent) */}
                <label htmlFor="otpInput" className="form-label">
                  <i className="bi bi-key me-1"></i>Enter OTP
                </label>
                <input
                  type="text"
                  className="form-control otp-field"
                  id="otpInput"
                  ref={otpInputRef}
                  placeholder="0 0 0 0 0 0"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  onKeyDown={(e) => {
                    // Legacy L322-324: Enter verifies from the input.
                    if (e.key === "Enter") handleChangePassword();
                  }}
                />
              </div>

              {/* Modal footer (legacy L255-272): buttons inline-styled per
                  legacy (NOT register's btn-secondary/btn-primary). Note:
                  dark-theme's `.modal-footer .btn` white !important
                  overrides the resend inline muted color in BOTH apps —
                  same computed result as legacy. */}
              <div
                className="modal-footer"
                style={{ borderTop: "1px solid var(--border-color)" }}
              >
                <button
                  type="button"
                  className="btn"
                  id="resendOtpBtn"
                  style={{
                    background: "var(--bg-elevated)",
                    color: "var(--text-muted)",
                  }}
                  disabled={resending}
                  onClick={handleResendOtp}
                >
                  <i className="bi bi-arrow-repeat me-1"></i>Resend OTP
                </button>
                <button
                  type="button"
                  className="btn"
                  id="verifyOtpBtn"
                  style={{
                    background: "var(--danger)",
                    color: "var(--text-bright)",
                    border: "none",
                  }}
                  disabled={changing}
                  onClick={handleChangePassword}
                >
                  {changing ? (
                    <>
                      <span className="spinner-sm"></span> Changing...
                    </>
                  ) : (
                    <>
                      <i className="bi bi-check-circle me-1"></i>
                      Verify &amp; Change Password
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

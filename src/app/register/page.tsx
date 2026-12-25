"use client";

import { useState, FormEvent, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import authStyles from "../auth.module.css";
import styles from "./register.module.css";

/**
 * Registration page — legacy-faithful replica (legacy-fresh-picks/templates/
 * register.html: markup L43-271, JS L287-591): full form up front with the
 * 4-segment password strength bar, then the static-backdrop OTP modal.
 *
 * Recorded deviations from legacy:
 * 1. Verify endpoint is /api/auth/verify-otp with {otp, role:"user"} — the
 *    legacy /api/auth/register/verify route does not exist in Next (the
 *    route derives the register purpose from the flow cookie).
 * 2. Verify success redirects to the dashboard (legacy → /login/user, and the
 *    legacy copy said "Redirecting to login..."); recorded 2026-12-25.
 * 3. The legacy restart_required branch (register.html L504-514) cannot be
 *    replicated — Next verify-otp has no such flag.
 * 4. Resend response is message-only (no user_email), so the legacy
 *    "OTP resent to <email>." template is not replicable; data.message is
 *    shown instead.
 * 5. 6-digit OTP (legacy 4-digit): modal label, placeholder and maxlength
 *    adapted 4 → 6.
 * 6. Client-side validatePassword/validateEmail gates removed: legacy had no
 *    complexity check on the client (register.html L432 — the server enforces
 *    it) and only tested "@" + "." (L415); the restored strength bar gives
 *    the same guidance.
 * 7. Legacy sanitizeAddress comma-stripping (L367-380) NOT replicated — out
 *    of B3 scope, recorded as follow-up.
 * 8. autoComplete="new-password" kept on the password fields (invisible
 *    Next addition, password-manager friendly; legacy had none).
 *
 * ADR-0007: card/wrapper styles in auth.module.css + register.module.css; no
 * inline hex. A11y: label association, role="alert", dialog semantics.
 */

/* Fixed-position modal backdrop (house inline-style pattern, OrdersPageClient
   L166-176; z-index 1055 = Bootstrap modal layer). Static backdrop: no close
   on click-outside or Escape (legacy data-bs-backdrop="static" /
   data-bs-keyboard="false", register.html L201-207). */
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

type UiAlert = {
  icon: string | null;
  message: string;
  type: "success" | "danger" | "info" | "warning";
};

export default function RegisterPage() {
  const router = useRouter();

  // Form fields (legacy ids: full_name, email, phone, username, door,
  // street, area, pincode, password, confirm_password)
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  const [door, setDoor] = useState("");
  const [street, setStreet] = useState("");
  const [area, setArea] = useState("");
  const [pincode, setPincode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  // Legacy strength label shows static "Needs: ..." copy until the first
  // input event (oninput), then switches to the computed text.
  const [passwordTouched, setPasswordTouched] = useState(false);

  // UI state
  const [alertBox, setAlertBox] = useState<UiAlert | null>(null);
  const [otpAlertBox, setOtpAlertBox] = useState<UiAlert | null>(null);
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const otpInputRef = useRef<HTMLInputElement>(null);

  // Focus the OTP input inside the modal 400ms after it shows (legacy L458).
  useEffect(() => {
    if (!otpModalOpen) return;
    const t = setTimeout(() => otpInputRef.current?.focus(), 400);
    return () => clearTimeout(t);
  }, [otpModalOpen]);

  // ── Strength bar (legacy updateStrengthBar L321-354): 4 flex segments
  // sb1-sb4 fill var(--success) per condition; label lists what's missing.
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^a-zA-Z0-9]/.test(password);
  const hasLength = password.length >= 8;

  const missing: string[] = [];
  if (!hasLength) missing.push("8+ chars");
  if (!hasUpper) missing.push("uppercase");
  if (!hasLower) missing.push("lowercase");
  if (!hasDigit) missing.push("digit");
  if (!hasSpecial) missing.push("special char");

  const allMet = missing.length === 0;
  const strengthLabelText = !passwordTouched
    ? "Needs: uppercase, lowercase, digit, special char (!@#$...)"
    : allMet
      ? "\u2713 Password meets all requirements"
      : `Still needs: ${missing.join(", ")}`;

  const segmentStyle = (filled: boolean): React.CSSProperties => ({
    height: "4px",
    borderRadius: "2px",
    background: filled ? "var(--success)" : "var(--border-color)",
    transition: "background 0.2s",
  });

  // ── Register submit (legacy handleRegister L393-474) ──
  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setAlertBox(null);

    const fn = fullName.trim();
    const em = email.trim();
    const ph = phone.trim();
    const un = username.trim();
    const pw = password.trim();
    const confirm = confirmPassword.trim();
    const dr = door.trim();
    const st = street.trim();
    const ar = area.trim();
    const pc = pincode.trim();

    // Step 2a: no field may be empty (legacy L409-412)
    if (!fn || !em || !ph || !un || !dr || !st || !ar || !pc || !pw || !confirm) {
      setAlertBox({
        icon: "bi-exclamation-triangle",
        message: "Please fill in all fields.",
        type: "danger",
      });
      return;
    }

    // Step 2b: legacy "@" + "." check only (L415-418; complexity is
    // enforced server-side per L432)
    if (!em.includes("@") || !em.includes(".")) {
      setAlertBox({
        icon: null,
        message: "Please enter a valid email address.",
        type: "danger",
      });
      return;
    }

    // Step 2c: passwords match (L421-424)
    if (pw !== confirm) {
      setAlertBox({
        icon: "bi-exclamation-triangle",
        message: "Passwords do not match.",
        type: "danger",
      });
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: un,
          password: pw,
          full_name: fn,
          email: em,
          phone: ph,
          door: dr,
          street: st,
          area: ar,
          pincode: pc,
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        // Registration saved — open the OTP modal (legacy L445-458): clear
        // the form alert, reset the OTP field, set the modal banner.
        setAlertBox(null);
        setOtp("");
        setOtpAlertBox(
          data.otp_sent
            ? {
                icon: "bi-envelope-check",
                message: `${data.otp_message} (${data.user_email})`,
                type: "info",
              }
            : {
                icon: "bi-exclamation-triangle",
                message: data.otp_message,
                type: "warning",
              }
        );
        setOtpModalOpen(true);
      } else {
        // Server-side error (complexity failure, duplicate username, ...)
        setAlertBox({
          icon: "bi-x-circle",
          message: data.message || "Registration failed.",
          type: "danger",
        });
      }
    } catch {
      setAlertBox({
        icon: null,
        message: "Server error. Is Flask running?",
        type: "danger",
      });
    } finally {
      setLoading(false);
    }
  };

  // ── OTP verify (legacy handleOtpVerify L482-544; Next endpoint per
  // deviation 1) ──
  const handleOtpVerify = async () => {
    const entered = otp.trim();

    if (!entered) {
      setOtpAlertBox({
        icon: null,
        message: "Please enter the OTP code.",
        type: "danger",
      });
      return;
    }

    setVerifying(true);
    let isVerified = false;

    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          otp: entered,
          role: "user",
        }),
      });
      const data = await res.json();

      if (data.status !== "SUCCESS") {
        // Legacy restart_required branch (L504-514) not replicable —
        // deviation 3.
        setOtpAlertBox({
          icon: "bi-x-circle",
          message: data.message || "OTP verification failed.",
          type: "danger",
        });
        setOtp("");
        otpInputRef.current?.focus();
        return;
      }

      // Deviation 2: dashboard redirect + "dashboard" copy (legacy said
      // "login" and sent the user to /login/user).
      setOtpAlertBox({
        icon: "bi-check-circle",
        message: "Verified! Redirecting to dashboard...",
        type: "success",
      });
      isVerified = true;

      setTimeout(() => router.replace(data.redirect), 1800);
    } catch {
      setOtpAlertBox({
        icon: "bi-exclamation-triangle",
        message: "Could not verify OTP right now. Please try again.",
        type: "warning",
      });
    } finally {
      if (!isVerified) setVerifying(false);
    }
  };

  // ── Resend (legacy resendRegisterOtp L546-572; "{}" body required by the
  // Next route; message-only response per deviation 4) ──
  const handleResendOtp = async () => {
    setResending(true);

    try {
      const res = await fetch("/api/auth/register/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json();

      setOtpAlertBox(
        data.status === "SUCCESS"
          ? { icon: "bi-envelope-check", message: data.message, type: "info" }
          : {
              icon: "bi-exclamation-triangle",
              message: data.message || "Could not resend OTP.",
              type: "warning",
            }
      );
    } catch {
      setOtpAlertBox({
        icon: "bi-exclamation-triangle",
        message: "Could not resend OTP right now.",
        type: "warning",
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <div
      className={`${authStyles["auth-wrapper"]} ${styles["auth-wrapper"]}`}
    >
      <div className={`card ${authStyles["auth-card"]} ${styles["auth-card"]}`}>
        <div className="card-body">
          {/* ── Page Header (legacy register.html:48-52) ── */}
          <div className={authStyles["auth-header"]}>
            <div style={{ fontSize: "2rem", marginBottom: "0.75rem" }}>📝</div>
            <h2>Create Account</h2>
            <p>Join FreshPicks for fresh groceries at your doorstep.</p>
          </div>

          {/* ── Alert box (legacy showAlert L299-304: innerHTML with icon,
              class swap `alert alert-${type}` drops mb-3 — replicated) ── */}
          {alertBox && (
            <div
              id="alertBox"
              className={`alert alert-${alertBox.type}`}
              role="alert"
            >
              {alertBox.icon && <i className={`bi ${alertBox.icon} me-1`}></i>}
              {alertBox.message}
            </div>
          )}

          {/* ── Registration form (legacy div#regForm L60-180). noValidate:
              legacy used a plain div, so native constraint validation never
              fired — the JS alerts below own every message. ── */}
          <form id="regForm" noValidate onSubmit={handleRegister}>
            <div className="row g-3">
              {/* Full Name */}
              <div className="col-12">
                <label htmlFor="full_name" className="form-label">
                  <i className="bi bi-person-badge me-1"></i>Full Name
                </label>
                <input
                  type="text"
                  className="form-control"
                  id="full_name"
                  placeholder="e.g., Yashwanth A"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>

              {/* Email */}
              <div className="col-12">
                <label htmlFor="email" className="form-label">
                  <i className="bi bi-envelope me-1"></i>Email Address
                </label>
                <input
                  type="email"
                  className="form-control"
                  id="email"
                  placeholder="e.g., yashwanth@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <div className="form-text text-muted">
                  Used for OTP and account recovery.
                </div>
              </div>

              {/* Phone */}
              <div className="col-md-6">
                <label htmlFor="phone" className="form-label">
                  <i className="bi bi-telephone me-1"></i>Phone Number
                </label>
                <input
                  type="tel"
                  className="form-control"
                  id="phone"
                  placeholder="e.g., 6382717541"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>

              {/* Username */}
              <div className="col-md-6">
                <label htmlFor="username" className="form-label">
                  <i className="bi bi-at me-1"></i>Username
                </label>
                <input
                  type="text"
                  className="form-control"
                  id="username"
                  placeholder="Choose a username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>

              {/* Address - split into 4 sub-fields */}
              <div className="col-12">
                <label className="form-label">
                  <i className="bi bi-geo-alt me-1"></i>Address
                </label>
              </div>

              <div className="col-md-5">
                <input
                  type="text"
                  className="form-control"
                  id="door"
                  placeholder="Door No (e.g., No 11 - Flat No FF2)"
                  value={door}
                  onChange={(e) => setDoor(e.target.value)}
                />
              </div>

              <div className="col-md-7">
                <input
                  type="text"
                  className="form-control"
                  id="street"
                  placeholder="Street Name (e.g., Elumalai Street)"
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                />
              </div>

              <div className="col-md-7">
                <input
                  type="text"
                  className="form-control"
                  id="area"
                  placeholder="Area (e.g., West Tambaram)"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                />
              </div>

              <div className="col-md-5">
                <input
                  type="text"
                  className="form-control"
                  id="pincode"
                  placeholder="PIN Code (e.g., 600045)"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                />
              </div>

              {/* Password + real-time 4-segment strength bar */}
              <div className="col-md-6">
                <label htmlFor="password" className="form-label">
                  <i className="bi bi-lock me-1"></i>Password
                </label>
                <input
                  type="password"
                  className="form-control"
                  id="password"
                  placeholder="Min. 8 chars"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setPasswordTouched(true);
                  }}
                />
                {/* 4 segments: Upper, Lower, Digit, Special */}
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
                      passwordTouched && allMet
                        ? "var(--success)"
                        : "var(--text-muted)",
                  }}
                >
                  {strengthLabelText}
                </div>
              </div>

              {/* Confirm Password */}
              <div className="col-md-6">
                <label htmlFor="confirm_password" className="form-label">
                  <i className="bi bi-lock-fill me-1"></i>Confirm Password
                </label>
                <input
                  type="password"
                  className="form-control"
                  id="confirm_password"
                  placeholder="Repeat password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </div>
            {/* End row */}

            {/* Submit Button (legacy setLoading L427-429: spinner-sm +
                "Processing..." while in flight) */}
            <button
              type="submit"
              className="btn btn-primary btn-full mt-4"
              id="registerBtn"
              disabled={loading}
            >
              {loading ? (
                <>
                  <span className="spinner-sm"></span> Processing...
                </>
              ) : (
                <>
                  <i className="bi bi-send me-2"></i>Register
                </>
              )}
            </button>

            <div className="text-center mt-3">
              <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                Already have an account?{" "}
                <Link href="/login/user">Sign in</Link>
              </p>
            </div>
          </form>
          {/* End registration form */}
        </div>
      </div>

      {/* ── OTP Verification modal (legacy #otpModal L201-271): static
          backdrop — cannot be dismissed without verifying or resending; the
          form stays visible beneath. React-state overlay (house pattern,
          OrdersPageClient L803-839) keeping the legacy Bootstrap inner
          classes. ── */}
      {otpModalOpen && (
        <div style={MODAL_BACKDROP_STYLE}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="otpModalLabel"
            style={{ width: "100%", maxWidth: "500px" }}
          >
            <div
              className="modal-content"
              style={{
                background: "var(--bg-surface)",
                border: "1px solid var(--border-color)",
                borderRadius: "var(--radius-lg)",
              }}
            >
              {/* Modal header */}
              <div
                className="modal-header"
                style={{ borderBottom: "1px solid var(--border-color)" }}
              >
                <h5 className="modal-title" id="otpModalLabel">
                  <i
                    className="bi bi-phone me-2"
                    style={{ color: "var(--accent)" }}
                  ></i>
                  OTP Verification
                </h5>
              </div>

              {/* Modal body */}
              <div className="modal-body">
                {/* OTP delivery banner */}
                <div className="alert alert-info mb-4">
                  <strong>
                    <i className="bi bi-envelope-check me-1"></i>
                    Verification Code Sent
                  </strong>
                  <br />
                  <span className="text-muted" style={{ fontSize: "0.85rem" }}>
                    We have sent a one-time password to your registered email
                    address. The code remains valid for 10 minutes.
                  </span>
                </div>

                {/* OTP alert (wrong OTP, resend results) — legacy
                    showOtpAlert L578-583, same class-swap quirk */}
                {otpAlertBox && (
                  <div
                    id="otpAlertBox"
                    className={`alert alert-${otpAlertBox.type}`}
                    role="alert"
                  >
                    {otpAlertBox.icon && (
                      <i className={`bi ${otpAlertBox.icon} me-1`}></i>
                    )}
                    {otpAlertBox.message}
                  </div>
                )}

                {/* OTP input (6-digit adaptation of the legacy 4-digit
                    field — deviation 5; otp-field kept as the legacy hook) */}
                <label htmlFor="otpInput" className="form-label">
                  <i className="bi bi-key me-1"></i>Enter the 6-Digit OTP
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
                    // Legacy L586-590: Enter verifies from the input.
                    if (e.key === "Enter") handleOtpVerify();
                  }}
                />
              </div>

              {/* Modal footer */}
              <div
                className="modal-footer"
                style={{ borderTop: "1px solid var(--border-color)" }}
              >
                <button
                  type="button"
                  className="btn btn-secondary"
                  id="resendOtpBtn"
                  disabled={resending}
                  onClick={handleResendOtp}
                >
                  <i className="bi bi-arrow-repeat me-1"></i>Resend OTP
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  id="verifyOtpBtn"
                  disabled={verifying}
                  onClick={handleOtpVerify}
                >
                  <i className="bi bi-check-circle me-1"></i>Verify &amp; Complete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
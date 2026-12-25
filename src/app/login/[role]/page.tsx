"use client";

import { useState, FormEvent, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import authStyles from "../../auth.module.css";
import styles from "./login.module.css";

/**
 * Login page — legacy-faithful replica (legacy-fresh-picks/templates/login.html:
 * markup L64-168, JS L186-308) with the intentional Next.js two-step OTP flow.
 *
 * Step 1: username + password → POST /api/auth/login/[role] (legacy markup,
 *         copy, alert + spinner button states).
 * Step 2: OTP input → POST /api/auth/verify-otp → redirect to dashboard
 *         (intentional Next deviation — legacy had no login OTP step).
 *
 * Recorded deviations from legacy:
 * 1. Two-step OTP login (intentional, approved): legacy showed
 *    "Login successful! Redirecting..." + 800ms delay, then redirected.
 * 2. No localStorage writes (legacy L276-278): Next uses server-side sessions.
 * 3. Endpoint shape: legacy POSTed {username, password, role} to
 *    /api/auth/login; Next routes by path (/api/auth/login/[role]).
 * 4. Legacy copy kept verbatim per the replica ruling, including the
 *    "Is Flask running?" network-error string (legacy L295).
 *
 * ADR-0007: card/wrapper styles in auth.module.css + login.module.css; no
 * inline hex (dark-theme.css + globals.css own form/button/alert theming).
 * A11y: label association, role="alert", legacy autofocus preserved.
 */

type AlertState = { message: string; type: "success" | "danger" };

function useResolvedParams<T>(paramsPromise: Promise<T>): T | null {
  const [resolved, setResolved] = useState<T | null>(null);
  useEffect(() => {
    paramsPromise.then(setResolved);
  }, [paramsPromise]);
  return resolved;
}

export default function LoginPage({
  params,
}: {
  params: Promise<{ role: string }>;
}) {
  const resolvedParams = useResolvedParams(params);
  const role = resolvedParams?.role || "";
  const isAdmin = role === "admin";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const [alertBox, setAlertBox] = useState<AlertState | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAlertBox(null);

    const trimmedUsername = username.trim();
    const trimmedPassword = password.trim();

    if (!trimmedUsername || !trimmedPassword) {
      setAlertBox({
        message: "Please enter both username and password.",
        type: "danger",
      });
      return;
    }

    setLoading(true);

    try {
      const res = await fetch(`/api/auth/login/${role}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: trimmedUsername,
          password: trimmedPassword,
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        // Intentional two-step flow: move to the OTP step instead of the
        // legacy success alert + 800ms redirect (deviation 1 above).
        setStep(2);
      } else {
        setAlertBox({
          message: data.message || "Login failed. Please try again.",
          type: "danger",
        });
      }
    } catch {
      setAlertBox({
        message: "Could not connect to server. Is Flask running?",
        type: "danger",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    setAlertBox(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          otp,
          role: role || "user",
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        router.replace(data.redirect);
      } else {
        setAlertBox({ message: data.message || "Invalid OTP", type: "danger" });
      }
    } catch {
      setAlertBox({ message: "Network error. Please try again.", type: "danger" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`${authStyles["auth-wrapper"]} ${styles["auth-wrapper"]}`}
    >
      <div className={`card ${authStyles["auth-card"]} ${styles["auth-card"]}`}>
        <div className="card-body">
          {/* ── Page Header (legacy login.html:69-84) ── */}
          <div className={authStyles["auth-header"]}>
            {/* Icon changes based on role */}
            <div style={{ fontSize: "2.5rem", marginBottom: "0.75rem" }}>
              {isAdmin ? "🛡️" : "🛒"}
            </div>
            <h2>{isAdmin ? "Admin Login" : "User Login"}</h2>
            <p>
              {isAdmin
                ? "Sign in to the administrator dashboard."
                : "Welcome back! Sign in to your account."}
            </p>
          </div>
          {/* End Header */}

          {/* ── Alert Box (legacy showAlert L195-203: textContent, class
              swap `alert alert-${type}` — the legacy swap drops mb-3,
              replicated) ── */}
          {alertBox && (
            <div
              id="alertBox"
              className={`alert alert-${alertBox.type}`}
              role="alert"
            >
              {alertBox.message}
            </div>
          )}

          {step === 1 ? (
            <form onSubmit={handleLogin}>
              {/* Username Field */}
              <div className="mb-3">
                <label htmlFor="username" className="form-label">
                  <i className="bi bi-person me-1"></i>Username
                </label>
                <input
                  type="text"
                  className="form-control"
                  id="username"
                  placeholder="Enter your username"
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>

              {/* Password Field (Enter submits — legacy L304-308 keypress
                  shortcut replicated by native form submission) */}
              <div className="mb-4">
                <label htmlFor="password" className="form-label">
                  <i className="bi bi-lock me-1"></i>Password
                </label>
                <input
                  type="password"
                  className="form-control"
                  id="password"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>

              {/* Submit Button (legacy setLoading L212-223: spinner-sm +
                  "Signing in..." while in flight) */}
              <button
                type="submit"
                className="btn btn-primary btn-full mb-3"
                id="loginBtn"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="spinner-sm"></span> Signing in...
                  </>
                ) : (
                  <>
                    <i className="bi bi-box-arrow-in-right me-2"></i>Sign In
                  </>
                )}
              </button>

              {/* Forgot Password link (user role only — legacy L139-145) */}
              {role === "user" && (
                <div className="text-center mb-2">
                  <a
                    href="/reset-password"
                    className="text-muted"
                    style={{ fontSize: "0.85rem" }}
                  >
                    <i className="bi bi-key me-1"></i>Forgot Password?
                  </a>
                </div>
              )}

              {/* Role toggle links (legacy L147-162) */}
              <div className="text-center">
                {isAdmin ? (
                  <Link
                    href="/login/user"
                    className="text-muted"
                    style={{ fontSize: "0.85rem" }}
                  >
                    <i className="bi bi-arrow-left me-1"></i>Go to User Login
                  </Link>
                ) : (
                  <>
                    <p
                      className="mb-2"
                      style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}
                    >
                      Don&apos;t have an account?{" "}
                      <a href="/register">Register here</a>
                    </p>
                    <Link
                      href="/login/admin"
                      className="text-muted"
                      style={{ fontSize: "0.85rem" }}
                    >
                      <i className="bi bi-shield-lock me-1"></i>Admin Login
                    </Link>
                  </>
                )}
              </div>
            </form>
          ) : (
            /* Step 2 — intentional Next OTP step (no legacy counterpart;
               Next copy kept, inline hex stripped per D-12). */
            <form onSubmit={handleVerify}>
              <p className="text-muted mb-3">Check your email for the OTP code.</p>

              <div className="mb-3">
                <label htmlFor="login-otp" className="form-label">
                  OTP Code
                </label>
                <input
                  id="login-otp"
                  type="text"
                  className="form-control text-center"
                  style={{ fontSize: "1.5rem", letterSpacing: "0.25em" }}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  required
                  maxLength={10}
                  autoComplete="one-time-code"
                  placeholder="Enter OTP"
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary w-100 mb-3"
                disabled={loading}
              >
                {loading ? "Verifying..." : "Verify"}
              </button>

              <button
                type="button"
                className="btn btn-link w-100"
                onClick={() => {
                  setStep(1);
                  setAlertBox(null);
                }}
              >
                Back to login
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
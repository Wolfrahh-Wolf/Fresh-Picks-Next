"use client";

import { useState, FormEvent, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

/**
 * Password reset page — two-step flow:
 * Step 1: Enter email → POST /api/auth/password-reset/request
 * Step 2: Enter email + new token + new password → POST /api/auth/password-reset/confirm
 *
 * Dark theme (bg #1E1E1E, accent #007ACC).
 * Bootstrap 5.3.2 classes.
 */

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState(searchParams.get("email") || "");
  const [token, setToken] = useState(searchParams.get("token") || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  const handleRequest = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);

    try {
      const res = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setSuccess("If the email exists, a password reset link has been sent.");
        setStep(2);
      } else {
        setError(data.message || "Request failed");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.toLowerCase().trim(),
          token,
          new_password: newPassword,
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setSuccess(data.message || "Password reset successful!");
        setTimeout(() => router.replace(data.redirect || "/login/user"), 1800);
      } else {
        setError(data.message || "Reset failed");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="d-flex align-items-center justify-content-center min-vh-100"
      style={{ backgroundColor: "#1E1E1E" }}
    >
      <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42", maxWidth: "420px", width: "100%" }}>
        <div className="card-body p-4">
          <h2 className="text-center mb-4" style={{ color: "#007acc" }}>
            Reset Password
          </h2>

          {error && (
            <div className="alert alert-danger py-2" role="alert" style={{ fontSize: "0.875rem" }}>
              {error}
            </div>
          )}

          {success && (
            <div className="alert alert-success py-2" role="alert" style={{ fontSize: "0.875rem" }}>
              {success}
            </div>
          )}

          {step === 1 ? (
            <form onSubmit={handleRequest}>
              <div className="mb-3">
                <label htmlFor="reset-email" className="form-label" style={{ color: "#ffffff" }}>
                  Email Address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  className="form-control"
                  style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <button
                type="submit"
                className="btn w-100"
                style={{ backgroundColor: "#007acc", color: "#ffffff" }}
                disabled={loading}
              >
                {loading ? "Sending..." : "Send Reset Link"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleConfirm}>
              <div className="mb-3">
                <label htmlFor="reset-email2" className="form-label" style={{ color: "#ffffff" }}>
                  Email Address
                </label>
                <input
                  id="reset-email2"
                  type="email"
                  className="form-control"
                  style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="mb-3">
                <label htmlFor="reset-token" className="form-label" style={{ color: "#ffffff" }}>
                  Reset Token
                </label>
                <input
                  id="reset-token"
                  type="text"
                  className="form-control"
                  style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  required
                />
              </div>

              <div className="mb-3">
                <label htmlFor="reset-new-password" className="form-label" style={{ color: "#ffffff" }}>
                  New Password
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  className="form-control"
                  style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                />
              </div>

              <div className="mb-3">
                <label htmlFor="reset-confirm-password" className="form-label" style={{ color: "#ffffff" }}>
                  Confirm New Password
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  className="form-control"
                  style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                />
              </div>

              <button
                type="submit"
                className="btn w-100"
                style={{ backgroundColor: "#007acc", color: "#ffffff" }}
                disabled={loading}
              >
                {loading ? "Resetting..." : "Reset Password"}
              </button>
            </form>
          )}

          <div className="text-center mt-3">
            <Link href="/login/user" style={{ color: "#007acc", fontSize: "0.875rem" }}>
              Back to Login
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={
      <div className="d-flex align-items-center justify-content-center min-vh-100" style={{ backgroundColor: "#1E1E1E" }}>
        <div className="spinner-border text-primary" role="status" style={{ color: "#007acc" }}>
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    }>
      <ResetPasswordContent />
    </Suspense>
  );
}

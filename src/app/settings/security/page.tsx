"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";

/**
 * Security settings page — password change flow.
 *
 * Flow:
 * 1. Enter old password + new password → POST /api/users/me/password/send-otp
 *    → shows "The code remains valid for 10 minutes."
 * 2. Enter OTP → POST /api/users/me/password → password changed, other sessions invalidated
 *
 * "End your current session." logout card (OQ-2).
 * Dark theme (bg #1E1E1E, accent #007ACC).
 * Bootstrap 5.3.2 classes.
 */

export default function SecurityPage() {
  const router = useRouter();

  // Password change state
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpClientToken, setOtpClientToken] = useState("");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (!oldPassword || !newPassword) {
      setError("All fields required");
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setError("New passwords do not match");
      return;
    }

    const pwRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
    if (!pwRegex.test(newPassword)) {
      setError("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/users/me/password/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setStep(2);
        setSuccess("The code remains valid for 10 minutes.");
      } else {
        setError(data.message || "Failed to send OTP");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/users/me/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          old_password: oldPassword,
          new_password: newPassword,
          client_token: otp,
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setSuccess(data.message || "Password changed successfully.");
        setStep(3);
      } else {
        setError(data.message || "Password change failed");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setError("");
    try {
      const res = await fetch("/api/users/me/password/resend-otp", { method: "POST" });
      const data = await res.json();
      if (data.status === "SUCCESS") {
        setSuccess(data.message);
      } else {
        setError(data.message || "Could not resend OTP");
      }
    } catch {
      setError("Could not resend OTP");
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    router.replace("/login/user");
  };

  return (
    <div style={{ backgroundColor: "#1E1E1E", minHeight: "100vh", paddingTop: "2rem" }}>
      <div className="container" style={{ maxWidth: "600px" }}>
        {error && (
          <div className="alert alert-danger py-2" role="alert" style={{ fontSize: "0.875rem" }}>{error}</div>
        )}
        {success && (
          <div className="alert alert-success py-2" role="alert" style={{ fontSize: "0.875rem" }}>{success}</div>
        )}

        <h2 className="mb-4" style={{ color: "#007acc" }}>Security Settings</h2>

        {step === 1 && (
          <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42" }}>
            <div className="card-body">
              <h5 className="card-title mb-3" style={{ color: "#ffffff" }}>Change Password</h5>
              <form onSubmit={handleSendOtp}>
                <div className="mb-3">
                  <label htmlFor="old-password" className="form-label" style={{ color: "#ffffff" }}>Current Password</label>
                  <input id="old-password" type="password" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} required autoComplete="current-password" />
                </div>
                <div className="mb-3">
                  <label htmlFor="new-password" className="form-label" style={{ color: "#ffffff" }}>New Password</label>
                  <input id="new-password" type="password" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required autoComplete="new-password" />
                </div>
                <div className="mb-3">
                  <label htmlFor="confirm-new-password" className="form-label" style={{ color: "#ffffff" }}>Confirm New Password</label>
                  <input id="confirm-new-password" type="password" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} required autoComplete="new-password" />
                </div>
                <button type="submit" className="btn w-100" style={{ backgroundColor: "#007acc", color: "#ffffff" }} disabled={loading}>
                  {loading ? "Sending OTP..." : "Send OTP"}
                </button>
              </form>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42" }}>
            <div className="card-body">
              <h5 className="card-title mb-3" style={{ color: "#ffffff" }}>Enter OTP</h5>
              <p className="text-muted">A verification code has been sent to your email.</p>
              <form onSubmit={handleVerifyOtp}>
                <div className="mb-3">
                  <label htmlFor="security-otp" className="form-label" style={{ color: "#ffffff" }}>OTP Code</label>
                  <input id="security-otp" type="text" className="form-control text-center" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff", fontSize: "1.5rem", letterSpacing: "0.25em" }} value={otp} onChange={(e) => setOtp(e.target.value)} required maxLength={10} autoComplete="one-time-code" placeholder="Enter OTP" />
                </div>
                <div className="d-grid gap-2">
                  <button type="submit" className="btn" style={{ backgroundColor: "#007acc", color: "#ffffff" }} disabled={loading}>
                    {loading ? "Verifying..." : "Verify & Change Password"}
                  </button>
                  <button type="button" className="btn btn-outline-secondary" disabled={loading} onClick={handleResendOtp}>
                    Resend OTP
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42" }}>
            <div className="card-body text-center">
              <i className="bi bi-check-circle fs-1" style={{ color: "#28a745" }}></i>
              <h5 className="mt-3" style={{ color: "#28a745" }}>Password Changed</h5>
              <p className="text-muted">Your password has been changed successfully. You have been logged out on other devices.</p>
              <a href="/dashboard" className="btn" style={{ backgroundColor: "#007acc", color: "#ffffff" }}>
                Back to Dashboard
              </a>
            </div>
          </div>
        )}

        {/* Logout card */}
        <div className="card mt-4" style={{ backgroundColor: "#252526", borderColor: "#3e3e42" }}>
          <div className="card-body">
            <h5 className="card-title" style={{ color: "#f44747" }}>Session</h5>
            <p className="card-text" style={{ color: "#858585" }}>
              End your current session.
            </p>
            <button className="btn" style={{ backgroundColor: "#f44747", color: "#ffffff" }} onClick={handleLogout}>
              Logout
            </button>
          </div>
        </div>

        <div className="mt-4">
          <a href="/profile" className="btn btn-outline-light" style={{ borderColor: "#3e3e42" }}>
            Back to Profile
          </a>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/**
 * Registration page — full form up front, then OTP verification modal.
 *
 * Fields: username, password, confirm_password, full_name, email, phone,
 *         door, street, area, pincode
 *
 * Dark theme (bg #1E1E1E, accent #007ACC).
 * A11y: proper labels, skip-link inherited from layout.
 * Bootstrap 5.3.2 classes.
 */

function validatePassword(pw: string): boolean {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(pw);
}

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export default function RegisterPage() {
  const router = useRouter();

  // Form fields
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [door, setDoor] = useState("");
  const [street, setStreet] = useState("");
  const [area, setArea] = useState("");
  const [pincode, setPincode] = useState("");

  // UI state
  const [step, setStep] = useState<1 | 2>(1);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [otpMessage, setOtpMessage] = useState("");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    // Validate
    if (!username || !password || !confirmPassword || !fullName || !email || !phone || !door || !street || !area || !pincode) {
      setError("All fields required");
      return;
    }
    if (!validateEmail(email)) {
      setError("A valid email is required");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    if (!validatePassword(password)) {
      setError("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password,
          full_name: fullName,
          email,
          phone,
          door,
          street,
          area,
          pincode,
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setStep(2);
        setOtpMessage(data.otp_message || "Verification OTP sent to your registered email.");
      } else {
        setError(data.message || "Registration failed");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          otp,
          role: "user",
        }),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setOtpMessage("Verified! Redirecting to dashboard...");
        setTimeout(() => router.replace(data.redirect), 1800);
      } else {
        setError(data.message || "Invalid OTP");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const [otp, setOtp] = useState("");

  return (
    <div
      className="d-flex align-items-center justify-content-center min-vh-100 py-4"
      style={{ backgroundColor: "#1E1E1E" }}
    >
      <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42", maxWidth: "520px", width: "100%" }}>
        <div className="card-body p-4">
          <h2 className="text-center mb-4" style={{ color: "#007acc" }}>
            Register
          </h2>

          {error && (
            <div className="alert alert-danger py-2" role="alert" style={{ fontSize: "0.875rem" }}>
              {error}
            </div>
          )}

          {otpMessage && !error && step === 2 && (
            <div className="alert alert-info py-2" role="alert" style={{ fontSize: "0.875rem", backgroundColor: "#1a3a4a", color: "#5bb8ff" }}>
              {otpMessage}
            </div>
          )}

          {step === 1 ? (
            <form onSubmit={handleSubmit}>
              <div className="row">
                <div className="col-md-6 mb-3">
                  <label htmlFor="reg-username" className="form-label" style={{ color: "#ffffff" }}>Username</label>
                  <input id="reg-username" type="text" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={username} onChange={(e) => setUsername(e.target.value)} required />
                </div>
                <div className="col-md-6 mb-3">
                  <label htmlFor="reg-fullName" className="form-label" style={{ color: "#ffffff" }}>Full Name</label>
                  <input id="reg-fullName" type="text" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                </div>
              </div>

              <div className="mb-3">
                <label htmlFor="reg-email" className="form-label" style={{ color: "#ffffff" }}>Email</label>
                <input id="reg-email" type="email" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>

              <div className="row">
                <div className="col-md-6 mb-3">
                  <label htmlFor="reg-password" className="form-label" style={{ color: "#ffffff" }}>Password</label>
                  <input id="reg-password" type="password" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
                </div>
                <div className="col-md-6 mb-3">
                  <label htmlFor="reg-confirmPassword" className="form-label" style={{ color: "#ffffff" }}>Confirm Password</label>
                  <input id="reg-confirmPassword" type="password" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required autoComplete="new-password" />
                </div>
              </div>

              <div className="mb-3">
                <label htmlFor="reg-phone" className="form-label" style={{ color: "#ffffff" }}>Phone</label>
                <input id="reg-phone" type="tel" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={phone} onChange={(e) => setPhone(e.target.value)} required />
              </div>

              <div className="row">
                <div className="col-md-3 mb-3">
                  <label htmlFor="reg-door" className="form-label" style={{ color: "#ffffff" }}>Door</label>
                  <input id="reg-door" type="text" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={door} onChange={(e) => setDoor(e.target.value)} required />
                </div>
                <div className="col-md-5 mb-3">
                  <label htmlFor="reg-street" className="form-label" style={{ color: "#ffffff" }}>Street</label>
                  <input id="reg-street" type="text" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={street} onChange={(e) => setStreet(e.target.value)} required />
                </div>
              </div>

              <div className="row">
                <div className="col-md-6 mb-3">
                  <label htmlFor="reg-area" className="form-label" style={{ color: "#ffffff" }}>Area</label>
                  <input id="reg-area" type="text" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={area} onChange={(e) => setArea(e.target.value)} required />
                </div>
                <div className="col-md-6 mb-3">
                  <label htmlFor="reg-pincode" className="form-label" style={{ color: "#ffffff" }}>Pincode</label>
                  <input id="reg-pincode" type="text" className="form-control" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }} value={pincode} onChange={(e) => setPincode(e.target.value)} required />
                </div>
              </div>

              <button type="submit" className="btn w-100" style={{ backgroundColor: "#007acc", color: "#ffffff" }} disabled={loading}>
                {loading ? "Registering..." : "Register"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleOtpSubmit}>
              <p className="text-muted mb-3">Enter the 6-digit OTP sent to your email.</p>

              <div className="mb-3">
                <label htmlFor="reg-otp" className="form-label" style={{ color: "#ffffff" }}>OTP Code</label>
                <input id="reg-otp" type="text" className="form-control text-center" style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff", fontSize: "1.5rem", letterSpacing: "0.25em" }} value={otp} onChange={(e) => setOtp(e.target.value)} required maxLength={10} autoComplete="one-time-code" placeholder="Enter OTP" />
              </div>

              <div className="d-grid gap-2">
                <button type="submit" className="btn" style={{ backgroundColor: "#007acc", color: "#ffffff" }} disabled={loading}>
                  {loading ? "Verifying..." : "Verify & Complete"}
                </button>
                <button type="button" className="btn btn-outline-secondary" disabled={loading} onClick={async () => {
                  try {
                    const res = await fetch("/api/auth/register/resend-otp", { method: "POST" });
                    const data = await res.json();
                    if (data.status === "SUCCESS") {
                      setError("");
                      setOtpMessage(data.message);
                    } else {
                      setError(data.message || "Could not resend OTP");
                    }
                  } catch {
                    setError("Could not resend OTP. Try again later.");
                  }
                }}>
                  Resend OTP
                </button>
              </div>
            </form>
          )}

          <div className="text-center mt-3">
            <span style={{ color: "#858585", fontSize: "0.875rem" }}>
              Already have an account?{" "}
              <Link href="/login/user" style={{ color: "#007acc", fontSize: "0.875rem" }}>
                Login
              </Link>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

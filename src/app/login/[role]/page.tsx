"use client";

import { useState, FormEvent, useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Login page — two-step flow:
 * Step 1: username + password → POST to /api/auth/login/[role] → shows "Check your email"
 * Step 2: OTP input → POST to /api/auth/verify-otp → redirect to dashboard
 *
 * Dark theme (bg #1E1E1E, accent #007ACC).
 * A11y fix #4: proper label association on form inputs.
 * Bootstrap 5.3.2 classes.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  return (
    <div
      className="d-flex align-items-center justify-content-center min-vh-100"
      style={{ backgroundColor: "#1E1E1E" }}
    >
      <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42", maxWidth: "420px", width: "100%" }}>
        <div className="card-body p-4">
          <h2 className="text-center mb-4" style={{ color: "#007acc" }}>
            Login
          </h2>

          {error && (
            <div className="alert alert-danger py-2" role="alert" style={{ fontSize: "0.875rem" }}>
              {error}
            </div>
          )}

          {step === 1 ? (
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                setError("");
                setLoading(true);

                try {
                  const res = await fetch(`/api/auth/login/${role}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ username, password }),
                  });
                  const data = await res.json();

                  if (data.status === "SUCCESS") {
                    setStep(2);
                  } else {
                    setError(data.message || "Login failed");
                  }
                } catch {
                  setError("Network error. Please try again.");
                } finally {
                  setLoading(false);
                }
              }}
            >
              <div className="mb-3">
                <label htmlFor="login-username" className="form-label" style={{ color: "#ffffff" }}>
                  Username
                </label>
                <input
                  id="login-username"
                  type="text"
                  className="form-control"
                  style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  autoComplete="username"
                />
              </div>

              <div className="mb-3">
                <label htmlFor="login-password" className="form-label" style={{ color: "#ffffff" }}>
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  className="form-control"
                  style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff" }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </div>

              <button
                type="submit"
                className="btn w-100 mb-3"
                style={{ backgroundColor: "#007acc", color: "#ffffff" }}
                disabled={loading}
              >
                {loading ? "Logging in..." : "Login"}
              </button>
            </form>
          ) : (
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                setError("");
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
                    setError(data.message || "Invalid OTP");
                  }
                } catch {
                  setError("Network error. Please try again.");
                } finally {
                  setLoading(false);
                }
              }}
            >
              <p className="text-muted mb-3">Check your email for the OTP code.</p>

              <div className="mb-3">
                <label htmlFor="login-otp" className="form-label" style={{ color: "#ffffff" }}>
                  OTP Code
                </label>
                <input
                  id="login-otp"
                  type="text"
                  className="form-control text-center"
                  style={{ backgroundColor: "#2d2d30", borderColor: "#3e3e42", color: "#ffffff", fontSize: "1.5rem", letterSpacing: "0.25em" }}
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
                className="btn w-100 mb-3"
                style={{ backgroundColor: "#007acc", color: "#ffffff" }}
                disabled={loading}
              >
                {loading ? "Verifying..." : "Verify"}
              </button>

              <button
                type="button"
                className="btn btn-link w-100"
                style={{ color: "#007acc" }}
                onClick={() => setStep(1)}
              >
                Back to login
              </button>
            </form>
          )}

          <div className="text-center mt-3">
            <a href="/reset-password" style={{ color: "#007acc", fontSize: "0.875rem" }}>
              Forgot password?
            </a>
          </div>

          {role === "user" && (
            <div className="text-center mt-2">
              <span style={{ color: "#858585", fontSize: "0.875rem" }}>
                Don&apos;t have an account?{" "}
                <a href="/register" style={{ color: "#007acc", fontSize: "0.875rem" }}>
                  Register
                </a>
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

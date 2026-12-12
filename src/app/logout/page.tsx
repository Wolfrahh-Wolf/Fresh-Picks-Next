"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Logout page — clears session via API, then redirects.
 */

export default function LogoutPage() {
  const router = useRouter();

  useEffect(() => {
    const doLogout = async () => {
      try {
        await fetch("/api/auth/logout", { method: "POST" });
      } catch {
        // ignore network errors
      }
      router.replace("/login/user");
    };
    doLogout();
  }, [router]);

  return (
    <div className="d-flex align-items-center justify-content-center min-vh-100" style={{ backgroundColor: "#1E1E1E" }}>
      <div className="text-center">
        <div className="spinner-border mb-3" role="status" style={{ color: "#007acc" }}>
          <span className="visually-hidden">Logging out...</span>
        </div>
        <p className="text-muted">Logging out...</p>
      </div>
    </div>
  );
}

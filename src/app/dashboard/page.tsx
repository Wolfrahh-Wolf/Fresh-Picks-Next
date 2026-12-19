"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * User dashboard — greeting, quick links, logout card.
 *
 * Uses legacy copy: "End your current session."
 * Dark theme (bg #1E1E1E, accent #007ACC).
 * Bootstrap 5.3.2 classes.
 */

interface UserProfile {
  user_id: string;
  username: string;
  full_name: string;
  email: string;
  phone: string;
  address: string;
  session_version: number;
}

export default function DashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const res = await fetch("/api/users/me");
        if (res.status === 401) {
          router.replace("/login/user");
          return;
        }
        if (res.status === 404) {
          router.replace("/login/user");
          return;
        }
        const data = await res.json();
        if (data.status === "SUCCESS") {
          setProfile(data.data);
        } else {
          setError(data.message || "Failed to load profile");
          router.replace("/login/user");
        }
      } catch {
        setError("Network error");
        router.replace("/login/user");
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, [router]);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    router.replace("/login/user");
  };

  if (loading) {
    return (
      <div className="d-flex align-items-center justify-content-center min-vh-100" style={{ backgroundColor: "#1E1E1E" }}>
        <div className="spinner-border text-primary" role="status" style={{ color: "#007acc" }}>
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  return (
    <div style={{ backgroundColor: "#1E1E1E", minHeight: "100vh", paddingTop: "2rem" }}>
      <div className="container">
        {error && (
          <div className="alert alert-danger py-2" role="alert" style={{ fontSize: "0.875rem" }}>
            {error}
          </div>
        )}

        {/* Welcome banner */}
        <div
          className="welcome-banner mb-4 p-3 rounded"
          style={{
            backgroundColor: "#252526",
            borderLeft: "4px solid #007acc",
          }}
        >
          <h4 style={{ color: "#5bb8ff", margin: 0 }}>
            Hey, {profile?.username || "User"}! 👋
          </h4>
        </div>

        {/* Quick links */}
        <div className="row g-3 mb-4">
          <div className="col-md-4">
            <div
              className="card h-100"
              style={{
                backgroundColor: "#252526",
                borderColor: "#3e3e42",
                borderLeft: "3px solid #007acc",
              }}
            >
              <div className="card-body text-center">
                <a href="/shop" className="text-decoration-none" style={{ color: "#ffffff" }}>
                  <i className="bi bi-shop fs-3" aria-hidden="true"></i>
                  <div className="mt-2">Shop</div>
                </a>
              </div>
            </div>
          </div>
          <div className="col-md-4">
            <div
              className="card h-100"
              style={{
                backgroundColor: "#252526",
                borderColor: "#3e3e42",
                borderLeft: "3px solid #28a745",
              }}
            >
              <div className="card-body text-center">
                <a href="/orders" className="text-decoration-none" style={{ color: "#ffffff" }}>
                  <i className="bi bi-box-seam fs-3" aria-hidden="true"></i>
                  <div className="mt-2">My Orders</div>
                </a>
              </div>
            </div>
          </div>
          <div className="col-md-4">
            <div
              className="card h-100"
              style={{
                backgroundColor: "#252526",
                borderColor: "#3e3e42",
                borderLeft: "3px solid #cca700",
              }}
            >
              <div className="card-body text-center">
                <a href="/profile" className="text-decoration-none" style={{ color: "#ffffff" }}>
                  <i className="bi bi-person-circle fs-3" aria-hidden="true"></i>
                  <div className="mt-2">Profile</div>
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Account Information */}
        {profile && (
          <div className="card mb-4" style={{ backgroundColor: "#252526", borderColor: "#3e3e42" }}>
            <div className="card-body">
              <h5 className="card-title mb-3" style={{ color: "#007acc" }}>
                Account Information
              </h5>
              <div className="mb-2">
                <span className="text-muted">Username:</span>{" "}
                <span style={{ color: "#ffffff" }}>{profile.username}</span>
              </div>
              <div className="mb-2">
                <span className="text-muted">User ID:</span>{" "}
                <span
                  className="id-badge"
                  style={{
                    color: "#5bb8ff",
                    backgroundColor: "#1a3a4a",
                    padding: "2px 8px",
                    borderRadius: "4px",
                    fontSize: "0.875rem",
                  }}
                >
                  {profile.user_id}
                </span>
              </div>
              <div className="mb-2">
                <span className="text-muted">Email:</span>{" "}
                <span style={{ color: "#ffffff" }}>{profile.email}</span>
              </div>
              <div className="mb-2">
                <span className="text-muted">Phone:</span>{" "}
                <span style={{ color: "#ffffff" }}>{profile.phone}</span>
              </div>
              <div className="mb-2">
                <span className="text-muted">Address:</span>{" "}
                <span style={{ color: "#ffffff" }}>{profile.address}</span>
              </div>
            </div>
          </div>
        )}

        {/* Logout card */}
        <div className="card" style={{ backgroundColor: "#252526", borderColor: "#3e3e42" }}>
          <div className="card-body">
            <h5 className="card-title" style={{ color: "#f44747" }}>
              Session
            </h5>
            <p className="card-text" style={{ color: "#858585" }}>
              End your current session.
            </p>
            <button
              className="btn"
              style={{ backgroundColor: "#f44747", color: "#ffffff" }}
              onClick={handleLogout}
            >
              Logout
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

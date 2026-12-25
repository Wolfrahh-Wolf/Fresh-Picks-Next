"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import styles from "./dashboard.module.css";

/**
 * User dashboard — legacy-faithful replica.
 *
 * Source: legacy-fresh-picks/templates/user_home.html — markup L26-218,
 * responsive <style> L4-20 (ported to ./dashboard.module.css), live-profile
 * JS L224-241, logout JS L245-254. Structural classes (.welcome-banner,
 * .stat-card-wrap, .stat-card-link, .profile-field*, .id-badge) are global
 * dark-theme.css §7b rules consumed as literals (B0-B3 convention).
 *
 * Recorded deviations from legacy:
 * 1. D-18: the bi-hand-wave icon (user_home.html:33) is OMITTED — the glyph
 *    is absent from bootstrap-icons 1.11.3 (the vendored version), so legacy
 *    rendered it blank too; the 👋 emoji is kept (user_home.html:34).
 * 2. Logout: legacy POSTed /api/auth/logout, cleared localStorage
 *    (user_id/role/username) and went to "/" (user_home.html:245-254).
 *    Next uses a session cookie (no localStorage auth keys exist in src/)
 *    and redirects to /login/user.
 * 3. Legacy logout controls were two <a href="/logout"> anchors with a JS
 *    click-intercept. Both controls are kept, but homeLogoutBtn1 (Sign Out
 *    card) is a <button> — the E2E suite couples to role=button
 *    name=/logout/i (tests/e2e/auth.spec.ts:29,73; Playwright strict mode
 *    allows exactly one match) — and homeLogoutBtn2 (Account Information
 *    card) is a next/link to /logout carrying the same intercept handler
 *    (no-JS fallback: the /logout confirmation page).
 * 4. Additive loading spinner + error alert (legacy was server-rendered
 *    with no loading state); colours tokenized per D-12. The spinner drops
 *    the old text-primary class — Bootstrap's !important colour beat the
 *    inline accent colour, so the spinner never actually rendered accent.
 * 5. Legacy inline !important styles (stat-card border-left, security card
 *    border/background, badge colour) live in ./dashboard.module.css as
 *    specificity-bumped compound selectors — React inline styles cannot
 *    reliably carry !important. The badges' inline colour:#1E1E1E!important
 *    is dropped: dark-theme.css/globals.css .badge.bg-success already
 *    applies colour: var(--bg-primary) !important (same computed value).
 *    The Sign Out card's inline border !important is dropped too — it is
 *    identical to the global .card border.
 * 6. "End your current admin session." (user_home.html:201) is kept
 *    verbatim — legacy says "admin" on the user dashboard (copy bug;
 *    parity wins).
 * 7. D-12: hardcoded hex tokenized (#1E1E1E→var(--bg-primary), #007acc→
 *    var(--accent), #ffffff→var(--text-bright), #5bb8ff→var(--accent-light)
 *    which exists in globals.css:10).
 * 8. The legacy Account Information card shows Username/User ID/Full Name/
 *    Phone/Email/Account Status — no Address row (the current Next page's
 *    Address row was not in legacy and is removed for parity).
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
      <div
        className="d-flex align-items-center justify-content-center min-vh-100"
        style={{ backgroundColor: "var(--bg-primary)" }}
      >
        <div
          className="spinner-border"
          role="status"
          style={{ color: "var(--accent)" }}
        >
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`container py-4 ${styles["dashboard-root"]}`}>
      {error && (
        <div
          className="alert alert-danger py-2"
          role="alert"
          style={{ fontSize: "0.875rem" }}
        >
          {error}
        </div>
      )}

      {/* ── Welcome banner (legacy L28-42) ── */}
      <div className="welcome-banner fade-in">
        <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
          <div>
            <h2>
              {/* D-18: bi-hand-wave omitted — broken glyph in bootstrap-icons
                  1.11.3 (renders blank in legacy too); 👋 emoji kept */}
              Hey,{" "}
              <span style={{ color: "var(--accent-light)" }}>
                {profile?.username || "User"}
              </span>
              ! 👋
            </h2>
            <p className="mb-0">
              Welcome back to FreshPicks. What would you like to do today?
            </p>
          </div>
          {/* Legacy inline colour:#1E1E1E!important dropped — global
              .badge.bg-success already applies var(--bg-primary) !important */}
          <span
            className="badge bg-success"
            style={{ fontSize: "0.85rem", padding: "0.5em 1em" }}
          >
            <i
              className="bi bi-circle-fill me-1"
              style={{ fontSize: "0.5rem" }}
            ></i>
            Online
          </span>
        </div>
      </div>

      {/* ── Navigation cards (legacy L44-89) — legacy used emoji here;
          stat-card-link hover comes from dark-theme.css (D-19) ── */}
      <div className="row g-3 mb-4">
        <div className="col-sm-6 col-lg-4">
          <div className="stat-card-wrap">
            <Link href="/shop" className="stat-card-link">
              <div className={`card text-center ${styles["stat-card-accent"]}`}>
                <div className="card-body py-3">
                  <div style={{ fontSize: "1.8rem" }}>🛒</div>
                  <div className="text-bright fw-bold mt-1">Shop</div>
                  <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                    Browse Fresh Produce
                  </div>
                </div>
              </div>
            </Link>
          </div>
        </div>

        <div className="col-sm-6 col-lg-4">
          <div className="stat-card-wrap">
            <Link href="/orders" className="stat-card-link">
              <div
                className={`card text-center ${styles["stat-card-success"]}`}
              >
                <div className="card-body py-3">
                  <div style={{ fontSize: "1.8rem" }}>📦</div>
                  <div className="text-bright fw-bold mt-1">My Orders</div>
                  <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                    Track &amp; Download Receipts
                  </div>
                </div>
              </div>
            </Link>
          </div>
        </div>

        <div className="col-sm-6 col-lg-4">
          <div className="stat-card-wrap">
            <Link href="/profile" className="stat-card-link">
              <div
                className={`card text-center ${styles["stat-card-warning"]}`}
              >
                <div className="card-body py-3">
                  <div style={{ fontSize: "1.8rem" }}>👤</div>
                  <div className="text-bright fw-bold mt-1">My Profile</div>
                  <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                    View &amp; Edit Details
                  </div>
                </div>
              </div>
            </Link>
          </div>
        </div>
      </div>

      {/* ── Account Information + Quick Actions (legacy L91-216) ── */}
      <div className="row g-4">
        <div className="col-lg-6">
          <div className="card h-100">
            <div className="card-header">
              <i className="bi bi-person-circle me-2"></i>Account Information
            </div>
            <div className="card-body">
              {/* Legacy filled these via JS with a "-" fallback
                  (user_home.html:231-235); rendered client-side here */}
              <div className="profile-field">
                <span className="profile-field-label">Username</span>
                <span className="profile-field-value" id="summaryUsername">
                  {profile?.username || "-"}
                </span>
              </div>

              <div className="profile-field">
                <span className="profile-field-label">User ID</span>
                <span className="profile-field-value">
                  <span className="id-badge" id="summaryUserId">
                    {profile?.user_id || "-"}
                  </span>
                </span>
              </div>

              <div className="profile-field">
                <span className="profile-field-label">Full Name</span>
                <span className="profile-field-value" id="summaryFullName">
                  {profile?.full_name || "-"}
                </span>
              </div>

              <div className="profile-field">
                <span className="profile-field-label">Phone</span>
                <span className="profile-field-value" id="summaryPhone">
                  {profile?.phone || "-"}
                </span>
              </div>

              <div className="profile-field">
                <span className="profile-field-label">Email</span>
                <span className="profile-field-value" id="summaryEmail">
                  {profile?.email || "-"}
                </span>
              </div>

              <div className="profile-field">
                <span className="profile-field-label">Account Status</span>
                <span className="profile-field-value">
                  {/* Legacy inline colour:#1E1E1E!important dropped — global
                      .badge.bg-success already applies it */}
                  <span className="badge bg-success">Active</span>
                </span>
              </div>

              <div className="mt-4 d-flex gap-2 flex-wrap">
                <Link href="/profile" className="btn btn-primary btn-sm">
                  <i className="bi bi-person me-1"></i>View Full Profile
                </Link>
                {/* Legacy <a href="/logout"> with JS intercept — deviation 3 */}
                <Link
                  href="/logout"
                  id="homeLogoutBtn2"
                  className="btn btn-secondary btn-sm"
                  onClick={(e) => {
                    e.preventDefault();
                    void handleLogout();
                  }}
                >
                  <i className="bi bi-box-arrow-right me-1"></i>Logout
                </Link>
              </div>
            </div>
          </div>
        </div>

        <div className="col-lg-6">
          <div className="card h-100">
            <div className="card-header">
              <i className="bi bi-lightning-charge me-2"></i>Quick Actions
            </div>
            <div className="card-body d-flex flex-column gap-3">
              {/* Security settings card (legacy L159-186) — red = security,
                  consistent with the security page */}
              <div className={`card ${styles["security-card"]}`}>
                <div className="card-body py-3">
                  <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                    <div>
                      <div className="d-flex align-items-center gap-2 mb-1">
                        <i
                          className="bi bi-shield-lock-fill"
                          style={{
                            color: "var(--danger)",
                            fontSize: "1.2rem",
                          }}
                        ></i>
                        <strong className="text-bright">
                          Security Settings
                        </strong>
                      </div>
                      <p
                        className="text-muted mb-0"
                        style={{ fontSize: "0.82rem" }}
                      >
                        Change your Password.
                      </p>
                    </div>
                    <Link
                      href="/settings/security"
                      className="btn btn-sm"
                      style={{
                        background: "var(--danger)",
                        color: "var(--text-bright)", // D-12: legacy #fff
                        border: "none",
                        minWidth: "130px",
                        textAlign: "center",
                      }}
                    >
                      <i className="bi bi-arrow-right me-1"></i>Go to Security
                    </Link>
                  </div>
                </div>
              </div>

              {/* Sign Out card (legacy L188-210) — the legacy inline border
                  !important equalled the global .card border; omitted */}
              <div className="card">
                <div className="card-body py-3">
                  <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                    <div>
                      <div className="d-flex align-items-center gap-2 mb-1">
                        <i
                          className="bi bi-box-arrow-right"
                          style={{
                            color: "var(--text-muted)",
                            fontSize: "1.2rem",
                          }}
                        ></i>
                        <strong className="text-bright">Sign Out</strong>
                      </div>
                      <p
                        className="text-muted mb-0"
                        style={{ fontSize: "0.82rem" }}
                      >
                        {/* Verbatim legacy copy (user_home.html:201) — legacy
                            says "admin" on the user dashboard (deviation 6) */}
                        End your current admin session.
                      </p>
                    </div>
                    {/* Legacy <a href="/logout"> with JS intercept — deviation 3 */}
                    <button
                      type="button"
                      id="homeLogoutBtn1"
                      className="btn btn-secondary btn-sm"
                      style={{ minWidth: "130px", textAlign: "center" }}
                      onClick={handleLogout}
                    >
                      <i className="bi bi-box-arrow-right me-1"></i>Logout
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import styles from "./page.module.css";

/**
 * S1 — Landing page (index.html replica).
 * Exact legacy copy preserved: hero, portal cards, Quick Demo Access,
 * Algorithmic Core, Cloud Infrastructure sections.
 * See legacy-fresh-picks/templates/index.html for reference.
 */

export default function HomePage() {
  return (
    <div className="container">
      {/* ═══════════════════════════════════════════════════════
         HERO
         ═══════════════════════════════════════════════════════ */}
      <div className={styles["lp-hero"]}>
        <i
          className={`bi bi-basket3-fill ${styles["lp-logo"]}`}
          aria-hidden="true"
        ></i>
        <h1 className={styles["lp-title"]}>
          <span className={styles["lp-title-accent"]}>Fresh</span> Picks
        </h1>
        <p className={styles["lp-tagline"]}>
          Your neighbourhood grocery store, now online.<br />
          Fresh produce, fast delivery.
        </p>
        <div className={styles["lp-cta-row"]}>
          <Link href="#portals" className={styles["lp-btn-primary"]}>
            <i className="bi bi-rocket-takeoff"></i>Get Started
          </Link>
        </div>
        <Link href="#portals" className={styles["lp-scroll-hint"]} aria-hidden="true">
          <i className="bi bi-chevron-double-down"></i>
        </Link>
      </div>

      {/* ═══════════════════════════════════════════════════════
         PORTAL CARDS
         ═══════════════════════════════════════════════════════ */}
      <div className={styles["lp-portals"]} id="portals">
        <p className={styles["lp-portals-label"]}>
          Choose your portal to continue
        </p>

        {/* ── Demo Credentials Card ── */}
        <div className="row justify-content-center mb-4">
          <div className="col-md-10 col-lg-8">
            <div
              className={styles["lp-eng-card"]}
              style={{ padding: "1.25rem 1.5rem" }}
            >
              <i className={`bi bi-key ${styles["lp-eng-card-bg-icon"]}`}></i>
              <div className={styles["lp-eng-card-inner"]}>
                <div className={`${styles["lp-eng-card-header"]} mb-3`}>
                  <i className="bi bi-key-fill"></i>
                  <h3 className={styles["lp-eng-card-title"]}>
                    Quick Demo Access
                  </h3>
                  <span
                    className="badge ms-auto"
                    style={{
                      background: "rgba(0,122,204,0.15)",
                      color: "var(--accent-hover)",
                      border: "1px solid rgba(0,122,204,0.3)",
                      fontSize: "0.68rem",
                      fontWeight: 600,
                    }}
                  >
                    Try it out
                  </span>
                </div>
                <div className="row g-0">
                  <div
                    className="col-6 pe-3"
                    style={{
                      borderRight: "1px solid var(--border-color)",
                    }}
                  >
                    <div className="mb-1">
                      <span
                        className="badge bg-danger"
                        style={{ fontSize: "0.65rem" }}
                      >
                        Admin
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: "0.7rem",
                        color: "var(--text-muted)",
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                        marginBottom: "0.2rem",
                      }}
                    >
                      Username
                    </div>
                    <code
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--text-primary)",
                      }}
                    >
                      Admin
                    </code>
                    <div
                      style={{
                        fontSize: "0.7rem",
                        color: "var(--text-muted)",
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                        marginTop: "0.6rem",
                        marginBottom: "0.2rem",
                      }}
                    >
                      Password
                    </div>
                    <code
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--text-primary)",
                      }}
                    >
                      Admin@123
                    </code>
                  </div>
                  <div className="col-6 ps-3">
                    <div className="mb-1">
                      <span
                        className="badge bg-success"
                        style={{
                          color: "#1E1E1E !important",
                          fontSize: "0.65rem",
                        }}
                      >
                        User
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: "0.7rem",
                        color: "var(--text-muted)",
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                        marginBottom: "0.2rem",
                      }}
                    >
                      Username
                    </div>
                    <code
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--text-primary)",
                      }}
                    >
                      User
                    </code>
                    <div
                      style={{
                        fontSize: "0.7rem",
                        color: "var(--text-muted)",
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                        marginTop: "0.6rem",
                        marginBottom: "0.2rem",
                      }}
                    >
                      Password
                    </div>
                    <code
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--text-primary)",
                      }}
                    >
                      User@123
                    </code>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ── Portal Cards ── */}
        <div className="row justify-content-center g-4 pb-3">
          {/* Admin Portal Card */}
          <div className="col-md-5 col-lg-4">
            <div
              className="card portal-card"
              onClick={() => (window.location.href = "/login/admin")}
              role="button"
              tabIndex={0}
              onKeyPress={(e) => {
                if (e.key === "Enter")
                  window.location.href = "/login/admin";
              }}
            >
              <div className="card-body">
                <span className="portal-icon">&#128737;</span>
                <h3 className="card-title">Admin Portal</h3>
                <p className="card-text mb-3">
                  Manage inventory, monitor active orders,
                  and update delivery statuses.
                </p>
                <span
                  className="badge bg-danger mb-3"
                  style={{ color: "#1E1E1E !important" }}
                >
                  Staff Only
                </span>
                <div>
                  <Link
                    href="/login/admin"
                    className="btn btn-primary btn-full"
                  >
                    <i className="bi bi-shield-lock me-2"></i>
                    Admin Login
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* User Portal Card */}
          <div className="col-md-5 col-lg-4">
            <div
              className="card portal-card"
              onClick={() => (window.location.href = "/login/user")}
              role="button"
              tabIndex={0}
              onKeyPress={(e) => {
                if (e.key === "Enter")
                  window.location.href = "/login/user";
              }}
            >
              <div className="card-body">
                <span className="portal-icon">&#128722;</span>
                <h3 className="card-title">User Portal</h3>
                <p className="card-text mb-3">
                  Browse fresh produce, manage your orders,
                  and update your profile.
                </p>
                <span
                  className="badge bg-success mb-3"
                  style={{ color: "#1E1E1E !important" }}
                >
                  Customer
                </span>
                <div>
                  <Link
                    href="/login/user"
                    className="btn btn-primary btn-full"
                  >
                    <i className="bi bi-cart-check me-2"></i>
                    User Login
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="text-center pb-2">
          <p className="text-muted" style={{ fontSize: "0.9rem" }}>
            New customer?{" "}
            <Link href="/register">
              Create an account &rarr;
            </Link>
          </p>
        </div>
      </div>

      <hr className={styles["lp-divider"]} />

      {/* ═══════════════════════════════════════════════════════
         APPLICATION FEATURES
         ═══════════════════════════════════════════════════════ */}
      <div className={styles["lp-section"]}>
        <h2 className={styles["lp-section-title"]}>
          <i className="bi bi-window-stack"></i>
          Application Features
        </h2>

        <h4 className={styles["lp-subsection-title"]}>User Features</h4>
        <div className={styles["lp-grid"]}>
          <Link
            href="/register"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-person-plus"></i>
            </span>
            <h4>Register</h4>
            <p>New user onboarding</p>
          </Link>
          <Link
            href="/dashboard"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-house-door"></i>
            </span>
            <h4>User Dash</h4>
            <p>Customer dashboard</p>
          </Link>
          <Link href="/shop" className={styles["lp-feat-card"]} target="_blank">
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-cart3"></i>
            </span>
            <h4>Shop</h4>
            <p>Browse &amp; purchase vegetables</p>
          </Link>
          <Link
            href="/orders"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-bag-check"></i>
            </span>
            <h4>My Orders</h4>
            <p>Customer order history</p>
          </Link>
          <Link
            href="/profile"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-person-badge"></i>
            </span>
            <h4>Profile</h4>
            <p>User details &amp; security</p>
          </Link>
        </div>

        <h4 className={styles["lp-subsection-title"]}>
          Administrative Controls
        </h4>
        <div className={styles["lp-grid"]}>
          <Link
            href="/admin/dashboard"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-speedometer2"></i>
            </span>
            <h4>Admin Dash</h4>
            <p>Admin control center</p>
          </Link>
          <Link
            href="/admin/inventory"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-box-seam"></i>
            </span>
            <h4>Inventory</h4>
            <p>Manage stock</p>
          </Link>
          <Link
            href="/admin/orders"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-receipt"></i>
            </span>
            <h4>Admin Orders</h4>
            <p>Dispatch &amp; track</p>
          </Link>
          <Link
            href="/admin/users"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-people"></i>
            </span>
            <h4>Users List</h4>
            <p>Customer directory</p>
          </Link>
          <Link
            href="/admin/analytics"
            className={styles["lp-feat-card"]}
            target="_blank"
          >
            <span className={styles["lp-feat-icon"]}>
              <i className="bi bi-bar-chart-line"></i>
            </span>
            <h4>Analytics</h4>
            <p>Revenue &amp; insights</p>
          </Link>
        </div>
      </div>

      <hr className={styles["lp-divider"]} />

      {/* ═══════════════════════════════════════════════════════
         ALGORITHMIC CORE
         ═══════════════════════════════════════════════════════ */}
      <div className={styles["lp-section"]}>
        <h2 className={styles["lp-section-title"]}>
          <i className="bi bi-diagram-3-fill"></i>
          Algorithmic Core
        </h2>
        <h4 className={styles["lp-subsection-title"]}>Dispatch &amp; Routing</h4>
        <div
          className={styles["lp-grid"]}
          style={{
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          }}
        >
          <div className={styles["lp-eng-card"]}>
            <i className={`bi bi-diagram-2 ${styles["lp-eng-card-bg-icon"]}`}></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-diagram-2"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Min-Heap Priority Queue
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>
                Priority-Based Sorting
              </div>
              <p>
                Powers the admin order dispatch engine. Queued orders
                are sorted by delivery slot preference - Morning slots
                bubble to the heap root for immediate extraction and
                assignment.
              </p>
            </div>
          </div>

          <div className={styles["lp-eng-card"]}>
            <i className={`bi bi-arrow-repeat ${styles["lp-eng-card-bg-icon"]}`}></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-arrow-repeat"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Round-Robin Assignment
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>Round-Robin</div>
              <p>
                Cycles through available delivery agents one by one,
                ensuring every agent gets an equal share of orders.
                No one gets overloaded, no one sits idle.
              </p>
            </div>
          </div>
        </div>
      </div>

      <hr className={styles["lp-divider"]} />

      {/* ═══════════════════════════════════════════════════════
         CLOUD INFRASTRUCTURE & STACK
         ═══════════════════════════════════════════════════════ */}
      <div className={styles["lp-section"]}>
        <h2 className={styles["lp-section-title"]}>
          <i className="bi bi-cloud-fill"></i>
          Cloud Infrastructure &amp; Stack
        </h2>
        <h4 className={styles["lp-subsection-title"]}>
          Production Deployment
        </h4>
        <div
          className={styles["lp-grid"]}
          style={{
            gridTemplateColumns:
              "repeat(auto-fit, minmax(240px, 1fr))",
          }}
        >
          <div className={styles["lp-eng-card"]}>
            <i className={`bi bi-server ${styles["lp-eng-card-bg-icon"]}`}></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-cpu-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Next.js · TypeScript
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>
                Full-Stack Framework
              </div>
              <p>
                Server-rendered React app with App Router. Manages
                routing, API handlers, server components, and
                middleware.
              </p>
            </div>
          </div>

          <div className={styles["lp-eng-card"]}>
            <i className={`bi bi-database ${styles["lp-eng-card-bg-icon"]}`}></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-database-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  PostgreSQL · Drizzle ORM
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>Cloud RDBMS</div>
              <p>
                Relational database. Stores users, orders, inventory,
                and transactions — queried via Drizzle ORM with
                TypeScript-first schema.
              </p>
            </div>
          </div>

          <div className={styles["lp-eng-card"]}>
            <i className={`bi bi-cloud-upload ${styles["lp-eng-card-bg-icon"]}`}></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-cloud-arrow-up-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Docker Compose
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>
                Container Orchestration
              </div>
              <p>
                App + Postgres + Redis in Docker containers.
                Auto-builds from GitHub, serves the app publicly with
                automated health checks.
              </p>
            </div>
          </div>

          <div className={styles["lp-eng-card"]}>
            <i className={`bi bi-send ${styles["lp-eng-card-bg-icon"]}`}></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-send-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Resend / SMTP
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>
                Transactional Email
              </div>
              <p>
                Transactional email delivery. Sends OTPs, password
                change notifications, and order receipts
                programmatically on trigger.
              </p>
            </div>
          </div>
        </div>
      </div>

      <hr className={styles["lp-divider"]} />

      {/* ═══════════════════════════════════════════════════════
         ENGINEERING EXCELLENCE
         ═══════════════════════════════════════════════════════ */}
      <div className={styles["lp-section"]}>
        <h2 className={styles["lp-section-title"]}>
          <i className="bi bi-cpu-fill"></i>
          Engineering Excellence
        </h2>

        <h4 className={styles["lp-subsection-title"]}>Security Layer</h4>
        <div
          className={styles["lp-grid"]}
          style={{
            gridTemplateColumns:
              "repeat(auto-fit, minmax(280px, 1fr))",
          }}
        >
          <div className={styles["lp-eng-card"]}>
            <i
              className={`bi bi-incognito ${styles["lp-eng-card-bg-icon"]}`}
            ></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-incognito"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Password Hashing
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>bcrypt</div>
              <p>
                Passwords are hashed with bcrypt using NAPI prebuilt
                binaries before being written to the database,
                ensuring stored passwords are never exposed.
              </p>
            </div>
          </div>

          <div className={styles["lp-eng-card"]}>
            <i className={`bi bi-key ${styles["lp-eng-card-bg-icon"]}`}></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-key-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  OTP Verification
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>
                Time-To-Live Logic
              </div>
              <p>
                Secure, time-limited One-Time Passwords guard
                critical operations — account registration, password
                changes, and order cancellations — with email-based
                2-step verification.
              </p>
            </div>
          </div>
        </div>

        <h4 className={styles["lp-subsection-title"]}>
          Automated Mailing &amp; Integrations
        </h4>
        <div
          className={styles["lp-grid"]}
          style={{
            gridTemplateColumns:
              "repeat(auto-fit, minmax(240px, 1fr))",
          }}
        >
          <div className={styles["lp-eng-card"]}>
            <i
              className={`bi bi-envelope-paper ${styles["lp-eng-card-bg-icon"]}`}
            ></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-envelope-paper-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Receipt Dispatch
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>SMTP / Resend</div>
              <p>
                Instantly packages the generated PDF invoice and
                emails it directly to the customer&apos;s inbox upon a
                successful checkout — fully automated.
              </p>
            </div>
          </div>

          <div className={styles["lp-eng-card"]}>
            <i
              className={`bi bi-envelope-check ${styles["lp-eng-card-bg-icon"]}`}
            ></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-envelope-check-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  OTP Dispatch
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>SMTP / Resend API</div>
              <p>
                OTP codes for registration, password changes, and
                cancellations are instantly composed and relayed to
                the customer&apos;s inbox via the email API.
              </p>
            </div>
          </div>

          <div className={styles["lp-eng-card"]}>
            <i
              className={`bi bi-credit-card ${styles["lp-eng-card-bg-icon"]}`}
            ></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-credit-card-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Payment Gateway
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>
                Razorpay · HMAC-SHA256
              </div>
              <p>
                A secure 2-step checkout pipeline using server-side
                HMAC-SHA256 signature validation to prevent
                client-side cart spoofing before any order is
                committed.
              </p>
            </div>
          </div>

          <div className={styles["lp-eng-card"]}>
            <i
              className={`bi bi-file-earmark-pdf ${styles["lp-eng-card-bg-icon"]}`}
            ></i>
            <div className={styles["lp-eng-card-inner"]}>
              <div className={styles["lp-eng-card-header"]}>
                <i className="bi bi-file-earmark-pdf-fill"></i>
                <h3 className={styles["lp-eng-card-title"]}>
                  Dynamic Receipts
                </h3>
              </div>
              <div className={styles["lp-eng-badge"]}>
                pdfkit · Node.js
              </div>
              <p>
                High-fidelity PDF invoices generated on the fly,
                embedding brand assets, exact timestamps,
                itemised totals, and delivery slot details for every
                completed order.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ── Register nudge at the very bottom ── */}
      <div className={styles["lp-register-nudge"]}>
        <p>New to Fresh Picks?</p>
        <Link href="/register" className="btn btn-primary btn-lg px-5">
          <i className="bi bi-person-plus me-2"></i>
          Create an Account
        </Link>
      </div>
    </div>
  );
}

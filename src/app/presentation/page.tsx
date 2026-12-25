import Link from "next/link";
import styles from "./presentation.module.css";

/**
 * S2 — Presentation page.
 * Exact approved content per DESIGN.md S2 (OQ-7 resolution):
 * "Fresh Picks Next is a production-grade grocery e-commerce app.
 * Frontend: Next.js 15 (App Router) + React 19 + TypeScript, styled
 * with Bootstrap 5.3 and the Fresh Picks design system. Backend:
 * Next.js route handlers, PostgreSQL via Drizzle ORM, Redis for
 * sessions, caching, rate limiting and realtime pub/sub. Payments:
 * Razorpay with signature-verified, replay-safe webhooks. Email:
 * SMTP locally, Resend in the cloud. Realtime: Server-Sent Events
 * for live admin order updates. Deployment: Docker Compose — app +
 * Postgres + Redis, with migrations, seeds and health checks on
 * start."
 */

export default function PresentationPage() {
  return (
    <div className="container">
      {/* ── Hero ── */}
      <div className={styles["presentation-hero"]}>
        <i
          className={`bi bi-basket3-fill ${styles["presentation-logo"]}`}
          aria-hidden="true"
        ></i>
        <h1 className={styles["presentation-title"]}>Fresh Picks</h1>
        <p className={styles["presentation-tagline"]}>
          Your neighbourhood grocery store, now online.<br />
          Fresh produce, fast delivery.
        </p>
        <Link
          href="/"
          className="btn btn-primary btn-lg px-5 py-3"
          style={{ fontSize: "1.1rem", fontWeight: 600 }}
        >
          <i className="bi bi-rocket-takeoff me-2"></i>Get Started
        </Link>
      </div>

      {/* ── Approved Content ── */}
      <div className="presentation-content mt-5">
        <p className="lead" style={{ lineHeight: 1.8 }}>
          Fresh Picks Next is a production-grade grocery e-commerce app.
          Frontend: Next.js 15 (App Router) + React 19 + TypeScript,
          styled with Bootstrap 5.3 and the Fresh Picks design system.
          Backend: Next.js route handlers, PostgreSQL via Drizzle ORM,
          Redis for sessions, caching, rate limiting and realtime
          pub/sub. Payments: Razorpay with signature-verified,
          replay-safe webhooks. Email: SMTP locally, Resend in the
          cloud. Realtime: Server-Sent Events for live admin order
          updates. Deployment: Docker Compose — app + Postgres + Redis,
          with migrations, seeds and health checks on start.
        </p>
      </div>
    </div>
  );
}

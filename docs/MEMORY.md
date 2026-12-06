# Project Memory

Owner: coordinator. Keep entries to **1–2 concise lines** with date and pointer to `docs/adr/` when architectural. No secrets or personal data. Max 150 lines.

## Decisions (link `docs/adr/`)
- 2026-12-04: Fresh Picks migrated from Flask to Next.js (App Router, TS) + PostgreSQL + Redis, Dockerized; legacy `legacy-fresh-picks/` is read-only reference, never shipped (task: .agents/tasks/flask-to-nextjs-migration.md).

## Constraints
- 2026-12-04: Only Razorpay, email-API and SMTP keys may be copied from legacy `.env`; all other secrets need fresh user permission.
- 2026-12-04: Emailer chosen by env var (`MAILER_PROVIDER`) — SMTP locally, cloud = Resend (SendGrid dropped, D1 approved 2026-12-05).

## Conventions
- 2026-12-04: Exact UI/copy/flow replica of legacy app required; server decides prices, totals, stock.

## Pitfalls

## User preferences
- 2026-12-04: Work in small logical steps — one small task per subagent delegation, verify between steps, feature by feature; no large all-at-once handoffs.
- 2026-12-04: Commit in small logical units — each onboarding doc (and each small work unit) gets its own commit as it completes; push/merge only with explicit user approval.
- 2026-12-04: Architecture baseline (proposed ADRs 0001–0005, accepted only at plan gate): Drizzle ORM, pdfkit receipts, Redis pub/sub admin SSE, signed stateless-cookie session + session_version, env-selected mailer abstraction → `docs/ARCHITECTURE.md`.
- 2026-12-05: User decisions locked (PRD gate): D1–D4 approved (D2 amended — freebie threshold configurable, default ₹500); OQ-1 cancel on payment.failed but cart persists; OQ-2/3 rate limits + p95 targets per proposal; OQ-4 order deletion = soft delete (deviation); OQ-5 no key rotation; OQ-6 → Node 24 LTS + TS 6.x (Docker host-agnostic) → `docs/PRD.md`, `docs/TECH-STACK.md`.
- 2026-12-05: Runtime pins moved to Node 24.23.0 + TS 6.0.3 (registry-verified; TS 7.x out of scope for the locked ecosystem); @types/node follows the runtime major (→24.x); freebie threshold = env var `FREEBIE_TRIGGER_AMOUNT` (default ₹500).
- 2026-12-05: ARCHITECTURE.md drift-synced to locked decisions (zero stale assumption markers; base image node:24.23.0-alpine); @types/node pinned 24.19.4 → `docs/ARCHITECTURE.md`, `docs/TECH-STACK.md`.
- 2026-12-05: DB.md filled (9 tables): soft delete on orders, `session_version` on users+admins (legacy latent AttributeError), OTP salted-hash + TTL, money → numeric(12,2), CHECK stock ≥ 0, `free_items.min_trigger_amt` dropped (env var instead), single fresh Drizzle baseline migration → `docs/DB.md`.
- 2026-12-05: API-CONTRACTS.md filled: 43 endpoint contracts + 60/60 route mapping; HMAC-verified replay-safe webhook, 429 conventions, server-authoritative totals, CSRF = origin check + SameSite=Lax → `docs/API-CONTRACTS.md`. Doc cycle paused after this commit (user hold) — DESIGN/SECURITY/DEPLOYMENT pending go-ahead.
- 2026-12-06: user decision — OQ-4 PRD wording stays as-is (wording fix declined); soft-delete decision unchanged. Doc cycle resumed same day on user go-ahead.
- 2026-12-06: DESIGN.md filled: exact-replica UI spec (60/60 route mapping, 18 screens with all fixed states, tokens from legacy CSS, SSE UX per ADR-0003) → `docs/DESIGN.md`. 8 open questions OQ-1–OQ-8 pending user confirmation; admin DELETE = no stock restore (aligned to API-CONTRACTS:373).

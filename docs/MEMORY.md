# Project Memory

Owner: coordinator. Keep entries to **1–2 concise lines** with date and pointer to `docs/adr/` when architectural. No secrets or personal data. Max 150 lines.

## Decisions (link `docs/adr/`)
- 2026-12-04: Fresh Picks migrated from Flask to Next.js (App Router, TS) + PostgreSQL + Redis, Dockerized; legacy `legacy-fresh-picks/` is read-only reference, never shipped (task: .agents/tasks/flask-to-nextjs-migration.md).

## Constraints
- 2026-12-04: Only Razorpay, email-API and SMTP keys may be copied from legacy `.env`; all other secrets need fresh user permission.
- 2026-12-04: Emailer chosen by env var — SMTP locally, cloud uses legacy provider (SendGrid, to confirm).

## Conventions
- 2026-12-04: Exact UI/copy/flow replica of legacy app required; server decides prices, totals, stock.

## Pitfalls

## User preferences
- 2026-12-04: Work in small logical steps — one small task per subagent delegation, verify between steps, feature by feature; no large all-at-once handoffs.
- 2026-12-04: Commit in small logical units — each onboarding doc (and each small work unit) gets its own commit as it completes; push/merge only with explicit user approval.

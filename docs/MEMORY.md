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
- 2026-12-20: ioredis 6.x `connect()` is NOT idempotent on a shared lazyConnect singleton (second call rejects) — use status-aware `ensureConnected()` in `src/lib/redis.ts` (ready→resolve, join in-flight, connecting/reconnecting→wait-ready capped 5s, wait/end→connect). Root cause of the /api/health 503; task: .agents/tasks/fix-test-failures-next16-compat.md.
- 2026-12-20: postgres.js tagged templates bind interpolated strings as `$n` VALUES — never place SQL fragments/identifiers in a tagged template; whitelist columns into a plain string and bind data via params (`pool.unsafe(query, params)`). Same class bit PATCH /api/users/me (fixed) and products/[veg_id] (scheduled follow-up).
- 2026-12-20: `session_version` bump belongs to credential-change routes ONLY (login, change-password, reset — SECURITY.md/ADR-0004); a profile-edit bump invalidated the caller's own cookie (post-save 401→login). Stale-session guard = cookie version vs DB on every request.
- 2026-12-20: Next 16.5.1: `middleware.ts` → `proxy.ts` (export `proxy`, no `runtime:"edge"`); `cookies()` is async (unit tests must mock next/headers); Playwright project `timeout` sits beside `name`/`use`, not inside `use:`.
- 2026-12-20: drizzle-kit stable line = 0.31.x (1.0.0 still RC; rc.6 broke db:generate via cockroach-core subpath); generated migrations + journal live in `src/db/migrations/`, bookkeeping in the `drizzle.__drizzle_migrations` schema → docs/DB.md.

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
- 2026-12-06: DESIGN.md filled: exact-replica UI spec (60/60 route mapping, 18 screens with all fixed states, tokens from legacy CSS, SSE UX per ADR-0003) → `docs/DESIGN.md`. Admin DELETE = no stock restore (aligned to API-CONTRACTS:373). All 8 OQs resolved by user same day: OQ-2 copy fix = approved deviation, OQ-6 four a11y fixes approved, OQ-7 `/presentation` new-stack copy approved, OQ-1 contract clause clarified (no behaviour change); OQ edits applied to DESIGN.md + API-CONTRACTS.md.
- 2026-12-06: SECURITY.md + DEPLOYMENT.md filled → **doc cycle 10/10 done**. Hashing = bcrypt 6.0.0 cost 12 (user decision OQ-SEC-1 — the one approved new dependency; pin + NAPI-prebuild note in TECH-STACK.md); SESSION_HMAC_SECRET approved as 4th secret (OQ-SEC-2); `bcrypt.compare` timing-safety note → security-auditor at build time. DEPLOYMENT.md: normative `.env.example` spec, compose (app + postgres:16.16-alpine + redis:7.4-alpine, healthchecks), multi-stage non-root image, CI stages, rollback, `/api/health` boot verification. DB.md L163 OTP wording fixed to 6+ digits. First 6-commit run died on 2026-12-07 server restart at 0/6 (no loss); re-run approved by user → then 10/10 doc verification (existence + cross-doc consistency) → M3 migration plan → user plan-approval gate.
- 2026-12-07: 6-commit queue landed (0886e57→1bc2d6b on 964f2b3; second attempt after two cancellations at 0/6, no loss; no push). **Docs phase effectively complete** — final 10/10 verification pass in flight, then M3 migration plan → user plan-approval gate.
- 2026-12-07: 10/10 verification pass passed (cross-doc consistency all green). M3 plan (16 modules M1–M16, `.agents/tasks/flask-to-nextjs-migration.md` § Plan) **approved at the mandatory plan-approval gate** → ADRs 0001–0005 → `accepted`. User: **no implementation yet** — complete plan phase and **push `main` to origin** (approved 2026-12-07); M1 `feat/scaffold` waits for explicit go-ahead.
- 2026-12-07: **Plan phase CLOSED** — ADRs accepted (commit 102b28f) + records sync (8fb3570) committed; **first push to origin/main succeeded** (local = remote = 8fb3570, tree clean, full history 13 commits). Implementation NOT started; M1 `feat/scaffold` awaits the user's explicit go-ahead.

- 2026-12-12: **M6 (Catalog) code complete** — shop page (S9), product image route with path traversal prevention, admin inventory page (S7), CacheService (Redis-backed with TTL invalidation), GET/patch routes for products and promo-items; 50 tests pass, lint/build green; task: .agents/tasks/module-6-catalog.md.
- 2026-12-20: **FIX2 branch complete, merge-pending** — `fix/test-failures-next16-compat` (26 commits): all 108 original failures + second/third-wave defects fixed (PATCH SQL binding, session-bump removal per ADR-0004, cart is_free, redis ensureConnected, drizzle generated migrations); gates green (unit 255/255, E2E 24/24); reviewer approve + security-auditor PASS (zero critical/high). User decision: merge as-is; follow-ups scheduled (malformed-JSON→400 ×15 routes, OTP-flow runtime confirmation, ADR-0004 session-check gap, SECURITY.md drift, order_items FK cascade decision, instrumentation.ts claim).

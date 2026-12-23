# Tasks

Owner: coordinator. Module-wise index of work; details live in linked task files.

## Module: flask-to-nextjs-migration

| ID | Task | Class | Status | Task file | Updated |
|---|---|---|---|---|---|
| M1 | Legacy inventory (routes, models, flows, integrations, defects) | complex | done | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-04 |
| M2 | Onboarding docs (TECH-STACK → DEPLOYMENT, serial) | complex | done | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-07 |
| M3 | Migration plan: modules → submodules → tasks w/ acceptance criteria | complex | done | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-07 |
| M4 | User plan approval + legacy-drop decisions | complex | done | .agents/tasks/flask-to-nextjs-migration.md | 2026-12-07 |
| M5 | Auth (user + admin, OTP) — full flow, pages, rate-limiting, profile | complex | done | .agents/tasks/module-5-auth.md | 2026-12-12 |
| M6 | Catalog (shop, inventory, CacheService, image route) | complex | done | .agents/tasks/module-6-catalog.md | 2026-12-12 |
| M8 | Checkout + Payments (Razorpay order, verify, webhook, atomic stock, freebie injection) | complex | done | .agents/tasks/module-8-checkout-payments.md | 2026-12-19 |
| UT | Full unit test suite — M5 Auth, M6 Catalog, M8 Checkout | standard | done | .agents/tasks/full-unit-test-suite-m5-m6-m8.md | 2026-12-19 |
| E2E | Playwright E2E tests — all modules (M5, M6, M8) | standard | done | .agents/tasks/e2e-playwright-tests-all-modules.md | 2026-12-19 |
| FIX | Session Edge Runtime crypto fix (Web Crypto API) | standard | done | — | 2026-12-19 |
| FIX2 | Fix all test failures + Next 16 compat (typecheck, unit, E2E, middleware→proxy) | standard | done | .agents/tasks/fix-test-failures-next16-compat.md | 2026-12-20 |
| M9 | Orders + Cancel + Receipts | complex | planned | .agents/tasks/module-9-orders-cancel-receipts.md | 2026-12-19 |
| FU1 | Malformed JSON → 400 across 15 API routes + negative unit tests — ALL gates green (implementer 5 commits `9e8322d`/`1be6e85`/`4b5a750`/`92781e6`/`31c8693`; tester ALL 6 PASS: runtime ×15 never-500 + probe5 6/6 → U1005; reviewer APPROVE zero findings, 4 optional observations); docs-sync done (API-CONTRACTS :49-51 global one-liner + TASKS/MEMORY records); **DELIVERED: user-approved push + FF-merged to main (FU2 pattern, base 619f964); branches retained** | standard | done | .agents/tasks/fix-malformed-json-400.md | 2026-12-21 |
| FU2 | OTP login/register flows — root-cause fixed + bundle + docs-synced (fp_flow Path ×3 issuers + clear-path, verify-otp SQL + :148 phantom created_at, register user_id via src/lib/ids max-scan, PK-scoped retry, cookie-attr pins) — ALL gates green (tester ×2 re-verify, reviewer approve + bundle re-check, auditor GATE PASS), runtime e2e proven ×3 (register 6/6 → U1004, both logins, R1 PATCH); **DELIVERED: pushed + FF-merged to main @ 619f964 (12 commits); branches retained** | unclear-failure | done | .agents/tasks/verify-otp-flows-runtime.md | 2026-12-21 |
| FU3 | Session hardening — ADR-0004 per-request check gap + related security lows + SECURITY.md alignment | complex | planned | .agents/tasks/session-check-hardening.md | 2026-12-20 |
| RES | M1–M8 residuals — R1 ✓(FU2), R2 gitignore ✓, R3 users/me 403 alignment ✓, R4 razorpay `orders` plural ✓, R9 checkout ID allocation → ids.ts ✓ (runtime proof = NAMED GAP: Turbopack NODE_ENV compile-time wall), F1/F2 checkout stock `.count` fix + regression ✓, E2E infra ✓, F6/F9 spec docs aligned in-merge ✓ — ALL gates green, reviewer FINAL APPROVE, auditor APPROVE (zero open critical/high); R5–R8 → FU3 plan review; follow-ups: stub-gate redesign + F5 proxy 401-JSON = own tasks, O2/O3/F3/F4/F7 → FU backlog; **DELIVERED: user-approved push + FF-merge to main (branches retained)** | complex | done | .agents/tasks/fix-module-residuals.md | 2026-12-22 |
| STUB | Razorpay stub-gate redesign + mailer guard fix — `RAZORPAY_STUB` runtime flag (D1–D8; **R9 named-gap mechanism CLOSED** with live runtime proof ORD1001 max+1, zero real API calls) + D9 nested polarity flip (V1/V2 pre-fix verified; dev recipe restored); O3 folded in + **CLOSED** (auditor-confirmed); 9 commits on `fix/razorpay-stub-flag` (`df5c4f0`…`cda0c79`); tester 326/326 ×3 + E2E 24/24 + reviewer APPROVE + auditor APPROVE (zero critical/high/medium/low; prod DCE artifact-verified); **DELIVERED: user-approved push + FF-merge to main (branch retained)** | standard | done | .agents/tasks/razorpay-stub-gate-runtime-flag.md | 2026-12-23 |
| F5 | Proxy 401/403 JSON for unauthenticated API requests — user-protected `/api/*` → 401 `Not logged in` (D2) + `/api/admin/*` → 401 unauth / 403 `Admin only` (user-approved Q1 extension; D5-revised/D6); response-shape only — admin-branch conditions byte-identical (D7 refined trigger; risk normal); 3 commits on `fix/proxy-api-401` (`a1f4a32`/`589e00c`/`b087188`); tester AC1–AC8 ALL PASS (13/13 probes ×3 + gates green + R3 re-proved + zero Razorpay calls); reviewer APPROVE-with-notes (AC8 per-item MET, no D7 trigger, auditor not required); docs-sync + push gate pending | standard | in-progress | .agents/tasks/proxy-api-401-json.md | 2026-12-23 |

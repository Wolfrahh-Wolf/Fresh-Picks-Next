# Module 5 — Auth (user + admin, OTP)

Status: planned
Class: complex
Risk: high

## Goal
Complete M5: implement the full auth flow — login/logout with OTP, register+OTP+create-user, password reset, password change, resend-OTP, rate limiting (Redis-backed), user profile API + pages, admin guard pages, and wired-up Navbar with role-aware rendering.

## Context summary
2026-12-12: M1–M4 code complete. M5 partial: auth utilities (bcrypt, session, OTP) exist; login/admin/login, register, verify-otp, logout API routes exist but are incomplete (OTP generated/stored but email never sent, verify-otp doesn't create new users). M5 needs full implementation of all auth routes, pages, rate-limiting service, profile API, and Navbar role-aware rendering.

## What exists (from M1–M4 + partial M5)
- `src/lib/auth.ts` — bcrypt cost 12, verifyPassword + timingSafeCompare
- `src/lib/session.ts` — HMAC-SHA256 session cookies, create/parse/clear
- `src/lib/otp.ts` — 6-digit OTP, salted hash, TTL, attempt tracking
- `src/lib/redis.ts` — ioredis client (basic ping only)
- `src/lib/mailer.ts` + providers — SMTP/Resend/Stub transports (M4)
- `src/lib/config.ts` — env validation, mailer config
- `src/db/schema.ts` — 9 tables including users, admins, otp_verifications
- `src/db/index.ts` — postgres.js pool
- `src/db/seed.ts` — synthetic seed data
- `src/app/api/auth/login/user/route.ts` — generates/stores OTP but **doesn't send email**
- `src/app/api/auth/login/admin/route.ts` — same gap as above
- `src/app/api/auth/register/route.ts` — generates/stores OTP but **doesn't send email or create user on verify**
- `src/app/api/auth/verify-otp/route.ts` — validates OTP + creates session but **doesn't create new user account after OTP verify (register flow)**
- `src/app/api/auth/logout/route.ts` — works (clears cookie)
- `src/middleware.ts` — basic session gate, hardcoded paths
- `src/components/Navbar.tsx` — role-aware shell but **hardcoded anonymous**
- `src/app/api/mailer/health/route.ts` — mailer health check

## What needs to be built

### A. Rate Limiting Service (Redis-backed, replaces in-memory stubs)
- `src/lib/rate-limit.ts` — Redis-based rate limiter with windowed counters
- Wrappers: login (5/15 min per account+IP), OTP-send (3/hr/email), OTP-verify (5/flow), password-reset (3/hr/email)
- Redis down → fail closed with 503
- Returns `{ allowed, retryAfter }`

### B. Email OTP Sending Service
- `src/lib/auth/otp-email.ts` — sends OTP email via mailer for each purpose (login, register, password-reset, password-change, cancel-order)
- Uses 4 legacy email templates (copied from DESIGN.md)
- Never logs OTP plaintext

### C. Auth API Routes (complete/incomplete)

**Fix existing routes:**
1. `src/app/api/auth/login/user/route.ts` — **send OTP email** after DB insert (currently only stores)
2. `src/app/api/auth/login/admin/route.ts` — **send OTP email** after DB insert
3. `src/app/api/auth/register/route.ts` — **send OTP email** after DB insert (currently only stores)
4. `src/app/api/auth/verify-otp/route.ts` — for register flow: **create user account** after OTP verify (generate U#### ID, insert into users table with hashed password — wait, register route creates OTP but not the user. Need to re-think: register route should store temp data, verify-otp creates the user with the password. Actually the legacy flow: register route stores user data + hashed password, then OTP verify creates the active account. Let me check... The register route currently only stores OTP. The verify-otp needs to: for register purpose, create the user. But the password was submitted in the register route. So: register route → store user with hashed password + OTP → verify-otp → activate the account.)

Actually, re-reading the register route: it validates form data, checks username uniqueness, generates/stores OTP. But it does NOT hash the password or store any user data. The verify-otp route currently only verifies OTP and creates session. For the register flow:
- Register route: validate → check uniqueness → store OTP → **hash password + INSERT user with inactive/pending status** → send OTP email
- Verify-OTP route: for purpose="register" → **activate the user** (set active flag) → create session

Wait, looking at the schema: there's no "active" flag on users. Let me re-examine. The legacy flow probably creates the user immediately and then verifies. Or the register route creates a "pending" user that gets activated.

Looking at the schema.ts: users table has no "active" column. So the register route must create the user with a hashed password, then OTP verify completes the registration. Or: the verify-otp for register purpose creates the user.

Given that the register route has the password in the request body but doesn't store it, and verify-otp has no password in its input, the flow must be:
1. Register route: validate → check uniqueness → **hash password → INSERT user with hashed password → generate/store OTP → send OTP email**
2. Verify-OTP route: for purpose="register" → **session creation only** (user already exists from register step)

This is the correct interpretation. The register route must hash the password and INSERT the user row before generating the OTP.

**New routes to create:**
5. `src/app/api/auth/register/resend-otp/route.ts` — resend registration OTP
6. `src/app/api/auth/password-reset/request/route.ts` — request reset (no enumeration, 3/hr/email)
7. `src/app/api/auth/password-reset/confirm/route.ts` — confirm reset with hashed token (15 min, single-use)
8. `src/app/api/users/me/password/send-otp/route.ts` — password-change OTP send
9. `src/app/api/users/me/password/resend-otp/route.ts` — password-change resend OTP
10. `src/app/api/users/me/password/route.ts` — PATCH password change (old password + new password + OTP verify)
11. `src/app/api/users/me/route.ts` — GET user profile
12. `src/app/api/users/me/patch/route.ts` — PATCH user profile

### D. Pages
13. `src/app/login/[role]/page.tsx` — login page (role: user/admin), with form-label a11y fix (OQ-6 #4)
14. `src/app/register/page.tsx` — registration form (all user fields)
15. `src/app/reset-password/page.tsx` — password reset request + confirm
16. `src/app/dashboard/page.tsx` — user dashboard shell
17. `src/app/profile/page.tsx` — user profile page
18. `src/app/settings/security/page.tsx` — password change page

### E. Navbar Wiring
19. `src/components/Navbar.tsx` — wire session-based role detection (use getSessionFromRequest from middleware pattern, or pass role via context/server component)

### F. Middleware Updates
20. `src/middleware.ts` — update public/protected paths, add password-reset, users/me paths to matcher

## Acceptance Criteria

1. **Login matrix**: correct credentials → OTP email sent (stub captures it in tests); wrong password → 401 with same message for unknown user; 5th wrong attempt → 429 with Retry-After
2. **Register + create**: submit → user created in DB with hashed password + OTP stored → OTP email sent; verify OTP → session created; duplicate username → 409
3. **Password reset**: request → no enumeration (same response for known/unknown email), 3/hr limit; confirm → hashed single-use token, 15 min TTL, session_version++, success → new password works
4. **Password change**: old password + new password + OTP verify → password updated, all other sessions invalidated (session_version check), new password works
5. **Logout**: clears cookie, redirect works
6. **OTP brute-force hardening**: 5 wrong attempts → 429 (NFR-003), attempts counter in DB
7. **Profile API**: GET returns own data; PATCH validates format/uniqueness; foreign ID → 403
8. **Server-side page guards**: unauthenticated → redirect to login; user role on admin page → 403 redirect
9. **Rate limits**: all NFR-003 limits enforced via Redis (or 503 if Redis down)
10. **Pages render**: /login/[role], /register, /reset-password, /dashboard, /profile, /settings/security — all with legacy copy and dark theme
11. **Navbar**: shows role-aware links (user/admin/anonymous)
12. **Email never logs OTP plaintext**
13. **bcrypt.compare timing-safe**: post-check via re-derive + constant-time compare (carry-forward from SECURITY.md L205)
14. **Unit tests**: auth, session, OTP, rate-limit, mailer — all green
15. **lint + typecheck + build + unit green**

## Scope
- Changes: all files listed above
- Out of scope: catalog (M6), cart (M7), checkout (M8), orders (M9), admin modules (M10–M13), Docker (M14), E2E (M15)

## Skills
- No specific stack-* skill refs needed (all stack decisions already locked)
- Use context7 for any library version questions
- Reference: src/lib/ (existing), src/app/api/auth/ (existing), docs/PRD.md (FR-001 to FR-007, FR-026), docs/SECURITY.md, docs/API-CONTRACTS.md

## Return
Standard agent report

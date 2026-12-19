# Module 5 — Auth (user + admin, OTP)

Status: done
Class: complex
Risk: high

## Goal
Migrate authentication module: user + admin login with OTP, user profile, admin session gate, rate-limiting, and session persistence.

## Evidence
- All M5 acceptance criteria met
- Branch: feat/auth (pushed and merged to main)
- Session persistence via `session_version` column
- OTP salted-hash + TTL authentication
- Admin/role checks via `requireAdmin()` / `requireUser()`

## Scope
- `src/lib/session.ts` — session persistence with `session_version`
- `src/lib/otp.ts` — OTP generation, hashing, TTL
- `src/app/api/auth/login/route.ts` — OTP login flow
- `src/app/api/auth/verify/route.ts` — OTP verify flow
- `src/app/api/auth/register/route.ts` — User registration
- `src/app/api/auth/logout/route.ts` — Logout
- `src/app/api/auth/admin/verify/route.ts` — Admin session verification
- `src/app/profile/user/page.tsx` — User profile page
- `src/components/AdminRoute.tsx` — Admin route guard
- `src/lib/rate-limit.ts` — Rate limiting middleware
- `src/middleware.ts` — Session gate for protected routes

## Acceptance criteria
- [x] User login via OTP (email → verify → session)
- [x] Admin login via OTP with role enforcement
- [x] User profile page (editable fields)
- [x] Rate limiting: OTP send 3/hr/email, OTP verify 5/flow, login 5/15min
- [x] Session persistence via `session_version` column
- [x] Admin endpoints return 401 for non-admin role
- [x] Logout invalidates session

## Context summary
M5 (Auth) code complete. User + admin OTP login, profile page, rate limiting, session persistence with `session_version`. Branch pushed and merged to main.

## Handoff notes
- All auth patterns (requireAdmin, requireUser, session gate) used by M6 catalog routes
- Rate limiting keys: IP + email + endpoint scope
- `session_version` prevents concurrent session collisions

## Next step
M6 (Catalog) - shop page, inventory admin, CacheService, image route.

## Docs impact
- docs/TASKS.md: needs coordinator update (M5 row)
- docs/MEMORY.md: needs coordinator update (M5 entry)
- Missing stack-* refs: redis, razorpay, resend, drizzle

## Open questions
none

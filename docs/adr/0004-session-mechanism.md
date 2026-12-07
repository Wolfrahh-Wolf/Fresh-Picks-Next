# 0004. Session mechanism: signed stateless cookie + `session_version` over a Redis server-side session store

- Status: accepted (2026-12-07, M3 plan gate)
- Date: 2026-12-04

## Context
The new app must authenticate customers, vendors, and admins across **two or more stateless containers** (A6). FR-005/N8 requires **uniform invalidation of all active sessions** on password change **and** on password reset. The legacy app used server-side sessions with a `session_version` column on `users`/`admins`. The PRD requires no per-session revocation, no "active sessions" listing, and no cross-device kill from a single logout (a legacy logout only destroyed the current session). Redis is already a hard dependency (ADR 0003, N22 caching).

## Decision drivers
- Uniform invalidation on change and reset (FR-005/N8) — both candidate options can express this via a version check.
- Auth must keep working when Redis is degraded (Redis is used for cache + SSE, not the auth correctness path).
- Simplicity and reversibility: no session lifecycle code (create/store/renew/destroy, TTL sweeps).
- Horizontal scaling: any container must validate any request.

## Options considered
1. **Signed stateless session cookie** (HMAC-SHA256 over a compact payload: subject id, role, `session_version`, expiry), validated on each request against the current `session_version` in Postgres (with a short-TTL, authz-aware Redis cache key per N27). Logout = client-side cookie deletion.
2. **Redis server-side session store** (opaque session-id cookie → Redis hash with TTL, mirroring the legacy Flask model).

## Decision
Use **Option 1: a signed stateless session cookie**.

- The cookie carries `subject_id`, `role`, `session_version`, and an absolute expiry; it is HMAC-signed with a server secret (secret management in `docs/SECURITY.md`; algorithm and cookie attributes — `HttpOnly`, `Secure`, `SameSite` — are specified there, not here).
- Validation: signature check, expiry check, then compare embedded `session_version` with the current value from the users/admins row (read through the Redis cache; cache keys include user id + version so a bump invalidates them).
- **Uniform invalidation:** password change or reset increments `session_version` and deletes the affected cache keys — every cookie minted before the bump fails validation on all containers.
- Logout deletes the cookie (other devices stay signed in, matching legacy behaviour). A forced global kill for one account is available as the version-bump path (same as change/reset).

## Consequences
- Positive: no session lifecycle code; auth correctness depends only on Postgres (Redis is an acceleration, not a dependency — on cache miss/Redis failure the validation falls back to a direct DB read).
- Positive: trivially horizontal: any container validates any cookie; no sticky sessions.
- Positive: one mechanism covers login, logout, change, reset, and (future) admin disable.
- Negative: no per-session revocation or session enumeration — explicitly out of scope (recorded here as a non-goal; revisit only if a requirement appears).
- Negative: rotating the signing secret forces everyone to re-login (documented operational consequence; low frequency).
- Negative: slightly larger cookie than an opaque id (negligible at this payload size).

## Verification
- Unit tests: sign/verify round-trip; tampered payload rejected; expired cookie rejected; stale `session_version` rejected.
- Integration tests: after password change and after reset, every pre-existing cookie (customer and admin) returns 401; a fresh login works (FR-005/N8).
- Integration test (2 app instances): login through instance A, authenticated request through instance B succeeds.
- Regression: logout on one device leaves other devices' sessions valid (parity with legacy).

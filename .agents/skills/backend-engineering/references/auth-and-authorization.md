# Authentication & Authorization

Exact parameters, lifetime rules, and security traps for backend authn/authz.

## Rules & Defaults

- **Session vs. JWT:** browser/SSR → opaque server session (Redis/DB) + `HttpOnly; Secure; SameSite=Lax` cookie (`Strict` for admin/sensitive); stateless/mobile/M2M → short-lived JWT (`exp <= 15m`, `RS256`/`EdDSA`) + rotating refresh token (revoke whole token family on reuse).
- **Session lifecycle:** enforce both **idle** (30m–24h) and **absolute** (7–30d) expiry; regenerate session ID on login/MFA/privilege change (anti-fixation); delete server record on logout. Never store tokens in `localStorage`.
- **CSRF (cookie auth):** `SameSite=Lax` alone is insufficient for subdomains/non-simple requests — enforce `Origin`/`Referer` allowlist on state-changing routes (plus CSRF token for cross-origin form POSTs).
- **JWT verification:** pass an explicit algorithm allowlist (blocks `alg: none` and `HS256` key confusion); validate `iss`, `aud`, `exp`, `nbf`; rotate via `kid` + bounded-TTL JWKS cache. Avoid mutable roles/PII in long-lived claims without an epoch/revocation check.
- **Password hashing:** **Argon2id** (`m >= 65536` KiB, `t >= 3`, `p >= 4`) or **bcrypt** (`cost >= 12`; pre-hash or reject >72 bytes to prevent silent truncation).
- **Tokens & secret comparisons:** reset/magic-link tokens ≥128-bit CSPRNG, stored **hashed** (`SHA-256`), ≤15 min TTL, single-use, revoke active sessions on reset. Compare API keys, webhook HMACs, CSRF tokens, and reset digests with constant-time compare (`crypto.timingSafeEqual` / `hmac.compare_digest`), never `===`/`==`.
- **Auth errors:** return generic messages (`"Invalid credentials"`) and avoid timing differences on unknown emails.
- **OAuth 2.0 / OIDC:** require **PKCE (`S256`)**, session-bound `state`, ID-token `nonce`, and exact redirect URI matching (no prefix/wildcard). Never auto-link OAuth identity to an existing account unless `email_verified === true`.
- **Authorization (`authenticate → authorize → access`):** deny by default (`401` unauthenticated, `403` forbidden, `404` when existence is confidential). Scope every DB query/mutation by `ownerId`/`tenantId` from the verified server session — never from request body or `X-Tenant-Id`.

## Checks

- [ ] Auth/JWT/Argon2 library options match the locked version (`context7` if available, else official docs).
- [ ] Protected handlers enforce role + object/tenant ownership from server-side identity.
- [ ] Refresh rotation, session regeneration on login, and CSRF checks have integration tests.
- [ ] Cookies set `HttpOnly; Secure; SameSite`; passwords use Argon2id/bcrypt; secret comparisons are constant-time.

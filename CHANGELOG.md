# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **M5 Auth — full OTP-based flow** (high risk)
  - Redis-backed windowed rate limiting: login 5/15 min, OTP-send 3/hr/email, password-reset 3/hr/email; Redis-down → fail-closed with 5 min retry (`src/lib/rate-limit.ts`)
  - OTP email sending service with 5 template functions (login, register, password-reset, password-change, cancel-order) using legacy templates (`src/lib/auth/otp-email.ts`)
  - Auth API routes: login/user, login/admin, register, verify-otp, logout, register/resend-otp, password-reset/request, password-reset/confirm, users/me (GET/PATCH), users/me/password (send-otp/resend-otp/main)
  - Pages: login/[role], register, reset-password, dashboard, profile, settings/security, logout
  - Navbar wired with session-based role detection (server component, edge-compatible session decoder)
  - Middleware updated to cover auth, password-reset, and users/me paths
  - Config: SESSION_TTL_HOURS, FREEBIE_TRIGGER_AMOUNT added
  - Edge-compatible session decoder for Navbar (`src/lib/session-edge.ts`)

### Changed

### Fixed

- `reset-password` page: wrapped `useSearchParams()` in Suspense to fix Next.js 16 CSR bailout warning
- Navbar: replaced `crypto` import with edge-compatible session decoder to fix Edge Runtime compatibility
- Test env: all mailer tests updated with `SESSION_TTL_HOURS` env var
- Lint: resolved unused variable warnings across 9 files; replaced `<a>` elements with `<Link>` in register and reset-password pages
- TypeScript: async rate-limit wrapper calls now use `await`

### Security

- Anti-enumeration: login returns identical message for unknown user vs wrong password
- Role escalation prevention: derive role from DB OTP record, never trust client body
- OTP: 6-digit salted hash, 10-min TTL, 5-attempt brute-force protection (DB counter)
- Session: HMAC-SHA256, 4h TTL, HttpOnly/Secure/SameSite=Lax

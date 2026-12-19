# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **M6 Catalog** — shop page (DESIGN S9), product image route with path traversal prevention (F14), admin inventory page (S7), CacheService (Redis-backed, TTL 60/30/120 per endpoint), GET /api/products (public, 60s cache), GET /api/admin/inventory (admin, 60s cache), PATCH /api/products/[id] (stock/price/validity), PATCH /api/promo-items/[id] (free-item stock), CacheService invalidation on PATCH

### Changed

- Middleware updated to exclude all image extensions (.jpeg/.jpg/.gif/.webp) and /product_images/* from session gate

### Fixed

- GET /api/products made public per API-CONTRACTS (removed incorrect session gate)
- Product image URLs fixed from .jpg to .jpeg to match actual filenames
- PATCH /api/products/[id] removed non-existent updated_at column
- Middleware regex changed to non-capturing group for Turbopack compatibility
- Lint error removed (unused variable in PATCH route)

### Security

- Anti-enumeration: login returns identical message for unknown user vs wrong password
- Role escalation prevention: derive role from DB OTP record, never trust client body
- OTP: 6-digit salted hash, 10-min TTL, 5-attempt brute-force protection (DB counter)
- Session: HMAC-SHA256, 4h TTL, HttpOnly/Secure/SameSite=Lax

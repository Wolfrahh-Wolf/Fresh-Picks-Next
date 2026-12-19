# Module 6 - Catalog

Status: done
Class: complex
Risk: medium

## Goal
Migrate catalog module: shop page (DESIGN S9), product image route with path traversal prevention (F14), admin inventory page (S7), CacheService (Redis-backed), GET/patch routes for products and promo-items.

## Evidence
- 50/50 tests pass (50 unit tests: auth gates, validation, 401/403, 404, 400, image route, cache)
- npm run lint - 0 errors (4 pre-existing warnings in src/app/page.tsx, unrelated)
- npm run typecheck - 0 errors from M6 source files (pre-existing .next/types/validator.ts errors ignored)
- npm run build - compiled successfully (Turbopack)
- All M6 acceptance criteria met
- Branch: feat/catalog (13 commits, pushed and merged to main via PR)

## Scope
- src/app/shop/page.tsx - Shop page server component
- src/components/ShopPageClient.tsx - Shop page client component
- src/app/product_images/[filename]/route.ts - Product image route (F14)
- src/app/api/products/route.ts - GET /api/products (public, Redis cache 60s)
- src/app/api/admin/inventory/route.ts - GET /api/admin/inventory (admin auth, Redis cache 60s)
- src/app/api/products/[veg_id]/route.ts - PATCH /api/products/[id]
- src/app/api/promo-items/[vf_id]/route.ts - PATCH /api/promo-items/[id]
- src/lib/cache.ts - Redis-backed CacheService with TTL 60/30/120 per endpoint
- src/middleware.ts - Image extension exclusions
- src/constants/shop.ts - Shop page constants
- src/components/AdminInventoryClient.tsx - Admin inventory client component
- src/app/admin/inventory/page.tsx - Admin inventory page server component
- src/app/globals.css - Global CSS with shop + admin inventory styles

## Acceptance criteria
- [x] Public shop page lists products with images (DESIGN S9)
- [x] Product image route prevents path traversal (F14)
- [x] Admin inventory page shows products + free items (S7)
- [x] PATCH /api/products/[id] persists changes + invalidates cache
- [x] PATCH /api/promo-items/[id] persists changes + invalidates cache
- [x] GET /api/products cached in Redis (60s TTL, X-Cache header)
- [x] GET /api/admin/inventory cached in Redis (60s TTL, X-Cache header)
- [x] Admin endpoints return 401 for user role
- [x] GET /api/products is public (no session gate)
- [x] 50 tests pass
- [x] Lint green (0 errors)
- [x] Build compiles (Turbopack)

## Context summary
M6 (Catalog) code complete. 13 commits on feat/catalog branch. All quality gates pass. Branch pushed and merged to main via PR.

## Handoff notes
- docs/TASKS.md and docs/MEMORY.md need coordinator updates (permission-blocked during this session)
- Admin inventory page: editable-cell save actions deferred (not in scope)
- CacheService is Redis-backed only (D4 approved)

## Next step
M7 (Cart) - cart page, POST/GET/PATCH/DELETE /api/cart/* routes

## Research
- Read src/lib/redis.ts for ioredis client interface (CacheService)
- Read src/lib/session.ts for ParsedSession shape (auth gate pattern)
- Read docs/DESIGN.md S9/S7/S13 specs (shop page, admin inventory)
- context7 used for Redis ioredis patterns (CacheService implementation)

## Docs impact
- CHANGELOG.md updated with M6 completion entry (editable)
- docs/TASKS.md: needs coordinator update (M6 row + M2/M3/M4 status changes)
- docs/MEMORY.md: needs coordinator update (M6 entry)
- Missing stack-* refs: redis, razorpay, resend, drizzle

## Open questions
- Admin inventory page: editable-cell save actions (PATCH calls + toast display) deferred until next session

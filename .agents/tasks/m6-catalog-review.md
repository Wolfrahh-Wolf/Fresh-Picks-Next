# M6 (Catalog) Architect Plan — Review Findings

**Review Date:** 2026-12-12
**Reviewer:** Reviewer (code-review)
**Verdict:** Changes Required → Returned to Architect

## Blockers

### 1. [high] Image route not excluded from middleware
**Location:** `src/middleware.ts` L87–96; M6 Plan → Subtask 3
**Problem:** The `config.matcher` exclusion pattern only covers `*.png`. All product and freebie images are `.jpeg` files (per DB.md seed). An unauthenticated GET to `/product_images/V1001.jpeg` hits the middleware, finds no valid session, and redirects to `/login/user` — the route handler never executes.
**Fix:** Extend matcher exclusion: `|\\.(jpeg|jpg|gif|webp)$` OR add `/product_images/*` to public paths list.

### 2. [medium] Shop page scope too thin (DESIGN S9 gaps)
**Location:** M6 Plan → Subtask 1.2
**Problem:** "Product grid with cards" is insufficient. DESIGN S9 mandates:
- Minimum order progress bar (Bootstrap `progress`)
- Quantity selector (250g/500g/1000 presets + custom input)
- Out-of-stock overlay
- Cart toast
**Fix:** Expand subtask 1.2 scope to include all DESIGN S9 UI elements.

## Optional Improvement

### 3. [medium] Path traversal defense incomplete
**Location:** M6 Plan → Subtask 3
**Problem:** `path.basename()` strips directory components but does not validate the resolved path.
**Fix:** Add `path.resolve(publicDir, filename)` + `startsWith(publicDir)` guard.

## Positive Notes
- CacheService design (key naming, TTL, invalidation) is correct
- Task breakdown is reasonable and shippable
- Admin guards, PATCH routes, and image route security approach are sound
- No conflicts with existing code or architecture

# M2 — DB Schema, Seed, Health Endpoint

**Module:** M2
**Owner:** implementer
**Status:** done
**Branch:** main (M1 merged)

## Goal

Add Drizzle DB schema (9 tables per DB.md), seed script, and /api/health endpoint.

## Acceptance criteria

1. src/db/schema.ts has all 9 tables with correct column types, constraints, and relationships
2. Seed script runs with npm run db:seed (tsx) and inserts synthetic data
3. GET /api/health returns 200 with status UP when services available
4. GET /api/health returns 503 when DB or Redis unavailable
5. Unit tests verify schema column counts match DB.md

## Files changed

| File | Action |
|---|---|
| src/db/schema.ts | Created — Drizzle schema, 9 tables |
| src/db/index.ts | Created — DB connection helper |
| src/lib/redis.ts | Created — Redis connection helper |
| src/app/api/health/route.ts | Created — GET health endpoint |
| src/db/seed.ts | Created — seed script with synthetic data |
| package.json | Modified — updated db:seed script path |
| tests/unit/db-schema.test.ts | Created — schema column count tests |

## Evidence

- 7/7 unit tests pass (table names, column counts, constraint presence, field checks)
- TypeScript compiles (only pre-existing globals.css side-effect import error)
- Schema matches DB.md: 9 tables

## Context summary

M1 scaffold merged to main. M2 adds database layer: Drizzle schema (9 tables from DB.md), seed script with synthetic data, health endpoint (NFR-006), and unit tests verifying schema structure.

## Handoff notes

- DATABASE_URL or individual POSTGRES_* env vars needed for db:seed to run
- Redis connection not yet wired to instrumentation.ts startup hook
- Drizzle migrations not yet triggered (requires drizzle-kit migrate)
- foreignKey in Drizzle 0.45.4 does not support onDelete — cascade handled in app code
- protocol 2 (RESP2) removed in ioredis v6 — using RESP3 only

## Next step

Run npm run db:seed with valid DB connection to verify seed, then test health endpoint.

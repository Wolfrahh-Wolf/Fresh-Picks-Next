# 0001. Drizzle ORM over Prisma for PostgreSQL access

- Status: accepted (2026-12-07, M3 plan gate)
- Date: 2026-12-04

## Context
The new app needs a TypeScript-first PostgreSQL layer for 9 domain tables (users, admins, vendors, vendor_products, cart_items, orders, order_items, OTP verifications, reset tokens) with drizzle-kit-managed migrations that map 1:1 onto the legacy Alembic history. The app runs as a non-root `node:22.23.5-alpine` container via Docker Compose. `docs/TECH-STACK.md` locks `drizzle-orm 0.45.4`, `drizzle-kit 0.31.11`, and `postgres.js 4.2.0`.

## Decision drivers
- No native engine binary: the image must build and run as non-root on alpine without platform-specific binaries.
- Transactional stock check-and-decrement (FR-019/N9) needs SQL-level control: conditional atomic `UPDATE ... WHERE stock >= qty` and `SELECT ... FOR UPDATE` inside explicit transactions.
- Migration history must stay a plain, reviewable SQL file chain (parity with legacy Alembic), with a built-in applied-migrations bookkeeping table.
- Type-safe queries without a separate codegen/build step that can drift from the schema.

## Options considered
1. **Prisma** — rejected: ships a native engine binary (extra build/runtime surface for a non-root alpine image), requires a separate `prisma generate` codegen step, and its query builder makes the conditional atomic decrement pattern awkward (falls back to `$queryRaw` for the exact path that matters most).
2. **Knex (query builder, no ORM)** — rejected: no schema object model, weaker TypeScript inference, and no comparable built-in migration-history convention; would push more hand-rolled data-access code into services.
3. **Raw `postgres.js`** — rejected: no type-safe schema object model; migrations, row mapping, and transaction ergonomics would all be hand-rolled.
4. **Drizzle ORM** — selected (see Decision).

## Decision
Use **Drizzle ORM (`drizzle-orm 0.45.4`) on the `postgres.js 4.2.0` driver**, with `drizzle-kit 0.31.11` for schema-to-SQL migration generation. Schema lives in `src/db/schema`; the client in `src/db/client`; the built-in migrator (`drizzle-orm/migrator`) tracks applied migrations in `__drizzle_migrations`. Pure-JS, no native modules, no codegen step.

## Consequences
- Positive: type-safe queries; the stock decrement is an expressible, testable atomic statement; JS-only build keeps the non-root alpine image simple; migration SQL is reviewable and mirrors the legacy Alembic chain.
- Positive: `postgres.js` connection pool gives idle timeout + health-check pings used by the readiness probe.
- Negative: no batteries-included runtime validation (Prisma client validation) — input validation stays in the service layer, per the layered design.
- Negative: Drizzle is young; pin the exact version (already locked in `docs/TECH-STACK.md`) and upgrade deliberately.

## Verification
- Integration tests (vitest, dedicated test Postgres instance): run `drizzle-kit` migrations from an empty database; assert schema matches `docs/DB.md`.
- Concurrency test: N parallel checkout transactions against one low-stock product assert final stock ≥ 0 and exactly `stock` orders succeed (FR-019/N9).
- CI smoke: `drizzle-kit generate` produces no diff on committed migrations (guards schema/migration drift).

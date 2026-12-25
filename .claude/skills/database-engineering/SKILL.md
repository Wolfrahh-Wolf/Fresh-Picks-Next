---
name: database-engineering
description: "Use when designing, reviewing, or debugging data layers: PostgreSQL, MongoDB, schemas, constraints, expand/contract migrations, backfills, queries, indexes, EXPLAIN plans, or database performance."
---

# Database Engineering

Delivers correct, migration-safe, and index-backed data models and queries for PostgreSQL and MongoDB.

## When to use

- Designing or reviewing tables, collections, constraints, keys, or data models.
- Writing, reviewing, or rolling out schema migrations and backfills.
- Diagnosing slow queries, lock waits, missing indexes, N+1 access, or pool exhaustion at the database.
- Choosing between relational and document storage or between embed and reference.

## Do not use for

- Service-level caching, app connection-pool sizing, or retry/timeout policy: load `backend-engineering`.
- REST/GraphQL contracts, pagination parameters in the public API: load `api-engineering`.
- Injection, row-level-security audits, encryption, or credential handling: load `security-engineering`.
- Migration execution in pipelines, backups, or environment config: load `devops-deployment`.

## References

Open **1 `stack-*` reference** for the project's engine plus **1–3 core references** as needed (max 4 total). If the engine is missing below, flag it in `Docs impact`.

| Read | When |
|---|---|
| [references/stack-postgres.md](references/stack-postgres.md) | PostgreSQL types, lock-safe DDL, roles, RLS, JSONB, pooler traps, vacuum |
| [references/stack-mongodb.md](references/stack-mongodb.md) | MongoDB modeling, validation, ESR indexes, transactions, write/read concerns, sharding |
| [references/schema-and-migrations.md](references/schema-and-migrations.md) | Keys, constraints, tenancy, expand/contract rollouts, backfills, rollback notes |
| [references/queries-indexing-perf.md](references/queries-indexing-perf.md) | EXPLAIN reading, index design, pagination, N+1, transactions, isolation, pool limits |

## Standards

- Read locked engine and driver/ORM versions from `docs/TECH-STACK.md` or manifests; confirm syntax via `context7` (if available) or official docs before using version-gated features.
- Enforce invariants in the database (`NOT NULL`, `UNIQUE`, `CHECK`, foreign keys, validators), not only in application code.
- Every migration is versioned, committed, never edited after it has been applied, and ships with rollback or roll-forward notes in `docs/DB.md`.
- Ship breaking schema changes as expand → migrate → contract across separate releases; never rename or drop in the same release that stops using the old shape.
- Run large backfills in bounded batches outside the DDL transaction; never one unbounded `UPDATE`/`updateMany`.
- Every foreign-key, join, filter, and sort path used by a hot query has a supporting index; new indexes are justified by a query plan.
- Use parameterized queries or driver-typed filters only; never build SQL or Mongo filters by string concatenation or by passing request objects through.
- Set statement/operation timeouts and keep transactions short; no network calls inside an open transaction.
- Store money as exact types (`numeric` / `Decimal128` / integer minor units) and time as UTC (`timestamptz` / BSON `Date`).
- Use keyset (cursor) pagination for unbounded lists; reserve `OFFSET`/`skip` for small bounded sets.
- Seed and fixture data contains no real PII, secrets, or production dumps (`<DB_PASSWORD>` placeholders only).

## Verification

- [ ] Migrations apply cleanly on an empty database and on a copy of the previous release's schema; rollback or roll-forward path is documented.
- [ ] Lock-heavy DDL (index builds, constraint adds, type changes) uses the engine's non-blocking form and a `lock_timeout` or equivalent.
- [ ] New or changed hot queries have a plan checked with `EXPLAIN (ANALYZE, BUFFERS)` / `explain("executionStats")` showing index use and sane row counts.
- [ ] Constraints, unique keys, and indexes are covered by at least one test that violates them.
- [ ] `Docs impact` notes `docs/DB.md` schema/index drift or a missing `stack-*` ref.

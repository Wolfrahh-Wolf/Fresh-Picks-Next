# Queries, Indexing, and Performance

Engine-neutral query/index design, plan reading, pagination, transaction scope, and load behavior, with PostgreSQL and MongoDB equivalents (assumes PostgreSQL 15+ and MongoDB 7.0+).

## Rules & Decisions

### Diagnose first
| Symptom | Evidence to collect | Typical cause |
|---|---|---|
| One slow query | `EXPLAIN (ANALYZE, BUFFERS)` / `explain("executionStats")` | Missing or unusable index, stale stats, bad row estimate |
| Many fast queries, slow endpoint | Query count per request (log or APM) | N+1 loading, chatty ORM |
| Latency spikes under load | `pg_stat_activity` waits, `pg_locks`, `currentOp` | Lock queues, long transactions, pool saturation |
| Slow overall, no single culprit | `pg_stat_statements` top by total time; Atlas/profiler slow ops | One hot query pattern dominating, or write amplification from too many indexes |

- `EXPLAIN ANALYZE` **executes** the statement: wrap writes in `BEGIN; ... ROLLBACK;`, and run it against production-like data volume, not a 100-row dev table.
- Compare **estimated vs. actual rows**; a 10×+ gap means stale statistics (`ANALYZE`) or correlated predicates (extended statistics).
- Mongo: `totalDocsExamined / nReturned` near 1, `IXSCAN` (not `COLLSCAN`), no blocking `SORT` stage.

### Index design
| Rule | Detail |
|---|---|
| Column order | Equality columns first, then sort, then range (ESR); most selective is not the rule when sort/range exist |
| Leading column | Index is only usable by queries that constrain its leading column(s); `(a, b)` does not serve `WHERE b = ?` |
| Partial index | Index only the hot subset (`WHERE status = 'pending'`, `deleted_at IS NULL`); query predicate must imply the index predicate |
| Covering | PG `INCLUDE (col)` for index-only scans (needs fresh visibility map); Mongo projection covered by index |
| Functions/expressions | `WHERE lower(email) = ?` needs an expression index on `lower(email)`; applying a function to the column otherwise defeats the index |
| Type mismatch | Comparing `text` column to numeric/`uuid` param or implicit casts disables the index; match types |
| Low cardinality | Boolean/status alone rarely benefits; combine with a selective column or use a partial index |
| Redundancy | `(a)` is redundant when `(a, b)` exists; audit with `pg_stat_user_indexes` (`idx_scan = 0`) before dropping |

- Each extra index taxes every write and consumes cache; keep to the minimum set that serves measured queries.
- Text search: use full-text (`tsvector` + GIN, or Atlas Search) rather than `LIKE '%term%'`; trigram (`pg_trgm`) only for fuzzy/substring needs.

### Pagination
| Case | Use | Avoid |
|---|---|---|
| Infinite scroll / API feeds | Keyset: `WHERE (created_at, id) < (:c, :i) ORDER BY created_at DESC, id DESC LIMIT n` | `OFFSET n` (cost grows linearly, rows shift under writes) |
| Small admin table, jump-to-page | `OFFSET`/`skip` capped (e.g., ≤ 10k) | Unbounded page numbers |
| Total counts | Cached/approximate count or omit | `COUNT(*)` per request on large tables |

- Keyset pagination needs a **unique, deterministic** sort key: always add `id` as the tiebreaker, with a matching composite index. HTTP cursor contract (opaque cursor, page-size limits, `nextCursor`): `api-engineering` (`rest-and-contracts.md`).

### Transactions and isolation
- Keep transactions to the minimum statements; no HTTP calls, queues, or user waits inside; set `statement_timeout`/`maxTimeMS`.
- Default isolation (`READ COMMITTED` in PG, snapshot semantics in Mongo transactions) permits check-then-act races: enforce uniqueness with constraints/unique indexes, or lock the row (`SELECT ... FOR UPDATE`).
- `SERIALIZABLE` / transaction retries are required to handle serialization failures (`40001`) and Mongo `TransientTransactionError`; wrap in a bounded retry loop.
- Take locks in a consistent order (e.g., by ascending id) to avoid deadlocks.
- Bulk writes: batch inserts (`INSERT ... VALUES (...),(...)`, `COPY`, `insertMany`/`bulkWrite`) in chunks of 500–5,000; never one statement per row in a loop.

### Caching and read scaling (database side)
- Replicas serve **stale** reads: route read-after-write paths (post-signup, post-checkout) to the primary or a causally consistent session.
- Materialized views / precomputed collections for aggregates; refresh on a schedule (`REFRESH MATERIALIZED VIEW CONCURRENTLY` needs a unique index).
- Prefer `EXISTS` / `LIMIT 1` over `COUNT(*) > 0`; prefer set-based `UPDATE ... FROM` over row-by-row loops.
- Application-level cache TTLs and stampede control belong to `backend-engineering`.

## Patterns & Pitfalls

```ts
// Bad: N+1 (1 query for orders + N for users)
const orders = await db.order.findMany();
for (const o of orders) o.user = await db.user.findUnique({ where: { id: o.userId } });

// Good: one batched query (join/include, or IN with a Map)
const orders = await db.order.findMany({ include: { user: true }, take: 50 });
```

```sql
-- Bad: function on column, leading wildcard, OFFSET on a big table
SELECT * FROM users WHERE lower(email) LIKE '%@acme.com' ORDER BY id OFFSET 100000 LIMIT 20;
-- Good: index-friendly predicate + keyset
CREATE INDEX CONCURRENTLY ix_users_email_lower ON users (lower(email));
SELECT id, email FROM users WHERE lower(email) = lower($1) AND id > $2 ORDER BY id LIMIT 20;
```

| Pitfall | Effect | Fix |
|---|---|---|
| `SELECT *` on wide rows | Defeats index-only scans, bloats network and ORM memory | Select needed columns/projection |
| `IN (huge list)` of thousands of ids | Slow planning/parse | Join against a temp table / `= ANY($1::bigint[])`, or chunk |
| ORM lazy loading in serializers/loops | Hidden N+1 | Eager load explicitly; assert query count in tests |
| Pool size larger than DB capacity | Connection queueing at the DB, worse tail latency | Size pool to DB cores; cap instances × pool below `max_connections`/`maxIncomingConnections` |
| Long-running report on the primary | Lock waits, vacuum/cache pressure | Run on a replica/analytics store with timeouts |
| Retrying non-idempotent writes after timeout | Duplicate rows/charges | Idempotency key + unique constraint |

## Checks

- [ ] Plan evidence (not intuition) attached for every added or changed index; unused/redundant indexes reviewed.
- [ ] List endpoints use keyset pagination with a unique tiebreaker and a matching composite index.
- [ ] No N+1 on hot paths (query-count assertion or log review); batch operations are chunked.
- [ ] Transactions are short, ordered, retried on serialization/transient errors, and timeouts are set.

# Stack: PostgreSQL

PostgreSQL-specific types, lock-safe DDL, roles, RLS, JSONB, pooler, and vacuum rules (assumes PostgreSQL 15–17; the project's locked version wins, `(unverified)` marks version-gated claims to confirm via `context7`).

## Rules & Decisions

### Type defaults
| Need | Use | Avoid | Why |
|---|---|---|---|
| Timestamps | `timestamptz` | `timestamp` | Naive timestamps silently shift with session time zone |
| Strings | `text` (+ `CHECK (length(...))` if bounded) | `varchar(n)`, `char(n)` | No perf gain; `n` changes force review and `char` pads |
| Surrogate key | `bigint GENERATED ALWAYS AS IDENTITY` | `serial`, `int` | `serial` ownership/grant quirks; `int` overflows at ~2.1B |
| Distributed/opaque ID | UUIDv7 (native `uuidv7()` in 18, else app-generated) | UUIDv4 PK on big tables | Random v4 scatters B-tree inserts: bloat, cache misses |
| Money | `numeric(p,s)` or integer minor units | `float`, `money` | Float rounding; `money` depends on `lc_monetary` |
| Flexible attributes | `jsonb` for sparse/variable data only | `json`, JSONB for core columns | `json` is not indexable; JSONB hides constraints and stats |
| Enumerations | Lookup table or `text` + `CHECK` | Native `ENUM` for evolving sets | Enum values cannot be dropped; adding in a transaction has restrictions |

### Lock-safe DDL (production tables)
| Operation | Unsafe form | Safe form |
|---|---|---|
| Add index | `CREATE INDEX` (blocks writes) | `CREATE INDEX CONCURRENTLY` (outside a transaction block; check for `INVALID` leftovers, drop and retry) |
| Add FK / CHECK | `ADD CONSTRAINT ...` (full scan under lock) | `ADD CONSTRAINT ... NOT VALID`, then `VALIDATE CONSTRAINT` in a later statement |
| Set `NOT NULL` | `SET NOT NULL` alone (scans table) | Add validated `CHECK (col IS NOT NULL)` first; then `SET NOT NULL` skips the scan (PG12+) |
| Add column | `ADD COLUMN x ... DEFAULT random()` (rewrite) | Constant default is metadata-only (PG11+); volatile default: add nullable, backfill in batches |
| Change type | `ALTER COLUMN TYPE` (usually rewrites) | Add new column, dual-write, backfill, swap (see `schema-and-migrations.md`) |
| Drop index | `DROP INDEX` | `DROP INDEX CONCURRENTLY` |

- Always `SET lock_timeout = '3s'` (and retry) before DDL: a queued `ACCESS EXCLUSIVE` lock behind one long transaction blocks every later query on the table.
- `ALTER TABLE ... ADD FOREIGN KEY` takes `SHARE ROW EXCLUSIVE` on both tables; plan it like a lock event even with `NOT VALID`.
- Postgres does **not** auto-index foreign-key columns; add them yourself or `ON DELETE`/joins will seq-scan.

### Roles, schemas, and RLS
- App connects as a non-owner, non-superuser role with least privilege; migrations run under a separate owner role.
- PG15+ no longer grants `CREATE` on `public` to everyone; still create an app schema and revoke defaults rather than rely on `public`.
- RLS is bypassed by the table owner (unless `FORCE ROW LEVEL SECURITY`), superusers, and `BYPASSRLS` roles. Views bypass it unless `security_invoker = true` (PG15+).
- Carry tenant context with `SET LOCAL app.tenant_id = ...` inside a transaction; plain `SET` leaks across pooled sessions.

### Pooler traps (PgBouncer transaction mode)
- Session state does not survive between statements: `SET` (non-`LOCAL`), session advisory locks, `LISTEN/NOTIFY`, `WITH HOLD` cursors, temp tables.
- Server-side prepared statements need protocol-level support (PgBouncer 1.21+ `max_prepared_statements`) `(unverified)`; otherwise disable driver statement caching.
- Pool size ≈ `(core_count * 2) + effective_spindles` per database, not per app instance; many instances × large pools exhaust `max_connections`.

### Vacuum and bloat
- Defaults (`autovacuum_vacuum_scale_factor = 0.2`) are too lax for large hot tables; set per-table `scale_factor` (0.01–0.05) and `autovacuum_vacuum_cost_limit`.
- `idle in transaction` sessions and long snapshots pin dead tuples; set `idle_in_transaction_session_timeout` (e.g., 30–60s) and `statement_timeout`.
- Prefer `UPDATE`s that do not touch indexed columns (HOT updates) on write-heavy rows; lower `fillfactor` (80–90) when this matters.

### Operational defaults
- Set per-role `statement_timeout` (e.g., 5–30s for web roles; higher only for migration/report roles) and `lock_timeout`.
- Enable `pg_stat_statements`; review top queries by `total_exec_time` before adding indexes or hardware.
- Use `timestamptz DEFAULT now()` for `created_at`; maintain `updated_at` in application code or one shared trigger, not per-table ad-hoc triggers.
- Partition (declarative, by time/tenant) only past ~100M rows or when retention drops whole partitions; partition keys must be in every unique/PK constraint.
- Large `DELETE`/retention: drop or detach partitions instead of mass-deleting, which creates bloat and WAL.

## Patterns & Pitfalls

```sql
-- Bad: blocks writes, fails inside a migration transaction when CONCURRENTLY is added
CREATE INDEX idx_orders_user ON orders (user_id);
ALTER TABLE orders ADD CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users(id);

-- Good: non-blocking, bounded lock wait, validation split from lock
SET lock_timeout = '3s';
CREATE INDEX CONCURRENTLY idx_orders_user ON orders (user_id);
ALTER TABLE orders ADD CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users(id) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT fk_user;
```

```sql
-- Bad: NOT IN returns no rows if the subquery yields any NULL
SELECT * FROM users WHERE id NOT IN (SELECT user_id FROM bans);
-- Good
SELECT u.* FROM users u WHERE NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = u.id);
```

| Pitfall | Effect | Fix |
|---|---|---|
| Wrapping `CREATE INDEX CONCURRENTLY` in the migration tool's default transaction | Statement errors | Mark migration non-transactional (tool-specific flag) and keep it one statement per file |
| Interrupted `CONCURRENTLY` build | `INVALID` index still taxes writes | `SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;` then drop and rebuild |
| `ON CONFLICT DO UPDATE` on hot rows without a unique target | Errors or lost semantics | Name the exact unique index/columns; use `RETURNING` instead of re-select |
| Using `SELECT ... FOR UPDATE` queues without `SKIP LOCKED` | Workers serialize on one row | `FOR UPDATE SKIP LOCKED LIMIT n` for job queues |
| Sequences after bulk load or restore | Duplicate-key errors | `setval(pg_get_serial_sequence(...), max(id))` |
| JSONB `@>` filter with default GIN | Larger, slower index | `USING gin (col jsonb_path_ops)` when only containment is needed |
| Default `READ COMMITTED` for check-then-insert | Race creates duplicates | Unique constraint + `ON CONFLICT`, or `SERIALIZABLE` with retry on `40001` |

## Checks

- [ ] Confirm the exact major version and extensions (`SELECT version();`) before using `uuidv7()`, `MERGE` (15+), or `security_invoker`.
- [ ] DDL on non-empty tables uses `CONCURRENTLY` / `NOT VALID` forms with a `lock_timeout`.
- [ ] No `timestamp`, `serial`, `float` money, or unindexed foreign keys in new schema.
- [ ] App role is not owner/superuser; RLS policies have a test per tenant boundary.

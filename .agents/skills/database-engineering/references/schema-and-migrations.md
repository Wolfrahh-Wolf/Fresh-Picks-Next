# Schema Design and Migrations

Engine-neutral rules for modeling, constraints, tenancy, and zero-downtime migration process (SQL and document stores; engine-specific lock syntax lives in the `stack-*` refs).

## Rules & Decisions

### Modeling defaults
| Decision | Default | Switch when |
|---|---|---|
| Normalization | 3NF for transactional data; denormalize only a measured hot read | Read path proven slow by a plan, and write fan-out is acceptable |
| Primary key | Surrogate key + natural key as `UNIQUE` | Pure join/link tables: composite natural PK |
| Public identifier | Separate opaque id (UUID/slug) exposed in APIs | Never expose sequential ints for tenant-scoped or guessable resources |
| Deletion | Hard delete; `deleted_at` only when restore/audit is a stated requirement | Soft delete needs partial unique indexes (`WHERE deleted_at IS NULL`) and filtered default views |
| History/audit | Append-only event/audit table written in the same transaction | Large volume: partition by time and set retention |
| Multi-tenancy | Shared schema + `tenant_id` on every row, composite indexes lead with `tenant_id` | Regulatory isolation: schema-per-tenant or database-per-tenant |
| Enumerations | Lookup table or `CHECK` list | Values are code-owned and static: native enum acceptable |
| Arrays/JSON columns | Only for sparse, non-relational, rarely filtered attributes | Fields you filter, join, or constrain become real columns |

- Every table/collection has `created_at`; add `updated_at` only if something reads it. Store UTC.
- Constrain in the database: `NOT NULL` by default (nullable must be justified), `UNIQUE` for business keys, `CHECK` for ranges/states, foreign keys with an explicit `ON DELETE` (`RESTRICT` default; `CASCADE` only for true ownership).
- Model state machines as a constrained `status` column plus allowed-transition logic in one place; do not scatter booleans (`is_active`, `is_paid`, `is_cancelled`).
- Money, quantities, and currencies: store amount and currency code together; never a bare float or an implicit currency.
- Store timestamps as instants (UTC) and keep user time zones in a separate field; derive local dates at read time.
- Name constraints and indexes explicitly (`uq_users_email`, `fk_orders_user_id`, `ix_orders_user_id_created_at`) so migrations can reference them.

### Expand → migrate → contract
1. **Expand:** add the new column/table/index as nullable or optional; old code keeps working. Deploy.
2. **Dual-write / migrate:** application writes both shapes; backfill old rows in batches; verify counts and checksums.
3. **Switch reads** to the new shape behind a flag; keep old data for one release.
4. **Contract:** drop old column/index/constraint in a later release, after logs/metrics show no reads.

| Change | Safe sequence |
|---|---|
| Rename column/field | Add new → dual-write → backfill → switch reads → drop old (never `RENAME` while old code is live) |
| Add `NOT NULL` | Add nullable → backfill → enforce (validated constraint or validator) → deploy code that always sets it |
| Split/merge tables | New table → dual-write → backfill → read switch → retire old |
| Change type | New column of new type → dual-write → backfill → swap |
| Drop column | Stop reads and writes in release N; drop in release N+1 |
| Add unique constraint | Dedupe data first; build the unique index non-blocking; then attach |

### Migration process rules
- Migrations are **immutable once applied anywhere shared**: fix forward with a new migration; checksum mismatches indicate edits.
- One concern per migration; keep schema (DDL) and data (backfill) in separate steps so a failed backfill does not roll back or hold DDL locks.
- Run migrations as a single deploy job before rollout, not from every app instance at startup (races, long boot, lock storms).
- Backfills: batch by primary-key range (1k–10k rows), commit per batch, sleep/throttle on replica lag, be idempotent and resumable, log progress.
- Mixed-version compatibility: the schema after step N must work with the code from release N-1 **and** N (rolling deploys run both).
- Destructive operations (`DROP`, `TRUNCATE`, `deleteMany({})`) need a verified backup/restore point and an explicit entry in `docs/DB.md`.
- Seed data for reference tables (roles, countries) belongs in idempotent migrations (`ON CONFLICT DO NOTHING` / upserts); test data belongs in fixtures, never in migrations.

### Documentation contract
- `docs/DB.md` lists each entity, its keys, indexes, tenant column, retention policy, and the migration that introduced it.
- Record each irreversible migration with: what is lost, backup point, and who approves; reference the ADR when the model shifts.
- Name migrations by intent and order (`0042_add_orders_status`), never by date alone, so merges can be re-sequenced.

## Patterns & Pitfalls

```sql
-- Bad: one migration, one transaction, unbounded rewrite + immediate NOT NULL
ALTER TABLE users ADD COLUMN status text;
UPDATE users SET status = 'active';
ALTER TABLE users ALTER COLUMN status SET NOT NULL;

-- Good: expand now; batched backfill as a separate job; enforce in a later migration
ALTER TABLE users ADD COLUMN status text;                      -- migration 1
UPDATE users SET status = 'active'
 WHERE id BETWEEN :lo AND :hi AND status IS NULL;              -- job, looped by id range
-- migration 3 (after code always sets status): add validated CHECK / SET NOT NULL
```

| Pitfall | Effect | Fix |
|---|---|---|
| Auto-generated ORM migration applied unreviewed | Hidden drop/rename-as-drop+create, data loss | Read the generated SQL; rewrite renames as expand/contract |
| Editing an applied migration | Environments diverge, checksum failures | Add a new migration |
| Down-migration that drops data | "Rollback" destroys production rows | Prefer roll-forward; document why a down is safe or absent |
| `ON DELETE CASCADE` on shared reference data | One delete wipes unrelated rows | `RESTRICT` and delete explicitly |
| Soft delete with a plain `UNIQUE (email)` | Cannot re-register a deleted email | Partial unique index on active rows |
| Tenant id only on parent tables | Cross-tenant joins and leaks | Put `tenant_id` on every tenant-owned row and include it in composite FKs |
| Schema drift between ORM model and DB | Runtime errors, phantom diffs | CI step: generate a diff against a freshly migrated DB and fail on drift |

## Checks

- [ ] Migration tool and ORM versions confirmed via `context7`; generated SQL reviewed line by line.
- [ ] Each release is compatible with the previous release's schema and code (expand/contract respected).
- [ ] Backfill is batched, idempotent, resumable, and separate from DDL.
- [ ] `docs/DB.md` records new entities, indexes, and the rollback/roll-forward note for destructive steps.

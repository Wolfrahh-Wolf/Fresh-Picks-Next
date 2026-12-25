# Database

Owner: architect. Status: draft

Data model for the Fresh Picks Flask → Next.js migration. This document is the **asserted target**: ADR-0001's verification runs `drizzle-kit` migrations from an empty database and asserts the resulting schema matches this document. Any change here must be mirrored in the migration SQL before that test passes.

Conventions:

- **Money** → `numeric(12,2)`. Legacy used `Float`; binary float is wrong for currency and is a defect this migration removes.
- **Time** → `timestamptz` in UTC. Legacy mixed naive `DateTime` and `Float` epoch; the new schema uses one time type.
- **Prefixed string primary keys** (`U1001`, `V1001`, `ORD1001`, …) are preserved from legacy (seed, receipts and analytics already reference them). Pure line/audit rows use auto-increment `integer` PKs.
- **`item_id`** in `order_items` and `cart_items` is **polymorphic** (`products.veg_id` `V####` **or** `free_items.vf_id` `VF####`) and **intentionally has no foreign key** (legacy pattern, kept 1:1).
- **Soft delete** applies to `orders` only (OQ-4): the row is retained with `deleted_at` set, and every admin list, delivery stream and analytics view filters `deleted_at IS NULL`.

## Engine and version

- **Database:** PostgreSQL (legacy ran Supabase-managed Postgres; the new app uses a Postgres instance per `docs/DEPLOYMENT.md`).
- **ORM / migrator (new):** Drizzle ORM 0.45.4 + `drizzle-kit` 0.31.11 (ADR-0001); applied-migration bookkeeping in `drizzle.__drizzle_migrations` (dedicated `drizzle` schema — see Migration workflow).
- **ORM / migrator (legacy, replaced):** SQLAlchemy 2.x + Alembic (3 revisions). Not ported — re-expressed as a single fresh Drizzle baseline (see Migrations and rollback).
- **Connection:** pool managed by the runtime, created on demand — there is no `instrumentation.ts` startup hook (FU3 docs alignment); migrations are applied manually via `npm run db:migrate` (not at startup).
- **Driver types used:** `varchar(n)`, `integer`, `boolean`, `timestamptz`, `numeric(12,2)`, `serial` (auto-increment `integer` PKs).
- **Health probe note:** the `/api/health` 503 observed during the 2026-12 migration verification was an **app-side Redis bug** — ioredis `connect()` is not idempotent on the shared singleton; fixed with a status-aware `ensureConnected()` in `src/lib/redis.ts`. It was never a database or environment problem: no `.env` / `REDIS_URL` change was made or is needed.

## Entity model

Nine tables — the same table set as legacy, redesigned in place:

- `users` — customer accounts; sessions invalidated via `session_version` (ADR-0004).
- `admins` — admin accounts; also carry `session_version` (legacy code already reads `admin.session_version` — `main_routes.py:437` — though the column never existed).
- `products` — sellable produce; transactional stock decrement.
- `free_items` — freebie items; the trigger amount is the `FREEBIE_TRIGGER_AMOUNT` env var (PRD D2 amendment), not a column.
- `delivery_boys` — delivery staff; assignment state.
- `orders` — customer orders; soft-deletable (OQ-4); payment reference is unique.
- `order_items` — immutable line items; `qty_g` is the exact stock-restoration quantity (N25).
- `cart_items` — persisted per-user cart; one row per (user, item).
- `otp_verifications` — OTP flows; salted hash only, 10-minute TTL, per-flow attempt counter.

Not tables by design: the pending-checkout session (15-minute TTL) and all rate-limit counters are Redis TTL keys, not a tenth table (stateless app, ADR-0004) — see Transactions and consistency.

## Tables or collections

| Name | Purpose | Key fields | Constraints |
|---|---|---|---|
| `users` | Customer account | user_id, username, password, email, session_version | UNIQUE username; UNIQUE email (`uq_users_email`, FU3 D7) |
| `admins` | Admin account | admin_id, username, password, session_version | UNIQUE username |
| `products` | Sellable produce | veg_id, category, stock_g, price_per_1000g | CHECK stock_g >= 0 |
| `free_items` | Freebie item | vf_id, stock_g, free_qty_g | CHECK stock_g >= 0 |
| `delivery_boys` | Delivery staff | boy_id, name, is_active, last_assigned | — |
| `orders` | Customer order | order_id, user_id, total_amount, status, created_at, deleted_at | FK user / delivery boy; UNIQUE razorpay_payment_id |
| `order_items` | Order line item | order_id, item_id, qty_g, price_at_order | FK order NO ACTION; CHECK qty_g > 0 |
| `cart_items` | Cart line per user | user_id, item_id, qty_g, price_per_1000g | UNIQUE (user_id, item_id); CHECK qty_g > 0 |
| `otp_verifications` | OTP flow record | full_key, otp_hash, expires_at, attempts | UNIQUE full_key |

### users

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| user_id | varchar(20) | NO | — | PK; `U1001`+; allocated by max-scan (FR-036) |
| username | varchar(128) | NO | — | UNIQUE (unique index); login name |
| password | varchar(256) | NO | — | werkzeug pbkdf2 hash; never plaintext |
| full_name | varchar(128) | NO | — | |
| email | varchar(128) | NO | — | **UNIQUE** (`uq_users_email`, FU3 D7 2026-12-23 — supersedes legacy non-unique; app-level 409 remains the friendly path) |
| phone | varchar(128) | NO | — | |
| address | varchar(256) | NO | — | |
| reset_token_hash | varchar(128) | YES | NULL | SHA-256 hash of the password-reset token (carried from legacy revision `4691536daafa`) |
| reset_token_expires | timestamptz | YES | NULL | was legacy `DateTime`; UTC |
| session_version | integer | NO | 0 | ADR-0004: bumped on login, password change and OTP reset; invalidates the user's signed session cookies. Legacy ORM declared this column but **no Alembic revision ever created it** — the new schema makes it real. |

### admins

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| admin_id | varchar(20) | NO | — | PK; `A1001`+; allocated by max-scan |
| username | varchar(128) | NO | — | UNIQUE (unique index) |
| password | varchar(256) | NO | — | werkzeug pbkdf2 hash |
| admin_name | varchar(128) | NO | — | |
| email | varchar(128) | NO | — | NOT unique |
| session_version | integer | NO | 0 | **NEW.** ADR-0004 covers "users/admins". Legacy code reads `admin.session_version` (`main_routes.py:437`) but the legacy `Admin` model has no such column — a latent `AttributeError`. The new schema makes it real on both tables. |

### products

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| veg_id | varchar(20) | NO | — | PK; `V1001`–`V1048` |
| category | varchar(128) | NO | — | |
| name | varchar(128) | NO | — | |
| stock_g | integer | NO | 0 | `CHECK (stock_g >= 0)`; changed only via the transactional decrement (Transactions and consistency) |
| price_per_1000g | numeric(12,2) | NO | — | was legacy `Float` |
| tag | varchar(128) | YES | NULL | display tag |
| validity_days | integer | NO | 1 | |

### free_items

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| vf_id | varchar(20) | NO | — | PK; `VF1001`, `VF1002`. IDs are load-bearing: freebie image filenames `VF1001.jpeg` / `VF1002.jpeg` mirror them (N24) — seed must keep these IDs |
| name | varchar(128) | NO | — | |
| stock_g | integer | NO | 0 | `CHECK (stock_g >= 0)`; transactional decrement like `products` |
| free_qty_g | integer | NO | — | grams granted per qualifying order |

**Dropped column — `min_trigger_amt`:** the legacy `Float NOT NULL` column is **removed**. The new engine reads the freebie trigger from the `FREEBIE_TRIGGER_AMOUNT` env var (default **500**) per the PRD D2 amendment. Rationale: the legacy column was read-only (no admin write route — grep-verified), seeded uniformly 500.0, and the live check (`main_routes.py:1329`, `cart_total < fi.min_trigger_amt`) is behaviourally equivalent against the env var — no data lost.

### delivery_boys

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| boy_id | varchar(20) | NO | — | PK; `D1001`–`D1004` |
| name | varchar(128) | NO | — | |
| phone | varchar(128) | NO | — | |
| vehicle_no | varchar(128) | NO | — | |
| is_active | boolean | NO | true | |
| last_assigned | timestamptz | YES | NULL | NULL = never assigned; was legacy `DateTime` |

### orders

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| order_id | varchar(20) | NO | — | PK; `ORD1001`+; max-scan; **never reused after soft delete** (the row is retained, so max-scan skips it) |
| user_id | varchar(20) | NO | — | FK `users.user_id` (NO ACTION); makes receipt access verifiable against the owner (N1) |
| total_amount | numeric(12,2) | NO | — | was legacy `Float` |
| delivery_slot | varchar(128) | NO | — | `Morning` / `Afternoon` / `Evening` |
| delivery_boy_id | varchar(20) | YES | NULL | FK `delivery_boys.boy_id` (NO ACTION); NULL = unassigned |
| status | varchar(128) | NO | `'Order Placed'` | domain: `Order Placed` \| `Out for Delivery` \| `Delivered` \| `Cancelled` |
| created_at | timestamptz | NO | `now()` | was legacy `timestamp` (naive `DateTime`); renamed — `timestamp` is a Postgres type keyword |
| razorpay_payment_id | varchar(128) | YES | NULL | UNIQUE (`uq_orders_razorpay_payment_id`); payment-webhook idempotency |
| deleted_at | timestamptz | YES | NULL | **NEW — soft-delete marker (OQ-4).** NULL = live. The row is retained; every admin list, delivery stream and analytics view filters `deleted_at IS NULL`. The marker is the audit trail (when, and — via `deleted_by` — who). |
| deleted_by | varchar(20) | YES | NULL | **NEW.** FK `admins.admin_id` (NO ACTION); set together with `deleted_at`. A user's self-cancel is a `status = 'Cancelled'` transition (OTP-gated), not a soft delete. |

### order_items

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| id | integer (serial) | NO | auto | PK |
| order_id | varchar(20) | NO | — | FK `orders.order_id` **NO ACTION** — legacy ORM declared `cascade="all, delete-orphan"` but the Alembic FK had no `ondelete` (drift); no delivered migration ever declared `CASCADE` |
| item_id | varchar(20) | NO | — | polymorphic `V####` / `VF####`; **no FK by design** |
| name | varchar(128) | NO | — | snapshot of the item name |
| qty_g | integer | NO | — | `CHECK (qty_g > 0)`; per-line quantity is the exact stock-restoration quantity (N25) |
| price_at_order | numeric(12,2) | NO | — | snapshot price; was legacy `Float` |
| is_free | boolean | NO | false | true for lines sourced from `free_items` (price 0) |

### cart_items

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| id | integer (serial) | NO | auto | PK |
| user_id | varchar(20) | NO | — | FK `users.user_id` (NO ACTION) |
| item_id | varchar(20) | NO | — | polymorphic `V####` / `VF####`; no FK by design |
| name | varchar(128) | NO | — | |
| qty_g | integer | NO | — | `CHECK (qty_g > 0)` |
| price_per_1000g | numeric(12,2) | NO | — | snapshot at add time; was legacy `Float` |
| is_free | boolean | NO | false | |
| — | — | — | — | `UNIQUE (user_id, item_id)` (`uq_cart_user_item`) — one row per user/item; upsert on quantity change |

### otp_verifications

Redesigned: legacy stored the code in **plaintext** and a `payload` blob that could carry a password hash (N7).

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| id | integer (serial) | NO | auto | PK |
| client_token | varchar(48) | NO | — | per-client flow token (`secrets.token_urlsafe(16)`); in the new app it travels in the signed stateless cookie (ADR-0004), not a Flask `session` |
| flow_key | varchar(128) | NO | — | `register` \| `login:user:<user_id>` \| `login:admin:<admin_id>` \| `password_change:{role}:{user_id}` \| `cancel_order:{role}:{order_id}` |
| full_key | varchar(200) | NO | — | `{client_token}:{flow_key}`; **UNIQUE** — the verify / attempts / single-flow lookup key |
| otp_hash | varchar(128) | NO | — | **NEW.** salted hash of the 6+ digit code (replaces legacy plaintext `otp_code varchar(10)`) |
| otp_salt | varchar(32) | NO | — | **NEW.** random per-code salt |
| recipient | varchar(256) | NO | — | email the code was sent to |
| purpose | varchar(32) | NO | — | `register` / `login` / `password_change` / `cancel_order` |
| reference | varchar(128) | YES | NULL | e.g. order id for cancel flows |
| expires_at | timestamptz | NO | — | `created_at + 10 minutes` (TTL); was legacy `Float` epoch |
| created_at | timestamptz | NO | `now()` | was legacy `Float` epoch |
| attempts | integer | NO | 0 | **NEW.** per-flow verify attempts; the **5-attempts-per-flow** limit is enforced here, in the DB (authoritative across restarts) |

**Dropped column — `payload`:** legacy stored the new password hash in `payload` and rebuilt the user from it at verify time (`main_routes.py:791`, `:847`). The new flow never persists a password hash (N7): the client re-submits the form at verify.

## Relationships

Foreign keys (all NO ACTION unless stated):

| Child | Column | Parent | Null | On delete | Notes |
|---|---|---|---|---|---|
| orders | user_id | users.user_id | NO | NO ACTION | receipt-owner verifiability (N1) |
| orders | delivery_boy_id | delivery_boys.boy_id | YES | NO ACTION | NULL = unassigned |
| orders | deleted_by | admins.admin_id | YES | NO ACTION | NEW; set with `deleted_at` (OQ-4) |
| order_items | order_id | orders.order_id | NO | NO ACTION | legacy ORM said delete-orphan; delivered FK: `ON DELETE NO ACTION` |
| cart_items | user_id | users.user_id | NO | NO ACTION | legacy default |

Deliberately **not** foreign keys: `order_items.item_id`, `cart_items.item_id` (polymorphic `V####` / `VF####`).

Other constraints:

| Table | Constraint | Type |
|---|---|---|
| users | username | UNIQUE index |
| users | email | UNIQUE index (`uq_users_email`, FU3 D7) |
| admins | username | UNIQUE index |
| orders | razorpay_payment_id | UNIQUE (`uq_orders_razorpay_payment_id`) |
| cart_items | (user_id, item_id) | UNIQUE (`uq_cart_user_item`) |
| otp_verifications | full_key | UNIQUE |
| products | stock_g >= 0 | CHECK |
| free_items | stock_g >= 0 | CHECK |
| order_items | qty_g > 0 | CHECK |
| cart_items | qty_g > 0 | CHECK |

Legacy `ix_users_username` was a non-unique index sitting atop the `username` unique constraint — the new schema keeps only the unique index.

## Indexes and the queries they serve

| Table | Index | Serves |
|---|---|---|
| users | PK user_id | login lookup, receipt owner |
| users | uq username | login by username |
| users | uq_users_email (email) | email lookup + uniqueness enforcement (`uq_users_email` replaced `ix_users_email`, FU3 D7) |
| users | ix_users_reset_token (reset_token_hash) | reset-token verification |
| admins | PK admin_id | admin login |
| admins | uq username | admin login by username |
| products | PK veg_id | catalog detail, stock decrement |
| products | ix_products_category (category) | category filter in catalog listing |
| products | ix_products_stock (stock_g) | low-stock / out-of-stock admin views |
| free_items | PK vf_id | freebie lookup (2 rows; nothing else needed) |
| delivery_boys | PK boy_id | assignment |
| delivery_boys | ix_delivery_boys_phone (phone) | admin lookup / duplicate check |
| orders | PK order_id | receipt by order id |
| orders | ix_orders_user_id (user_id) | user's order history |
| orders | ix_orders_status (status) | admin delivery stream (status/slot queue) |
| orders | ix_orders_created_at (created_at) | time-ordered listing, analytics |
| orders | uq razorpay_payment_id | payment-webhook idempotency |
| order_items | PK id | line identity |
| order_items | ix_order_items_order_id (order_id) | receipt line items; FK scan on order delete |
| cart_items | PK id | row identity |
| cart_items | uq_cart_user_item (user_id, item_id) | upsert on add/update; leading column also serves the FK |
| otp_verifications | PK id | row identity |
| otp_verifications | uq full_key | verify, attempts increment, single-flow lookup |
| otp_verifications | ix_otp_expires (expires_at) | indexed purge of expired rows (legacy did a full-table DELETE on every OTP request — N3/N5/N19) |

Dropped from legacy: `ix_users_username` (redundant with the unique constraint); `ix_otp_client_token` and `ix_otp_flow_key` (`full_key` is `{client_token}:{flow_key}`, so the B-tree on the unique index already serves both lookups as a prefix).

## Transactions and consistency

- **Stock decrement (`products`, `free_items`):** `UPDATE <table> SET stock_g = stock_g - :qty WHERE <pk> = :id AND stock_g >= :qty` inside the order transaction; 0 rows affected → 409 stock conflict. `CHECK (stock_g >= 0)` is the backstop (N9).
- **Order creation (one transaction):** validate every line against stock → decrement each → insert the `orders` row plus `order_items` (with `qty_g` snapshots) → delete the user's `cart_items`. Any failure rolls the whole order back.
- **Cancel / soft delete (one transaction):** set `status = 'Cancelled'` (user self-cancel, OTP-gated) or `deleted_at` / `deleted_by` (admin soft delete, OQ-4); restore stock **exactly** from `order_items.qty_g` (N25). Soft-deleted rows stay in the table but out of every admin list, delivery stream and analytics view (`WHERE deleted_at IS NULL`); analytics additionally excludes `status = 'Cancelled'` (N20).
- **OTP verify (one transaction):** load by `full_key` → reject if `expires_at < now()` → reject if `attempts >= 5` → compare the submitted code's salted hash in constant time → on success complete the flow, on failure `attempts + 1`. The **5-attempts-per-flow** counter lives in the DB (`otp_verifications.attempts`).
- **Rate limits in Redis, not the DB:** OTP send **3/hr per email**; login **5/15-min** — user: username-only (`rl:login:user:<username>`, FU3 D4), admin: username + raw XFF hop (FU candidate); change password **1/hr per authenticated user id** (`rl:change-password:<user_id>`); password reset **3/hr per email** — all TTL keys. The **pending-checkout session** (15-min TTL: pending slot, Razorpay order id, time, amount — the legacy Flask `session` keys `pending_slot`, `pending_rzp_order`, `pending_rzp_time`, `pending_rzp_amount`) is one Redis key with a 15-min TTL; there is no tenth table (stateless app, ADR-0004).
- **ID allocation (FR-036):** max-scan — `SELECT max(...)` + 1 inside the transaction; PK uniqueness is the race guard (on conflict: retry once, else surface the error — never silently reuse). Because soft-deleted order rows are retained, `ORD####` is never reused.
- **OTP purge:** periodic (not per-request) `DELETE ... WHERE expires_at < now()` using `ix_otp_expires` — replaces the legacy full-table purge on every OTP request.

## Migrations and rollback

**Decision: one fresh Drizzle baseline migration, not a 1:1 replay of the legacy Alembic history.**
Rationale: (1) there is no live data to carry — seed data is synthetic only (C7/NFR-012); (2) the new schema is deliberately different (OTP redesign, soft delete, dropped/added columns, `Float`→`numeric`, `DateTime`→`timestamptz`); (3) replaying would create the plaintext-OTP table only to redesign it. The legacy revisions are recorded below as mapping provenance. ("Re-expressed 1:1" elsewhere in the docs means table-level re-expression of the final legacy schema, not revision replay.)

Legacy Alembic chain → new baseline:

| Legacy revision | Contents | New baseline treatment |
|---|---|---|
| `7d2cabba4728` (initial) | all 9 tables, FKs, `uq_cart_user_item` | re-expressed with the redesigns in the mapping below |
| `6242fe0cc8cd` | `orders.razorpay_payment_id` + unique | included as `varchar(128)` NULL UNIQUE |
| `4691536daafa` (HEAD) | `users.reset_token_hash`, `reset_token_expires`, `ix_users_reset_token` | included, as `timestamptz` |

Legacy → new column mapping (anything not listed is carried 1:1, name included):

| Table.column | Legacy | New | Why |
|---|---|---|---|
| users.session_version | `Integer`, ORM-declared only — in **no** Alembic revision | real column `integer NOT NULL DEFAULT 0` | ADR-0004; legacy code already reads it |
| admins.session_version | absent (`main_routes.py:437` reads it — latent `AttributeError`) | `integer NOT NULL DEFAULT 0` | ADR-0004 covers users **and** admins |
| free_items.min_trigger_amt | `Float NOT NULL` | **dropped** | `FREEBIE_TRIGGER_AMOUNT` env var (default 500), PRD D2 amendment; column was read-only, uniformly seeded 500.0 |
| orders.timestamp | `DateTime` | `created_at timestamptz` | rename (Postgres type keyword) + real UTC type |
| orders.deleted_at / deleted_by | absent | `timestamptz NULL` / `varchar(20) NULL` FK `admins` | OQ-4 soft delete; marker = audit trail |
| users.reset_token_expires, delivery_boys.last_assigned, otp_verifications.expires_at / created_at | `DateTime` / `Float` epoch | `timestamptz` | one time type |
| otp_verifications.otp_code | `varchar(10)` **plaintext** | `otp_hash varchar(128)` + `otp_salt varchar(32)` | never store the code |
| otp_verifications.payload | `Text NULL` (carried the new-password hash, `main_routes.py:791`) | **dropped** | N7; client re-submits the form at verify |
| otp_verifications.attempts | absent | `integer NOT NULL DEFAULT 0` | 5/flow limit in the DB |
| products.price_per_1000g, orders.total_amount, order_items.price_at_order, cart_items.price_per_1000g | `Float` | `numeric(12,2)` | money |
| products.stock_g, free_items.stock_g | no check | `CHECK (>= 0)` | backstop for the transactional decrement (N9) |
| order_items.qty_g, cart_items.qty_g | no check | `CHECK (> 0)` | |
| order_items.order_id FK | no `ondelete` (ORM said delete-orphan — drift) | `ON DELETE NO ACTION` | kept — no schema change (soft delete is M10) |

### Migration workflow (drizzle-kit generated migrations)

Tooling: **drizzle-kit 0.31.11** (stable line — the earlier `1.0.0-rc.6` pin could not run `db:generate` against drizzle-orm 0.45.4) + **drizzle-orm 0.45.4**. Config in `drizzle.config.ts`: schema `src/db/schema.ts`, output `src/db/migrations`, dialect `postgresql`. The connection URL is derived from the same `POSTGRES_*` environment variables the app reads (`DATABASE_URL` wins when set) via `process.loadEnvFile()` — one `.env` feeds app and migrator; no separate `DATABASE_URL` secret.

What lives in `src/db/migrations/`:

| File | Role |
|---|---|
| `0000_safe_midnight.sql` | **Generated baseline** — all nine tables, FKs, unique/CHECK constraints and indexes, including `session_version DEFAULT 0` on `users`/`admins`, `reset_token_hash`/`reset_token_expires` + `ix_users_reset_token`, and `is_free DEFAULT false` on `cart_items`/`order_items`. Verified on a throwaway database: 9 tables, defaults applied, idempotent re-run. |
| `meta/_journal.json` | Journal — the ordered list of migrations. `npm run db:migrate` applies **only journal entries**. |
| `meta/0000_snapshot.json` | Schema snapshot — the diff base for the next `db:generate`. |
| `0001_warm_xavin.sql` | **Generated migration (FU3 D7, 2026-12-23)** — `users.email` UNIQUE via `uq_users_email` (replacing `ix_users_email`); dedupe pre-step verified manually before `drizzle-kit generate`; applied cleanly to a dev-DB copy and the dev DB. |
| `meta/0001_snapshot.json` | Schema snapshot after D7 — the diff base for the next `db:generate`. |
| `0001_baseline.sql` | **Legacy hand-written baseline** — kept for history only. **Outside the journal**, so `db:migrate` never applies it; do not re-add or extend it. |

Schema-change workflow:

1. Edit `src/db/schema.ts`.
2. `npm run db:generate` — diffs the schema against the latest snapshot; writes `<idx>_<tag>.sql`, a journal entry, and a new snapshot.
3. `npm run db:migrate` — applies pending journal entries in order to the target database. Applied entries are recorded in the bookkeeping table **`drizzle.__drizzle_migrations`** (drizzle-kit 0.31 default: a dedicated `drizzle` schema, not `public`), so re-running `db:migrate` is idempotent.

Fresh-database steps: start from an empty database → `npm run db:migrate` (creates all nine tables) → `npm run db:seed` (synthetic seed data — Seed parity below). Every change after the baseline goes through `db:generate`; hand-written SQL never enters the journal.

Rollback: the baseline applies to a fresh database (no live data), so rollback = drop the tables in FK-dependency order — `order_items`, `orders`, `cart_items`, `otp_verifications`, `users`, `admins`, `products`, `free_items`, `delivery_boys` — and re-run the seed. There is no schema-rollback-for-data because there is no data migration.

**Seed parity** (synthetic only, C7/NFR-012 — no real PII): 2 admins (`A1001`/`A1002`), 5 users (`U1001`–`U1005`), 48 products (`V1001`–`V1048`), 2 free items (`VF1001` Curry Leaves, `VF1002` Coriander Leaves; `stock_g` 24250, `free_qty_g` 50 — legacy's `min_trigger_amt` 500.0 is now the `FREEBIE_TRIGGER_AMOUNT` env default), 4 delivery boys (`D1001`–`D1004`, `last_assigned` NULL), 25 orders (`ORD1001`–`ORD1025`, mixed statuses incl. 2 `Cancelled`) with `order_items` derived from the legacy `items_string`. The `VF1001`/`VF1002` IDs are load-bearing (image filenames, N24) and must be kept.

## Retention, backup and sensitive data

- **No secrets in the database:** passwords are werkzeug pbkdf2 hashes; reset tokens are stored only as SHA-256 hash + expiry; OTPs only as salted hash + salt. None of these are ever logged.
- **PII:** `users.email` / `phone` / `address` are PII — included in backups per `docs/DEPLOYMENT.md`, never logged.
- **otp_verifications:** rows live at most 10 minutes (TTL) plus until the next indexed purge; no business value past expiry.
- **orders (soft-deleted):** retained indefinitely as the audit trail (OQ-4); excluded from admin lists, delivery streams and analytics by `deleted_at IS NULL`.
- **order_items:** immutable snapshots, retained with their order.

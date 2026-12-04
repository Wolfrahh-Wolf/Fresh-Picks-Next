# Stack: MongoDB

MongoDB modeling, validation, indexing, concurrency, and cluster rules for drivers/Mongoose against replica sets and Atlas (assumes MongoDB 7.0+; locked version wins, `(unverified)` marks claims to confirm via `context7`).

## Rules & Decisions

### Embed vs. reference
| Signal | Choose | Why |
|---|---|---|
| Child read with parent, bounded (< ~100), owned by one parent | Embed | One read, single-document atomicity |
| Child grows unbounded (comments, events, logs) | Reference (child collection with parent id) or bucket pattern | Documents cap at **16 MB**; large arrays slow every update |
| Child shared across parents or updated independently | Reference | Avoids fan-out writes across copies |
| Read-heavy copy of a few stable fields from another entity | Embed a snapshot, accept staleness | Avoids `$lookup` cost |

- Design around **single-document atomicity**; reach for multi-document transactions only when invariants truly span documents.
- Arrays used in queries must be bounded and indexed; unbounded array growth is the top MongoDB schema anti-pattern.

### Schema validation
- Attach `$jsonSchema` validators with `validationLevel: "strict"`, `validationAction: "error"` to every core collection; Mongoose `strict` mode does not protect other writers.
- Enable validators on existing data with `moderate` first, fix offenders, then tighten.
- Use `Decimal128` for money, `Date` (UTC) for time, `ObjectId`/UUID for ids; never store numbers or dates as strings.

### Indexing (ESR rule)
- Compound index order: **Equality → Sort → Range**. A range field before the sort field forces an in-memory sort.
- A compound index cannot contain two array (multikey) fields.
- Unique index on an optional field: use `partialFilterExpression: { f: { $exists: true } }`; otherwise all missing values collide as `null`.
- Case-insensitive search requires the **same collation** on index and query; otherwise the index is ignored.
- Disable Mongoose `autoIndex` in production; create indexes in controlled migrations (index builds are cheap to start, costly on large collections).
- TTL indexes delete on a ~60s background cycle, not exactly at expiry; filter by expiry in queries when it matters.

### Concurrency and durability
| Concern | Default to | Notes |
|---|---|---|
| Write durability | `w: "majority"` (journaled) | `w: 1` can roll back after failover |
| Read consistency | `readConcern: "majority"`; `"snapshot"` inside transactions | `"local"` may return rolled-back data |
| Read-your-writes on secondaries | Causally consistent session | Otherwise read from primary |
| Transactions | Keep < 1s, few docs; add retry on `TransientTransactionError` | Default 60s lifetime limit; long ones pressure the WiredTiger cache |
| Counters / check-then-update | One atomic `findOneAndUpdate` with `$inc`/filter-in-predicate | Avoids read-modify-write races |

### Sharding and change streams
- Pick a shard key with high cardinality and even distribution that appears in most queries; monotonically increasing keys (`_id`, timestamps) hot-spot one shard unless hashed.
- Shard key can be changed with `reshardCollection` (5.0+), but it is costly: decide early.
- Change streams need a replica set; persist the **resume token** and keep the oplog window longer than your worst consumer outage.

### Operational defaults
- Run replica sets even in dev (transactions and change streams need them); never expose `mongod` without auth and TLS.
- Create the app user with least-privilege roles on one database; migrations use a separate, broader role.
- Avoid `$where`, `$function`, and server-side JS; they bypass indexes and widen the injection surface.
- Cap `limit` on every user-facing query and aggregation; set `allowDiskUse` consciously, not as a fix for a missing index.
- Use bucket/time-series collections for high-volume metrics and events instead of one document per reading.
- Remove unused indexes using `$indexStats`; each index costs RAM and write throughput.
- Backfill with `bulkWrite` (`ordered: false`) in batches of 500–1,000 and a resumable `_id` cursor.

## Patterns & Pitfalls

```js
// Bad: request body becomes the filter -> operator injection ({"email": {"$ne": null}})
const user = await users.findOne({ email: req.body.email, password: req.body.password });

// Good: coerce to string/primitive, then compare a hash app-side
const email = String(req.body.email);
const user = await users.findOne({ email }, { projection: { passwordHash: 1 } });
```

```js
// Bad: replaceOne/save of a stale copy overwrites concurrent field changes
await orders.replaceOne({ _id }, order);
// Good: targeted atomic update with version guard
await orders.updateOne({ _id, v: order.v }, { $set: { status: "paid" }, $inc: { v: 1 } });
```

| Pitfall | Effect | Fix |
|---|---|---|
| `skip(n)` pagination on big collections | Scans and discards n docs | Range query on indexed sort key + `_id` tiebreaker |
| `$lookup` against unindexed foreign field or in hot path | Per-document collection scans | Index the `foreignField`, or denormalize a snapshot |
| `$match`/`$sort` placed after `$group`/`$project` | No index use; memory spill | Put `$match` first; `$sort`+`$limit` early to use an index |
| New `MongoClient` per request (serverless/Express handler) | Connection storms | Module-level singleton; tune `maxPoolSize` |
| Queries without `maxTimeMS` | Runaway scans hold resources | Set `maxTimeMS` on user-facing queries |
| Mongoose `findOneAndUpdate` without `runValidators` | Bypasses schema validators | Pass `{ runValidators: true }`, plus server-side `$jsonSchema` |
| Mongoose `bufferCommands` hides connection failures | Silent 10s timeouts | Fail fast on connect; check `readyState` at startup |

## Checks

- [ ] Verify server version and driver/Mongoose version via `context7` before using `reshardCollection`, `$setWindowFields`, or queryable-encryption features.
- [ ] `explain("executionStats")` shows `IXSCAN` and `totalDocsExamined` close to `nReturned`; no in-memory `SORT` on hot paths.
- [ ] Filters are built from typed/coerced inputs; no request object is passed as a query.
- [ ] Write and read concerns are explicit; arrays are bounded; validators are active.

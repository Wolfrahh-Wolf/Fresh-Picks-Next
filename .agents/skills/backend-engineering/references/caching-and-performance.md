# Caching & Performance

Language-agnostic rules for cache layers, keys, TTL, stampede control, connection pooling, N+1, backpressure, and profiling in backend services (assumes Redis/Valkey-style shared cache; query and index design: `database-engineering`; rate-limit contract + Redis atomic counters: `api-engineering` + `database-engineering`).

## Rules & Decisions

### Layer choice
| Layer | Use for | Do not use for |
|---|---|---|
| In-process (LRU/Caffeine/`lru-cache`) | Small, hot, tolerant-of-staleness data (config, feature flags, JWKS) | Anything that must be consistent across instances; unbounded maps |
| Shared (Redis/Valkey/Memcached) | Computed results, sessions, idempotency records, locks, counters | Primary storage; secrets/credentials; large blobs (>~100 KB) |
| HTTP/CDN (`Cache-Control`, `ETag`) | Public or per-user GET responses with clear validators | Responses that vary by cookie/auth without `private`/`Vary` |

- Default pattern: **cache-aside** with TTL. Write-through only if reads dominate and a cold miss is unacceptable. Write-behind only when data loss on cache crash is acceptable. A cache is an optimisation: on cache error, fall back to the source of truth, log, and alert on error rate (fail open).
- Fix the slow query/N+1 first; cache only what profiling shows is still hot. Never cache a result you cannot invalidate or tolerate stale.

### Keys, TTL, invalidation
- Key format `{service}:{schemaVersion}:{tenantId}:{entity}:{id}[:{variant}]`. Include every input that changes the result (tenant, user, locale, query params, auth scope). Hash long/variable parts. No PII or secrets in keys.
- Bump `schemaVersion` when the cached shape changes (old keys age out by TTL); this also invalidates without `SCAN`/`KEYS`, which block Redis.
- Every key has a TTL (±10–20% jitter, `ttl = base * (1 + rand(-j, j))`). Starting points: flags/config 5–30 min, profiles 5–15 min, aggregates 1–5 min, near-real-time 5–30 s. Cache negative results (404/empty) for a short TTL (≤60 s) to stop penetration.
- Prefer TTL expiry. For freshness-critical data, delete the specific key **after** the DB commit (not before; a concurrent reader would re-cache the old value). For read-modify-write races, include a version/`updatedAt` in the value and reject older writes.
- Never cache: credentials, session secrets, one-time tokens, or instantly-revocable authorization decisions (if unavoidable, TTL <60 s and miss path authoritative). Per-user data in shared keys without `tenantId`/`userId` is a data leak.
- Redis: separate instances for cache (`allkeys-lru`/`allkeys-lfu`) vs. queues/sessions (`noeviction`); avoid big keys and `KEYS`/`HGETALL` on large hashes; cluster multi-key ops need hash tags. Serialize with a stable schema (JSON/MessagePack), never language-native pickling.

### Stampede control
| Technique | When | Note |
|---|---|---|
| Single-flight (in-process promise/`singleflight`) | One instance, hot key | Collapses concurrent misses per process; always combine with the others |
| Lock (`SET lock token NX PX`) | Expensive recompute across instances | Release with compare-and-delete (Lua), never `GET` then `DEL`; lock TTL > compute time; waiters poll briefly then serve stale or compute |
| Stale-while-revalidate / soft TTL | Tolerates brief staleness | Store `{value, softExpiry}` under a longer hard TTL; refresh in background |
| Probabilistic early refresh (XFetch) | Very hot keys | Refresh when `now - delta*beta*ln(rand) >= expiry` |

### Connection pooling & concurrency
- Pool every DB, Redis, and HTTP client; create **once per process**, close on shutdown. Start with Little's Law: `pool ≈ target_RPS_per_instance × avg_hold_time_s × 1.2–1.5`, then load-test.
- Total connections = `instances × pool_size` must stay below DB `max_connections` minus admin/migration slots (≈80% rule). More connections rarely means more throughput; a small pool plus a queue beats saturating the DB. PgBouncer traps (session state, advisory locks, prepared statements): `database-engineering`.
- Set acquire timeout (fail in ≤2 s, below the request deadline), idle timeout below LB/DB idle limits, and max lifetime/recycle. Pool-wait metrics are the first signal of saturation.
- Hold a connection only for the query/transaction, never across outbound HTTP calls.
- Event-loop runtimes: no CPU or blocking work on the loop (details: `stack-node-express.md`, `stack-python-backend.md`). Thread-per-request runtimes: bound worker pools and cap queue length.

### N+1 and fan-out
- N+1 detection and SQL remediation (eager loading, batched `WHERE id IN (...)`, DataLoader): `database-engineering` (`queries-indexing-perf.md`). Detect with query-count assertions and ORM query logging.
- Bound parallel fan-out with a semaphore (e.g., 10–20 concurrent calls); `Promise.all` over unbounded arrays is a self-inflicted DoS.

### Backpressure & load shedding
- Every queue and buffer has a maximum size and a full-policy (reject, block with timeout, or drop oldest). Unbounded queues hide overload until OOM.
- Cap request body size, concurrent in-flight requests per instance, and concurrent calls per dependency. When over capacity, reject early with `503`/`429` + `Retry-After` rather than queue work that will miss its deadline.
- Stream large responses/uploads with flow control; paginate lists (`database-engineering`). Compress at the proxy/CDN, not in the app thread.

### Profile before changing
1. Pin the symptom to a metric (p95/p99 latency, error rate, CPU, RSS/heap, pool wait, event-loop lag, DB time).
2. Reproduce on staging with production-shaped (anonymised) data; never profile or load-test against production traffic.
3. Profile with the runtime's tool (Node `--cpu-prof`/clinic, Python `py-spy`/`pyinstrument`, JVM JFR/async-profiler, C++ `perf`/flamegraphs); fix the dominant cost; change one variable; re-measure.
4. Load test (k6, Gatling, Locust, `wrk2`) with criteria set beforehand (e.g., p99 ≤300 ms, errors ≤0.1% at target RPS for 10–30 min), plus a spike to 2× and a soak run.

## Patterns & Pitfalls

```ts
// Bad: no TTL, no tenant in key, no miss-storm control, cache failure becomes request failure
const hit = await redis.get(`user:${id}`);
if (hit) return JSON.parse(hit);
const u = await db.user.find(id);
await redis.set(`user:${id}`, JSON.stringify(u));
return u;

// Good: namespaced+tenant key, jittered TTL, negative caching, fail-open, single-flight
const key = `api:v2:${tenantId}:user:${id}`;
return flight.do(key, async () => {                       // collapse concurrent misses in-process
  try { const hit = await redis.get(key); if (hit) return decode(hit); } catch (e) { metrics.cacheErr.inc(); }
  const u = await db.user.findScoped(tenantId, id);       // tenant scoping: auth-and-authorization.md
  const ttl = u ? jitter(300) : 30;                       // short negative TTL
  redis.set(key, encode(u ?? NEGATIVE), { EX: ttl }).catch(() => metrics.cacheErr.inc());
  return u;
});
```

```lua
-- Safe lock release: delete only if we still own it
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end
```

| Pitfall | Effect | Fix |
|---|---|---|
| Same TTL on bulk-warmed keys | Synchronized expiry → DB spike | Jitter every TTL |
| `Cache-Control: public` on authenticated responses | Shared cache serves one user's data to another | `private` or `no-store`; `Vary: Authorization/Cookie` |
| Pool size = "as large as possible" | DB connection exhaustion, cascading failure | Size by Little's Law and DB limits |
| Fixing N+1 by caching each row | Hides query bug; slow on every miss | Eager load/batch first |
| Cache-then-invalidate before commit | Stale value re-cached by a racing reader | Invalidate after commit (or use versioned keys) |

## Checks

- [ ] Every cache key has tenant/user scope where relevant, a schema version, and a jittered TTL; no secrets or PII in keys or values.
- [ ] Cache outage test: with Redis down, endpoints still return correct data from the source of truth within the deadline.
- [ ] Query-count or slow-query evidence shows no N+1 on changed endpoints; pool sizes × instances stay under DB limits.
- [ ] Load-test results (before/after) against pre-set latency/error thresholds are recorded for performance-sensitive changes.

## See also

- Rate-limit contract, algorithms, partition keys, headers: `api-engineering` (`rate-limiting.md`)

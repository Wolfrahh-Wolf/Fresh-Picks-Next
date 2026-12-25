# Caching & Performance

Delta rules for cache layers, keys, TTL, stampedes, pooling, backpressure, and profiling (Redis/Valkey-style shared cache; SQL/indexes: `database-engineering`; rate limits: `api-engineering` + `database-engineering`).

## Rules & Defaults

### Layers
| Layer | Use for | Avoid for |
|---|---|---|
| In-process LRU | Hot, staleness-tolerant data (config, flags, JWKS) | Cross-instance consistency; unbounded maps |
| Shared (Redis/Valkey) | Computed results, sessions, idempotency, locks, counters | Primary storage, secrets, blobs >~100 KB |
| HTTP/CDN (`Cache-Control`, `ETag`) | Public or per-user GETs with validators | Auth-varying responses without `private`/`Vary` |

- Default: **cache-aside** with TTL. On cache error, fail open (fall back to source of truth, log, alert). Fix slow query/N+1 **before** caching.

### Keys, TTL, invalidation
- Key format: `{service}:{schemaVersion}:{tenantId}:{entity}:{id}[:{variant}]` — include every input affecting output; hash long/variable parts; no PII/secrets.
- Bump `schemaVersion` on shape change to age out old keys without blocking `SCAN`/`KEYS`.
- TTL required on every key with **±10–20% jitter** (`ttl = base * (1 + rand(-j, j))`). Defaults: config/flags 5–30 min, profiles 5–15 min, aggregates 1–5 min, near-real-time 5–30 s, negative (404/empty) ≤60 s.
- Invalidate **after** DB commit (never before — racing readers re-cache stale data). Include version/`updatedAt` for RMW protection.
- Never cache credentials, session secrets, one-time tokens, or instantly revocable authz (if unavoidable: TTL <60 s, authoritative miss).
- Separate Redis instances: cache (`allkeys-lru`/`allkeys-lfu`) vs queues/sessions (`noeviction`). Avoid big keys, `KEYS`, large `HGETALL`; use hash tags in cluster multi-key ops; serialize JSON/MessagePack (never native pickle).

### Stampede, pooling & backpressure
- **Single-flight** per process for hot keys; **distributed lock** (`SET lock token NX PX`) with TTL > compute time and Lua compare-and-delete release (never `GET` then `DEL`); **SWR** (`{value, softExpiry}` under hard TTL) or **XFetch** (`now - delta*beta*ln(rand) >= expiry`).
- **Pooling:** one pool per client per process, closed on shutdown. Size: `target_RPS_per_instance × avg_hold_time_s × 1.2–1.5`. Keep `instances × pool_size < 0.8 × max_connections`. Acquire timeout ≤2 s; idle timeout < LB/DB idle limit; never hold connections across outbound HTTP calls.
- **Fan-out & queues:** bound parallel calls with a semaphore (10–20) — never unbounded `Promise.all`. Bound every queue/buffer with explicit full-policy; reject overload early with `503`/`429` + `Retry-After`; stream large payloads; compress at proxy/CDN.
- **Profile before changing:** pin p95/p99/error/CPU/RSS/pool-wait/event-loop lag on staging with anonymised data (`--cpu-prof`, `py-spy`, JFR, `perf`); fix dominant cost; change one variable; re-measure with k6/Gatling/Locust/`wrk2` (plus 2× spike & soak).

## Patterns & Pitfalls

```ts
// Namespaced + tenant-scoped key, jittered TTL, negative cache, fail-open, single-flight
const key = `api:v2:${tenantId}:user:${id}`;
return flight.do(key, async () => {
  try { const hit = await redis.get(key); if (hit) return decode(hit); } catch { metrics.cacheErr.inc(); }
  const u = await db.user.findScoped(tenantId, id);
  const ttl = u ? jitter(300) : 30;
  redis.set(key, encode(u ?? NEGATIVE), { EX: ttl }).catch(() => metrics.cacheErr.inc());
  return u;
});
```

```lua
-- Safe lock release (compare-and-delete)
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end
```

| Pitfall | Fix |
|---|---|
| Uniform TTL on bulk-warmed keys | Jitter every TTL |
| `Cache-Control: public` on auth responses | `private` or `no-store`; `Vary: Authorization, Cookie` |
| Oversized DB pool | Size by Little's Law within DB `max_connections` |
| Caching each row to hide N+1 | Eager load/batch (`database-engineering/queries-indexing-perf.md`) |
| Invalidate before DB commit | Invalidate after commit (or version keys) |

## Checks

- [ ] Every key includes tenant/user scope (where relevant), `schemaVersion`, and jittered TTL; no secrets/PII.
- [ ] Cache outage test returns correct data from source of truth within deadline.
- [ ] No N+1 on changed endpoints; `instances × pool_size` fits under DB limits.
- [ ] Before/after load-test metrics recorded against pre-set latency/error targets.

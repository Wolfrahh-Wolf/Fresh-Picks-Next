# Error Handling & Resilience

Language-agnostic rules for error taxonomy, safe error mapping, timeouts, retries, circuit breakers, degradation, and graceful shutdown in backend services (runtime-specific handlers live in the `stack-*` references; response contract + rate-limit headers + client backoff: `api-engineering` + `backend-engineering`).

## Rules & Decisions

### Taxonomy → response → handling
| Class | Status | Caller sees | Server does |
|---|---|---|---|
| Validation | 400 / 422 | Field-level, safe detail | Log `warn` (no payload) |
| Unauthenticated | 401 | Generic | Log `info`; no user-existence hints |
| Forbidden | 403 (or 404 to hide existence) | Generic | Log `warn` with actor + resource ID |
| Not found | 404 | Generic | None |
| Conflict / precondition | 409 / 412 | Safe description | None |
| Overload / quota | 429 / 503 + `Retry-After` | Retry hint | Metric; shed load |
| Dependency failure | 502 / 503 / 504 | Generic | Log `error` + dependency name, classify retryable |
| Programmer bug / invariant | 500 | Generic + request ID | Log `fatal` with stack; shut down if state is unknown |

- Use `application/problem+json` error responses per `api-engineering` contract (`rest-and-contracts.md`). Never return `200` with an error body.
- Throw **typed** application errors from services (`NotFound`, `Conflict`, `DependencyUnavailable`, ...) carrying a safe message and a retryable flag; **one** outermost handler maps them to HTTP and logs once. Handlers never build error responses ad hoc.
- Never expose stack traces, SQL/driver text, file paths, hostnames, dependency names, or echoed secrets. Translate driver errors (unique violation → `Conflict`, serialization failure → retryable) at the repository boundary and preserve the cause for logs.
- Log once, at the boundary that handles the error (not at every rethrow). Required fields: level, `requestId`, route, status, duration, error class + message + stack. Redact bodies, tokens, and PII before logging.
- Fail **closed** for authn/authz, validation, and payments; fail **open** (fall back to source of truth, serve degraded) for caches, recommendations, and analytics. Decide per dependency and write it down.

### Deadlines & timeouts
- Every outbound call (HTTP, DB, cache, queue, lock) has an explicit connect timeout **and** a total deadline. Library defaults are often infinite or minutes.
- Propagate a deadline budget: a child call's timeout must be less than the parent's remaining time (`min(childTimeout, remaining - margin)`), and server timeout < LB timeout < client timeout. Otherwise work continues after the caller has gone (wasted capacity, duplicate retries).
- Cancel downstream work when the client disconnects or the deadline passes (`AbortSignal`, `context.Context`, `asyncio.timeout`, `Future.cancel` + interrupt).

### Retries
| Condition | Retry? |
|---|---|
| Connect failure, reset, timeout, 502/503/504, 429 with `Retry-After` | Yes, if idempotent; honor `Retry-After` |
| 400/401/403/404/409/422 | No |
| Non-idempotent write (POST, charge, email) | Only with an idempotency key stored server-side, or not at all |
| Retry already happening in a lower layer (SDK, mesh, gateway) | No: retry at **one** layer only |

- Backoff = exponential with **full jitter** (`sleep = rand(0, min(cap, base * 2^n))`), max 3 attempts, total time under the deadline. Retries multiply across layers (3 × 3 × 3 = 27 calls): enforce a retry budget (e.g., retries ≤10% of requests) on high-traffic paths.
- Circuit breaker for chronically failing dependencies: open on error rate (e.g., >50% over ≥20 calls in 10 s) or slow-call rate, half-open with a few probes, fail fast with a typed `DependencyUnavailable`. Pair with a bulkhead (separate pool/semaphore per dependency) so one slow service cannot consume all workers.
- Idempotency keys: `Idempotency-Key` header — server stores key + request fingerprint + response (TTL 24 h) in the same transaction; replay returns stored response, mismatch returns 422. Contract details: `api-engineering` (`rest-and-contracts.md`).
- Do not write to the DB and publish to a broker in two separate steps (dual write). Use a transactional outbox or publish from committed state. Consumers ack after success, retry with backoff, then dead-letter with the original payload and error class.

### Graceful shutdown (all runtimes)
1. On `SIGTERM`/`SIGINT`: mark **readiness** failing (liveness stays healthy) so the load balancer stops routing.
2. Wait a short propagation delay (≈ LB deregistration delay, typically 5–15 s), then stop accepting connections.
3. Drain in-flight requests and jobs up to a bounded timeout; stop pulling new queue messages; finish or nack in-flight ones.
4. Close pools and clients (DB, cache, broker), flush logs/metrics, exit 0; force-exit non-zero after the deadline.
- Orchestrator grace period (`terminationGracePeriodSeconds`) must exceed propagation delay + drain timeout. Health endpoints must not hit dependencies unbounded: readiness may check them with a short timeout; liveness must not (a DB blip would restart every pod).

## Patterns & Pitfalls

```ts
// Bad: no deadline, retries everything (incl. POST), fixed delay, leaks upstream error, double-logs
async function charge(order) {
  for (let i = 0; i < 5; i++) {
    try { return await http.post(PAYMENTS_URL, order); }
    catch (e) { log.error(e); await sleep(1000); if (i === 4) throw e; }
  }
}

// Good: deadline, idempotency key, full jitter, retry only classified-retryable, typed error out
async function charge(order: Order, deadline: Deadline) {
  const key = order.idempotencyKey; // generated once per logical charge, persisted
  for (let attempt = 0; ; attempt++) {
    try {
      return await http.post(PAYMENTS_URL, order, {
        headers: { 'Idempotency-Key': key },
        signal: AbortSignal.timeout(Math.min(2000, deadline.remainingMs())),
      });
    } catch (err) {
      const retryable = isNetworkError(err) || [429, 502, 503, 504].includes(statusOf(err));
      const wait = Math.random() * Math.min(2000, 200 * 2 ** attempt);
      if (!retryable || attempt >= 2 || deadline.remainingMs() < wait + 500) {
        throw new DependencyUnavailable('payments', { cause: err }); // logged once by the boundary
      }
      await sleep(wait);
    }
  }
}
```

| Pitfall | Effect | Fix |
|---|---|---|
| Catch-log-rethrow at every layer | Duplicate noisy logs, lost signal | Wrap with cause, log at the boundary only |
| Catching broad exceptions and returning `null`/default | Hidden failures far from source | Catch specific errors; propagate typed ones |
| Health check hitting the DB on every liveness probe | Cascading restarts during DB blips | Liveness = process only; readiness = bounded dependency check |
| Retrying on timeout without idempotency | Duplicate charges/emails | Idempotency key or no retry |
| Unbounded in-memory queue "for resilience" | OOM under sustained overload | Bounded queue + shed load (`caching-and-performance.md`) |
| Mapping all DB errors to 500 | Constraint conflicts look like outages | Translate unique/FK/serialization errors to 409/422/retry |

## Checks

- [ ] Fault-injection test per critical dependency: timeout, 503, connection reset, and slow response each yield a typed, safe response within the deadline.
- [ ] No response body contains stack traces, SQL, paths, or dependency hostnames; each error response carries `requestId`.
- [ ] Retries exist at one layer only, are bounded, jittered, and limited to idempotent or key-protected operations.
- [ ] A shutdown test confirms readiness flips first, in-flight work finishes, pools close, and exit occurs before the orchestrator's kill deadline.

## See also

- Error response contract (RFC 9457 `problem+json`), `Idempotency-Key` HTTP semantics: `api-engineering` (`rest-and-contracts.md`)
- Rate-limit contract + client backoff: `api-engineering` (`rate-limiting.md`)

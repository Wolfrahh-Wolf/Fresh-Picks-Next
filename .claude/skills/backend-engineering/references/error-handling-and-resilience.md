# Error Handling & Resilience

Non-obvious defaults for error boundaries, deadlines, retries, idempotency, and graceful shutdown (`api-engineering/rest-and-contracts.md` owns RFC 9457 `problem+json` and `Idempotency-Key` HTTP semantics).

## Rules & Defaults

- **Boundary error mapping:** throw typed errors from services (`NotFound`, `Conflict`, `DependencyUnavailable`) carrying a safe message + retryable flag; **one** outermost handler maps to `application/problem+json` and logs **once** (`requestId`, route, status, duration, error class). Never return `200` with an error body.
- **Repository translation:** map DB/driver errors (unique violation → `409`, serialization failure → retryable) at the repository boundary while preserving `cause` for logs. Never leak stack traces, SQL, paths, hostnames, or secrets.
- **Fail policy (record per dependency):** fail **closed** for authn/authz, validation, and payments; fail **open** (fallback + metric) for caches, recommendations, and analytics.
- **Deadline ordering:** every outbound call needs explicit connect + total timeout (`min(childTimeout, remaining - margin)`). Enforce `server timeout < LB timeout < client timeout` so work does not continue after callers disconnect.
- **Retries (one layer only):** exponential backoff with **full jitter** (`rand(0, min(cap, base * 2^n))`), max 3 attempts, total < deadline, retry budget ≤10% on hot paths. Never retry `400/401/403/404/409/422` or non-idempotent writes without a stored `Idempotency-Key`.
- **Idempotency keys:** store key + request fingerprint + response (TTL 24 h) in the same DB transaction; replay returns stored response, fingerprint mismatch returns `422`.
- **Dual writes:** avoid separate DB write + broker publish; use a transactional outbox. Consumers ack after success and dead-letter after bounded retries.
- **Graceful shutdown (`SIGTERM`/`SIGINT`):**
  1. Flip **readiness** to failing (keep **liveness** healthy — liveness must never hit external dependencies).
  2. Wait LB propagation delay (5–15 s), stop accepting connections.
  3. Drain in-flight work up to a bounded timeout; close DB/cache/broker pools; flush telemetry; exit 0.
  4. Ensure `terminationGracePeriodSeconds` > propagation delay + drain timeout.

## Checks

- [ ] Fault-injection tests cover timeout, 503, and connection reset within deadline.
- [ ] Retries exist at **one** layer only, are jittered, and respect idempotency.
- [ ] Shutdown test confirms readiness flips first, in-flight work drains, and pools close before kill deadline.
- [ ] Error bodies carry `requestId` and zero stack traces, SQL, paths, or hostnames.

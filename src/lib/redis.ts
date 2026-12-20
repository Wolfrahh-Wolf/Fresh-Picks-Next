import Redis from "ioredis";

const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

// Upper bound for waiting on ioredis' internal auto-reconnect ("reconnecting"
// status) before giving up. ioredis' default retryStrategy uses exponential
// backoff capped at 5000ms and retries indefinitely, so a hard cap prevents
// callers from hanging forever when Redis is genuinely down.
const READY_WAIT_TIMEOUT_MS = 5000;

// In-flight connect promise, shared by all concurrent callers so that
// redis.connect() is invoked at most once per connection attempt. Cleared
// when the attempt settles so genuine failures can be retried.
let connecting: Promise<void> | null = null;

/**
 * Ensure the shared lazyConnect singleton has an established (ready)
 * connection. Safe to call from anywhere, any number of times, concurrently.
 *
 * Why this exists: ioredis `connect()` is NOT idempotent — it rejects with
 * "Redis is already connecting/connected" whenever the status is
 * `connecting` / `connect` / `ready` (safe only from `wait` / `end`).
 * Bare `await redis.connect()` on the shared singleton therefore rejected
 * for every caller after the first one connected, which made /api/health
 * report redis:"error" (503), silently killed the cache, and made the
 * fail-closed rate limiter block logins whenever Redis was actually healthy.
 *
 * Status handling:
 *  - `ready`                    → resolve immediately (no connect() call).
 *  - our connect in flight      → join the shared promise (race-safe).
 *  - `connecting` / `connect` /
 *    `reconnecting` (external)  → ioredis is already connecting or
 *                                 auto-reconnecting via retryStrategy;
 *                                 wait for its `ready` event instead of
 *                                 colliding with the attempt/retry loop.
 *  - `wait` / `end`             → connect() is safe; store the promise and
 *                                 clear it on settle (retry on failure).
 */
export function ensureConnected(): Promise<void> {
  if (redis.status === "ready") return Promise.resolve();

  // A connect() attempt started by this module is in flight — join it so
  // concurrent callers share one connection attempt.
  if (connecting) return connecting;

  // An internal connection attempt or auto-reconnect is already running;
  // calling connect() now would reject or collide with the retry loop.
  if (
    redis.status === "connecting" ||
    redis.status === "connect" ||
    redis.status === "reconnecting"
  ) {
    return waitForReady();
  }

  // Status is `wait` (initial) or `end` (closed) — connect() is safe here.
  connecting = redis.connect().then(
    () => {
      connecting = null;
    },
    (err: unknown) => {
      connecting = null;
      throw err;
    }
  );
  return connecting;
}

/** Wait for the ioredis `ready` event (auto-reconnect in progress). */
function waitForReady(): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      redis.off("ready", onReady);
      reject(
        new Error(
          `Redis did not become ready within ${READY_WAIT_TIMEOUT_MS}ms (status: ${redis.status})`
        )
      );
    }, READY_WAIT_TIMEOUT_MS);
    function onReady() {
      clearTimeout(timer);
      resolve();
    }
    redis.once("ready", onReady);
  });
}

export async function redisPing(): Promise<"ok" | "error"> {
  try {
    await ensureConnected();
    const result = await redis.ping();
    return result === "PONG" ? "ok" : "error";
  } catch {
    return "error";
  }
}

export default redis;
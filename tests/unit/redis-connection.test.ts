/**
 * Regression tests for the shared lazyConnect Redis singleton (src/lib/redis.ts).
 *
 * Bug (fixed by ensureConnected): ioredis `connect()` is NOT idempotent — it
 * rejects with "Redis is already connecting/connected" whenever the status is
 * `connecting` / `connect` / `ready` (safe only from `wait` / `end`; see
 * ioredis 6.1.1 built/Redis.js `_connect()`). Every bare `await redis.connect()`
 * call site on the shared singleton (health ping, cache, rate-limit, auth
 * routes) therefore rejected for every caller after the first one connected:
 * /api/health reported redis:"error" (503), cache writes silently no-opped,
 * and the fail-closed rate limiter falsely blocked login/register/
 * change-password/reset while Redis was actually healthy.
 *
 * The fake ioredis below replicates the real library's status semantics so
 * these tests fail pre-fix and pass post-fix deterministically — no live
 * Redis required.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("ioredis", () => {
  // Minimal EventEmitter-like surface for the "ready" event only.
  class FakeRedis {
    status = "wait";
    connectCalls = 0;
    private failNextConnect = false;
    private readyListeners: Array<() => void> = [];

    connect(): Promise<void> {
      this.connectCalls += 1;
      // Real ioredis (_connect): rejects unless status is wait/end.
      if (this.status === "connecting" || this.status === "connect" || this.status === "ready") {
        return Promise.reject(new Error("Redis is already connecting/connected"));
      }
      if (this.failNextConnect) {
        this.failNextConnect = false;
        this.status = "end";
        return Promise.reject(new Error("ECONNREFUSED"));
      }
      this.status = "connecting";
      // Simulate the async handshake completing → "ready" event (what the
      // real connect() promise waits for before resolving).
      return new Promise<void>((resolve) => {
        setTimeout(() => {
          this.status = "ready";
          const listeners = this.readyListeners;
          this.readyListeners = [];
          for (const l of listeners) l();
          resolve();
        }, 0);
      });
    }

    ping(): Promise<string> {
      if (this.status !== "ready") {
        return Promise.reject(new Error("Connection is closed."));
      }
      return Promise.resolve("PONG");
    }

    once(event: string, listener: () => void): void {
      if (event === "ready") this.readyListeners.push(listener);
    }

    off(event: string, listener: () => void): void {
      if (event === "ready") {
        this.readyListeners = this.readyListeners.filter((l) => l !== listener);
      }
    }

    // ── Test hooks (not part of the ioredis API) ─────────────────────────
    __failNextConnect(): void {
      this.failNextConnect = true;
    }

    __setStatus(status: string): void {
      this.status = status;
    }

    __simulateReady(): void {
      this.status = "ready";
      const listeners = this.readyListeners;
      this.readyListeners = [];
      for (const l of listeners) l();
    }
  }
  return { default: FakeRedis };
});

// Shape of the fake instance as seen through the module's default export.
interface FakeRedisHandle {
  status: string;
  connectCalls: number;
  __failNextConnect(): void;
  __setStatus(status: string): void;
  __simulateReady(): void;
}

describe("redis singleton connection handling (regression)", () => {
  beforeEach(() => {
    // Fresh module (and therefore fresh singleton + `connecting` state) per test.
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function loadRedis() {
    const mod = await import("@/lib/redis");
    return {
      redisPing: mod.redisPing,
      ensureConnected: mod.ensureConnected,
      instance: mod.default as unknown as FakeRedisHandle,
    };
  }

  it("redisPing() returns ok on two consecutive calls (double-ping regression)", async () => {
    const { redisPing } = await loadRedis();
    expect(await redisPing()).toBe("ok");
    // Pre-fix: the second call's redis.connect() rejected with
    // "Redis is already connecting/connected" → redisPing returned "error".
    expect(await redisPing()).toBe("ok");
  });

  it("concurrent ensureConnected() calls connect() exactly once", async () => {
    const { ensureConnected, instance } = await loadRedis();
    // All three start synchronously: the first stores the in-flight promise,
    // the others must join it instead of calling connect() again.
    await Promise.all([ensureConnected(), ensureConnected(), ensureConnected()]);
    expect(instance.connectCalls).toBe(1);
  });

  it("sequential ensureConnected() after ready does not call connect() again", async () => {
    const { ensureConnected, instance } = await loadRedis();
    await ensureConnected();
    await ensureConnected();
    expect(instance.connectCalls).toBe(1);
  });

  it("a failed connect() is retried on the next call (no sticky rejection)", async () => {
    const { ensureConnected, instance } = await loadRedis();
    instance.__failNextConnect();
    await expect(ensureConnected()).rejects.toThrow("ECONNREFUSED");
    // The stored promise must be cleared on rejection so genuine failures
    // remain retryable.
    await expect(ensureConnected()).resolves.toBeUndefined();
    expect(instance.connectCalls).toBe(2);
  });

  it("reconnecting status waits for ready instead of calling connect()", async () => {
    const { ensureConnected, instance } = await loadRedis();
    await ensureConnected(); // establish → status ready
    instance.__setStatus("reconnecting"); // simulate connection loss

    const pending = ensureConnected();
    instance.__simulateReady(); // ioredis' internal retry loop succeeds

    await expect(pending).resolves.toBeUndefined();
    // ioredis owns the retry loop while "reconnecting" — connect() must not
    // be called again (it would collide with the retry strategy).
    expect(instance.connectCalls).toBe(1);
  });
});

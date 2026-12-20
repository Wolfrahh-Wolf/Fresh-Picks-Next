/**
 * Route regression test for GET /api/health.
 *
 * The route reported redis:"error" (503) on any call after the first
 * redis-using request in the process: the shared lazyConnect singleton's
 * connect() rejects when already connecting/connected (ioredis is not
 * idempotent), and redisPing() swallowed that rejection as "error".
 * Two consecutive GETs must both return 200 with redis:"ok".
 *
 * Uses the REAL src/lib/redis.ts and the REAL route handler with a fake
 * ioredis that replicates the library's non-idempotent connect() semantics,
 * so this test fails pre-fix and passes post-fix deterministically — no
 * live Redis/Postgres required.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("ioredis", () => {
  class FakeRedis {
    status = "wait";
    connectCalls = 0;
    private readyListeners: Array<() => void> = [];

    connect(): Promise<void> {
      this.connectCalls += 1;
      // Real ioredis (_connect): rejects unless status is wait/end.
      if (this.status === "connecting" || this.status === "connect" || this.status === "ready") {
        return Promise.reject(new Error("Redis is already connecting/connected"));
      }
      this.status = "connecting";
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
  }
  return { default: FakeRedis };
});

vi.mock("@/db", () => ({
  default: Object.assign(
    async function pool(_strings: TemplateStringsArray, ..._vals: unknown[]) {
      return [{ "?column?": 1 }];
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  ),
}));

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 200 with redis ok on two consecutive GETs (ordering-trigger regression)", async () => {
    const { GET } = await import("@/app/api/health/route");

    const first = await GET();
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.database).toBe("ok");
    expect(firstBody.redis).toBe("ok");

    // Pre-fix: once the singleton was connected by the first (or any prior
    // redis-using) request, this call's redis.connect() rejected with
    // "Redis is already connecting/connected" → 503 redis:"error".
    const second = await GET();
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody.database).toBe("ok");
    expect(secondBody.redis).toBe("ok");
  });
});

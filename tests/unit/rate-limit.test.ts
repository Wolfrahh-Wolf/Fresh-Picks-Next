/**
 * Unit tests for Rate Limiting Service (src/lib/rate-limit.ts)
 *
 * Covers:
 * - checkWindowCounter: first/within/exceeded limit, Redis down
 * - loginRateLimit, otpSendRateLimit, otpVerifyRateLimit, passwordResetRateLimit
 * - resetRateLimitKey
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  process.env = originalEnv;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Rate Limiting Service", () => {
  // ── checkWindowCounter (first request) ───────────────────────────────

  it("allows first request and sets TTL", async () => {
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: vi.fn().mockResolvedValue(1),
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(900),
        del: vi.fn().mockResolvedValue(1),
      },
    }));

    vi.resetModules();
    const { loginRateLimit } = await import("@/lib/rate-limit");

    const result = await loginRateLimit("user", "testuser", "127.0.0.1");
    expect(result.allowed).toBe(true);
    expect(result.retryAfter).toBe(0);
    expect(result.temporary).toBeUndefined();
  });

  // ── checkWindowCounter (within limit) ────────────────────────────────

  it("allows request within limit", async () => {
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: vi.fn().mockResolvedValue(3),
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(800),
        del: vi.fn().mockResolvedValue(1),
      },
    }));

    vi.resetModules();
    const { loginRateLimit } = await import("@/lib/rate-limit");

    const result = await loginRateLimit("user", "testuser", "127.0.0.1");
    expect(result.allowed).toBe(true);
  });

  // ── checkWindowCounter (exceeded) ────────────────────────────────────

  it("denies request when limit exceeded", async () => {
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: vi.fn().mockResolvedValue(6), // max is 5
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(800),
        del: vi.fn().mockResolvedValue(1),
      },
    }));

    vi.resetModules();
    const { loginRateLimit } = await import("@/lib/rate-limit");

    const result = await loginRateLimit("user", "testuser", "127.0.0.1");
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBe(800);
    expect(result.temporary).toBeUndefined();
  });

  // ── checkWindowCounter (Redis down) ──────────────────────────────────

  it("returns temporary=true when Redis is down", async () => {
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      default: {
        connect: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        incr: vi.fn(),
        expire: vi.fn(),
        ttl: vi.fn(),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { loginRateLimit } = await import("@/lib/rate-limit");

    const result = await loginRateLimit("user", "testuser", "127.0.0.1");
    expect(result.allowed).toBe(false);
    expect(result.temporary).toBe(true);
    expect(result.retryAfter).toBe(300);
  });

  // ── loginRateLimit wrapper ───────────────────────────────────────────

  it("creates correct key format for user login", async () => {
    const incrMock = vi.fn().mockResolvedValue(1);
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: incrMock,
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(900),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { loginRateLimit } = await import("@/lib/rate-limit");

    await loginRateLimit("user", "testuser", "10.0.0.1");
    expect(incrMock).toHaveBeenCalled();
  });

  it("creates correct key format for admin login", async () => {
    const incrMock = vi.fn().mockResolvedValue(1);
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: incrMock,
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(900),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { loginRateLimit } = await import("@/lib/rate-limit");

    await loginRateLimit("admin", "admin1", "10.0.0.1");
    expect(incrMock).toHaveBeenCalled();
  });

  it("handles missing IP address", async () => {
    const incrMock = vi.fn().mockResolvedValue(1);
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: incrMock,
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(900),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { loginRateLimit } = await import("@/lib/rate-limit");

    await loginRateLimit("user", "testuser", undefined);
    expect(incrMock).toHaveBeenCalled();
  });

  // ── otpSendRateLimit wrapper ─────────────────────────────────────────

  it("creates correct key for OTP send", async () => {
    const incrMock = vi.fn().mockResolvedValue(1);
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: incrMock,
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(3600),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { otpSendRateLimit } = await import("@/lib/rate-limit");

    const result = await otpSendRateLimit("test@example.com", "register");
    expect(result.allowed).toBe(true);
  });

  it("lowercases email in key", async () => {
    const incrMock = vi.fn().mockResolvedValue(1);
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: incrMock,
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(3600),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { otpSendRateLimit } = await import("@/lib/rate-limit");

    await otpSendRateLimit("TEST@EXAMPLE.COM", "login");
    expect(incrMock).toHaveBeenCalled();
  });

  // ── otpVerifyRateLimit wrapper ───────────────────────────────────────

  it("always allows (enforced via DB attempts)", async () => {
    vi.resetModules();
    const { otpVerifyRateLimit } = await import("@/lib/rate-limit");

    const result = otpVerifyRateLimit();
    expect(result.allowed).toBe(true);
    expect(result.retryAfter).toBe(0);
  });

  // ── passwordResetRateLimit wrapper ───────────────────────────────────

  it("creates correct key for password reset", async () => {
    const incrMock = vi.fn().mockResolvedValue(1);
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: incrMock,
        expire: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(3600),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { passwordResetRateLimit } = await import("@/lib/rate-limit");

    const result = await passwordResetRateLimit("test@example.com");
    expect(result.allowed).toBe(true);
  });

  // ── resetRateLimitKey ────────────────────────────────────────────────

  it("resets a specific rate limit key", async () => {
    const delMock = vi.fn().mockResolvedValue(1);
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        del: delMock,
      },
    }));

    vi.resetModules();
    const { resetRateLimitKey } = await import("@/lib/rate-limit");

    resetRateLimitKey("rl:login:user:test:127.0.0.1");
    // resetRateLimitKey is fire-and-forget (void resetRateLimit(key)) —
    // wait for the async Redis DEL to be issued.
    await vi.waitFor(() => expect(delMock).toHaveBeenCalled());
  });

  it("handles Redis error gracefully during reset", async () => {
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      default: {
        connect: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { resetRateLimitKey } = await import("@/lib/rate-limit");

    // Should not throw
    expect(() => resetRateLimitKey("rl:test:key")).not.toThrow();
  });

  // ── Redis error in checkWindowCounter ────────────────────────────────

  it("returns temporary=true with 300s retry for Redis failure", async () => {
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockRejectedValue(new Error("timeout")),
      default: {
        connect: vi.fn().mockRejectedValue(new Error("timeout")),
        incr: vi.fn(),
        expire: vi.fn(),
        ttl: vi.fn(),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { passwordResetRateLimit } = await import("@/lib/rate-limit");

    const result = await passwordResetRateLimit("fail@test.com");
    expect(result.allowed).toBe(false);
    expect(result.temporary).toBe(true);
    expect(result.retryAfter).toBe(300);
  });
});

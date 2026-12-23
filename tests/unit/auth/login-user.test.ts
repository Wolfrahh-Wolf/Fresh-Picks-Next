/**
 * Unit tests for POST /api/auth/login/user
 *
 * Covers:
 * - Missing fields (400)
 * - Invalid credentials (401, anti-enumeration)
 * - Unknown user bcrypt call (timing)
 * - Success: OTP sent, flow cookie set (200)
 * - Rate limit exceeded (429)
 * - Rate-limit key is username-only: spoofed XFF cannot rotate it (FU3 D4)
 * - Redis down (503)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";
import { parseFlowCookie } from "@/lib/flow-cookie";

// ── Helpers ────────────────────────────────────────────────────────────────

function makeLoginRequest(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return {
    json: vi.fn().mockResolvedValue(body),
    headers: new Map(Object.entries(headers)),
    cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
    nextUrl: { pathname: "/api/auth/login/user" },
  } as unknown as NextRequest;
}

// FU3 commit 2a: spy on the mandatory session-version cache-invalidation
// hook (delSessionVersionKey) so success-path tests can pin the DEL call.
const delVersionKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session-version", () => ({
  delSessionVersionKey: delVersionKey,
}));

// ── Setup ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "development");
  process.env.SESSION_HMAC_SECRET = "a".repeat(64);
  delVersionKey.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── Tests ──────────────────────────────────────────────────────────────────

describe("POST /api/auth/login/user", () => {
  // ── Validation ───────────────────────────────────────────────────────

  it("returns 400 when username is missing", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) { return []; },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn(),
      default: { connect: vi.fn(), get: vi.fn(), setex: vi.fn(), incr: vi.fn(), del: vi.fn(), ttl: vi.fn(), expire: vi.fn(), ping: vi.fn() },
    }));
    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(true) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    const req = makeLoginRequest({ password: "testpass" });
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Required fields missing");
  });

  it("returns 400 when password is missing", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) { return []; },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn(),
      default: { connect: vi.fn(), get: vi.fn(), setex: vi.fn(), incr: vi.fn(), del: vi.fn(), ttl: vi.fn(), expire: vi.fn(), ping: vi.fn() },
    }));
    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(true) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    const req = makeLoginRequest({ username: "testuser" });
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Required fields missing");
  });

  // ── Auth failure ─────────────────────────────────────────────────────

  it("returns 401 for invalid credentials (wrong password)", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            // Return a dummy user so the flow reaches verifyPassword
            return [{
              user_id: "U1001",
              password: "$2b$12$dummyhash",
              session_version: 0,
              email: "test@example.com",
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn().mockResolvedValue(1),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.doMock("@/lib/auth", () => ({
      verifyPassword: vi.fn().mockResolvedValue(false),
    }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    const req = makeLoginRequest({ username: "testuser", password: "wrongpass" });
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Invalid username or password");
  });

  it("returns 401 for unknown user with anti-enumeration (always calls bcrypt)", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return []; // No user found
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn().mockResolvedValue(1),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    const verifyMock = vi.fn().mockResolvedValue(false);
    vi.doMock("@/lib/auth", () => ({ verifyPassword: verifyMock }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    const req = makeLoginRequest({ username: "nonexistent", password: "test" });
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Invalid username or password");
    // Anti-enumeration: verifyPassword was called with dummy hash
    expect(verifyMock).toHaveBeenCalled();
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("returns 200 on successful login", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [{
              user_id: "U1001",
              password: "$2b$12$realhash",
              session_version: 0,
              email: "test@example.com",
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn().mockResolvedValue(1),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.doMock("@/lib/auth", () => ({
      verifyPassword: vi.fn().mockResolvedValue(true),
    }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    const req = makeLoginRequest({ username: "testuser", password: "correctpass" });
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.message).toBe("OTP sent. Check your email.");
    expect(json.role).toBe("user");

    // FU3 commit 2a: login bumps session_version to invalidate other
    // sessions — the bump site must DEL the cached version directly
    // after the UPDATE (§ B2 mandatory hook).
    expect(delVersionKey).toHaveBeenCalledWith("users", "U1001");

    // Regression guard (FU2-b): login/user must issue the fp_flow cookie
    // (same signed format as register) with Path=/api/auth so
    // /api/auth/verify-otp can read it. Previously the success response set
    // NO cookie at all, so the login OTP flow could never complete in a real
    // browser (verify-otp always 400s with "Missing flow cookie. Please
    // login first.").
    const setCookie = res.headers.get("Set-Cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie!).toContain("fp_flow=");
    expect(setCookie!).toContain("Path=/api/auth;");
    // Bundle (e): pin the remaining fp_flow attributes (see register.test.ts
    // for the per-attribute rationale).
    expect(setCookie!).toContain("HttpOnly");
    expect(setCookie!).toContain("Secure");
    expect(setCookie!).toContain("SameSite=Lax");
    // FU3 commit 5 (D8): the issued cookie is signed — it must round-trip
    // through parseFlowCookie (signature valid, expiry in the future).
    const flowValue = setCookie!.match(/fp_flow=([^;]+)/)![1];
    const parsedFlow = await parseFlowCookie(flowValue);
    expect(parsedFlow).not.toBeNull();
    expect(parsedFlow!.token).toBeTruthy();
    expect(parsedFlow!.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  // ── Rate Limit ───────────────────────────────────────────────────────

  it("returns 429 when rate limit exceeded", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) { return []; },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue("5"), // max attempts reached
        setex: vi.fn(),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(false) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    const req = makeLoginRequest({ username: "testuser", password: "test" });
    const res = await POST(req);

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.message).toContain("Too many login attempts");
    const retryAfter = res.headers.get("Retry-After");
    expect(retryAfter).toBe("900");
  });

  // ── Redis Error ──────────────────────────────────────────────────────

  it("returns 503 when Redis is unavailable", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) { return []; },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      default: {
        connect: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        get: vi.fn(),
        setex: vi.fn(),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(false) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    const req = makeLoginRequest({ username: "testuser", password: "test" });
    const res = await POST(req);

    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.message).toBe("Service temporarily unavailable");
  });

  it("returns 429 with retry_after field when rate limited", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) { return []; },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue("5"),
        setex: vi.fn(),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(false) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    const req = makeLoginRequest({ username: "testuser", password: "test" });
    const res = await POST(req);

    const json = await res.json();
    expect(json.retry_after).toBe(900);
  });

  // ── FU3 commit 3 (D4): username-only rate-limit key ────────────────────

  it("keys the limiter on username only — spoofed XFF cannot rotate it", async () => {
    const getKeys: string[] = [];
    const setexKeys: string[] = [];

    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [{
              user_id: "U1001",
              password: "$2b$12$realhash",
              session_version: 0,
              email: "test@example.com",
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn(async (key: string) => {
          getKeys.push(key);
          return null; // first attempt per key → setex path
        }),
        setex: vi.fn(async (key: string) => {
          setexKeys.push(key);
          return "OK";
        }),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(true) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    // Same account, two different spoofed X-Forwarded-For chains.
    await POST(
      makeLoginRequest(
        { username: "testuser", password: "correctpass" },
        { "x-forwarded-for": "1.2.3.4, 5.6.7.8" }
      )
    );
    await POST(
      makeLoginRequest(
        { username: "testuser", password: "correctpass" },
        { "x-forwarded-for": "9.9.9.9, 8.8.8.8", "x-real-ip": "4.4.4.4" }
      )
    );

    // Both requests must hit the SAME username-only limiter key; neither
    // spoofed chain may appear in it (D4: treat-as-exposed deployment).
    expect(getKeys).toEqual(["rl:login:user:testuser", "rl:login:user:testuser"]);
    expect(setexKeys).toEqual(["rl:login:user:testuser", "rl:login:user:testuser"]);
    for (const key of [...getKeys, ...setexKeys]) {
      expect(key).not.toContain("1.2.3.4");
      expect(key).not.toContain("9.9.9.9");
    }
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) { return []; },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn(),
      default: { connect: vi.fn(), get: vi.fn(), setex: vi.fn(), incr: vi.fn(), del: vi.fn(), ttl: vi.fn(), expire: vi.fn(), ping: vi.fn() },
    }));
    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(true) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpLoginEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/user/route");

    // FU1: a malformed body makes req.json() reject with SyntaxError (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      headers: new Map(),
      cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
      nextUrl: { pathname: "/api/auth/login/user" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});





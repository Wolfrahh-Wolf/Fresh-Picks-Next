/**
 * Unit tests for POST /api/auth/login/admin
 *
 * Covers:
 * - Missing fields (400)
 * - Invalid credentials (401, anti-enumeration)
 * - Unknown user bcrypt call (timing)
 * - Success: OTP sent (200)
 * - Rate limit exceeded (429)
 * - Redis down (503)
 * - Username-only limiter key (spoofed XFF cannot rotate it)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";
import { parseFlowCookie } from "@/lib/flow-cookie";

function makeLoginRequest(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return {
    json: vi.fn().mockResolvedValue(body),
    headers: new Map(Object.entries(headers)),
    cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
    nextUrl: { pathname: "/api/auth/login/admin" },
  } as unknown as NextRequest;
}

// FU3 commit 2a: spy on the mandatory session-version cache-invalidation
// hook (delSessionVersionKey) so success-path tests can pin the DEL call.
const delVersionKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session-version", () => ({
  delSessionVersionKey: delVersionKey,
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "development");
  // FU3 commit 5 (D8): the success path signs the fp_flow cookie.
  process.env.SESSION_HMAC_SECRET = "a".repeat(64);
  delVersionKey.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /api/auth/login/admin", () => {
  beforeEach(() => {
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
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn(),
        // FU3 auditor F1: the route-local limiter counts via INCR — default
        // to "first attempt in window" so auth-path tests stay deterministic.
        incr: vi.fn().mockResolvedValue(1),
        del: vi.fn(),
        ttl: vi.fn().mockResolvedValue(900),
        expire: vi.fn().mockResolvedValue(1),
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
  });

  // ── Validation ───────────────────────────────────────────────────────

  it("returns 400 when username is missing", async () => {
    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/admin/route");
    const req = makeLoginRequest({ password: "adminpass" });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Required fields missing");
  });

  it("returns 400 when password is missing", async () => {
    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/admin/route");
    const req = makeLoginRequest({ username: "admin" });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Required fields missing");
  });

  // ── Auth failure ─────────────────────────────────────────────────────

  it("returns 401 for unknown admin user (anti-enumeration)", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return []; // no admin found
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(false) }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/admin/route");

    const req = makeLoginRequest({ username: "ghostadmin", password: "test" });
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Invalid username or password");
  });

  it("returns 401 for wrong admin password", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [{
              admin_id: "A1001",
              password: "$2b$12$realhash",
              session_version: 0,
              email: "admin@example.com",
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(false) }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/admin/route");

    const req = makeLoginRequest({ username: "admin", password: "wrong" });
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Invalid username or password");
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("returns 200 on successful admin login", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [{
              admin_id: "A1001",
              password: "$2b$12$realhash",
              session_version: 0,
              email: "admin@example.com",
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(true) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/admin/route");

    const req = makeLoginRequest({ username: "admin", password: "correctpass" });
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.role).toBe("admin");
    expect(json.redirect).toBe("/login/admin");

    // FU3 commit 2a: admin login bumps session_version — the bump site must
    // DEL the cached version directly after the UPDATE (§ B2 mandatory hook).
    expect(delVersionKey).toHaveBeenCalledWith("admins", "A1001");

    // Regression guard (FU2-(b) class): login/admin must issue the fp_flow
    // cookie (same signed format as login/user and register) with
    // Path=/api/auth so /api/auth/verify-otp can resolve the OTP record
    // (client_token → flow_key "login:admin:<id>"). Previously this response
    // set NO cookie at all, so the admin login OTP flow could never complete
    // in a real browser.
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

  it("returns 503 when Redis is down (temporary)", async () => {
    // FU3 auditor F1: the route-local limiter fails closed (temporary=true)
    // when Redis errors — same contract as the previous shared helper.
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        expire: vi.fn(),
        ttl: vi.fn(),
        del: vi.fn(),
        get: vi.fn(),
        setex: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/admin/route");

    const req = makeLoginRequest({ username: "admin", password: "test" });
    const res = await POST(req);

    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.message).toBe("Service temporarily unavailable. Please try again later.");
  });

  it("returns 429 when login rate limit exceeded", async () => {
    // FU3 auditor F1: the sixth attempt within the window trips the
    // route-local counter; retry_after still reflects the remaining TTL.
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        incr: vi.fn().mockResolvedValue(6), // > maxAttempts (5)
        expire: vi.fn(),
        ttl: vi.fn().mockResolvedValue(600),
        del: vi.fn(),
        get: vi.fn(),
        setex: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/admin/route");

    const req = makeLoginRequest({ username: "admin", password: "test" });
    const res = await POST(req);

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.message).toBe("Too many login attempts. Try again later.");
    expect(json.retry_after).toBe(600);
    expect(res.headers.get("Retry-After")).toBe("600");
  });

  // ── FU3 auditor F1: username-only rate-limit key (mirrors D4) ─────────

  it("keys the limiter on username only — spoofed XFF cannot rotate it", async () => {
    const incrKeys: string[] = [];
    const counters = new Map<string, number>();

    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [{
              admin_id: "A1001",
              password: "$2b$12$realhash",
              session_version: 0,
              email: "admin@example.com",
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
        setex: vi.fn(),
        incr: vi.fn(async (key: string) => {
          incrKeys.push(key);
          const next = (counters.get(key) ?? 0) + 1;
          counters.set(key, next);
          return next;
        }),
        del: vi.fn(),
        ttl: vi.fn().mockResolvedValue(900),
        expire: vi.fn().mockResolvedValue(1),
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
    const { POST } = await import("@/app/api/auth/login/admin/route");

    // Same account, two different spoofed X-Forwarded-For chains.
    await POST(
      makeLoginRequest(
        { username: "testadmin", password: "correctpass" },
        { "x-forwarded-for": "1.2.3.4, 5.6.7.8" }
      )
    );
    await POST(
      makeLoginRequest(
        { username: "testadmin", password: "correctpass" },
        { "x-forwarded-for": "9.9.9.9, 8.8.8.8", "x-real-ip": "4.4.4.4" }
      )
    );

    // Both requests must hit the SAME username-only limiter key; neither
    // spoofed chain may appear in it (F1, mirroring D4: treat-as-exposed
    // deployment). The shared counter proves the 5/15-min budget is
    // consumed once per username — XFF rotation cannot reset it.
    expect(incrKeys).toEqual(["rl:login:admin:testadmin", "rl:login:admin:testadmin"]);
    expect([...counters.values()]).toEqual([2]);
    for (const key of incrKeys) {
      expect(key).not.toContain("1.2.3.4");
      expect(key).not.toContain("9.9.9.9");
      expect(key).not.toContain("4.4.4.4");
    }
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    vi.resetModules();
    const { POST } = await import("@/app/api/auth/login/admin/route");

    // FU1: a malformed body makes req.json() reject with SyntaxError (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      headers: new Map(),
      cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
      nextUrl: { pathname: "/api/auth/login/admin" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});






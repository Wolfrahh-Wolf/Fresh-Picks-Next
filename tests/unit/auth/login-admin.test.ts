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
    vi.doMock("@/lib/rate-limit", () => ({
      loginRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfter: 0, temporary: false }),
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
    vi.doMock("@/lib/rate-limit", () => ({
      loginRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfter: 0, temporary: false }),
    }));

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
    vi.doMock("@/lib/rate-limit", () => ({
      loginRateLimit: vi.fn().mockResolvedValue({ allowed: false, retryAfter: 300, temporary: true }),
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
    vi.doMock("@/lib/rate-limit", () => ({
      loginRateLimit: vi.fn().mockResolvedValue({ allowed: false, retryAfter: 600, temporary: false }),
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






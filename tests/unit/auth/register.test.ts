/**
 * Unit tests for POST /api/auth/register
 *
 * Covers:
 * - Validation: missing fields, invalid email, weak password (400)
 * - Conflict: username already taken (409)
 * - Success: OTP generated, flow cookie set (200)
 * - Rate limit: 3 sends/hour (429)
 * - Redis error: 503
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { POST } from "@/app/api/auth/register/route";
import type { NextRequest } from "next/server";

// ── Env setup ──────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "development");
  process.env.SESSION_HMAC_SECRET = "a".repeat(64);
  process.env.FREEBIE_TRIGGER_AMOUNT = "500";
  process.env.MINIMUM_ORDER_AMOUNT = "500";
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── Helpers ────────────────────────────────────────────────────────────────

function makeRegisterBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    username: "newuser",
    password: "Str0ng!Pass",
    full_name: "New User",
    email: "new@example.com",
    phone: "9876543210",
    door: "12A",
    street: "Main St",
    area: "Downtown",
    pincode: "110001",
    ...overrides,
  };
}

function makeRequest(body: Record<string, unknown>, overrides: Partial<Record<string, unknown>> = {}) {
  return {
    json: vi.fn().mockResolvedValue(body),
    cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
    nextUrl: { pathname: "/api/auth/register" },
    ...overrides,
  } as unknown as NextRequest;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("POST /api/auth/register", () => {
  // ── Validation ───────────────────────────────────────────────────────

  it("returns 400 when all fields are missing", async () => {
    const req = makeRequest({});
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("All fields required");
  });

  it("returns 400 when email is missing", async () => {
    const req = makeRequest(makeRegisterBody({ email: undefined }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("All fields required");
  });

  it("returns 400 when username is missing", async () => {
    const req = makeRequest(makeRegisterBody({ username: undefined }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("All fields required");
  });

  it("returns 400 when password is missing", async () => {
    const req = makeRequest(makeRegisterBody({ password: undefined }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("All fields required");
  });

  it("returns 400 for invalid email format", async () => {
    const req = makeRequest(makeRegisterBody({ email: "not-an-email" }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("A valid email is required");
  });

  it("returns 400 for weak password (no uppercase)", async () => {
    const req = makeRequest(makeRegisterBody({ password: "weakpassword1!" }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
  });

  it("returns 400 for weak password (no digit)", async () => {
    const req = makeRequest(makeRegisterBody({ password: "Weakpassword!" }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
  });

  it("returns 400 for weak password (too short)", async () => {
    const req = makeRequest(makeRegisterBody({ password: "Ab1!abc" }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
  });

  // ── Conflict ─────────────────────────────────────────────────────────

  it("returns 409 when username already exists", async () => {
    vi.doMock("@/db", () => ({
      default: {
        begin: vi.fn(),
        on: vi.fn(),
        end: vi.fn(),
      },
    }));

    // Re-import to pick up the mock
    const { POST: _freshPost } = await import("@/app/api/auth/register/route");

    // Reset the module cache
    vi.resetModules();

    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.startsWith("SELECT")) {
            return [{ exists: true }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn(),
      default: { connect: vi.fn(), get: vi.fn().mockResolvedValue(null), setex: vi.fn(), incr: vi.fn(), del: vi.fn(), ttl: vi.fn(), expire: vi.fn(), ping: vi.fn() },
    }));

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.message).toBe("Username already exists");
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("returns 200 on successful registration", async () => {
    // Mock pool for INSERT queries
    const mockPool = {
      begin: vi.fn(),
      on: vi.fn(),
      end: vi.fn(),
    } as unknown as ReturnType<typeof import("@/db").default>;

    // The pool call will be for INSERT, so return empty array (no SELECT results)
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return [];
        },
        mockPool
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn().mockResolvedValue(1),
        del: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(3600),
        expire: vi.fn().mockResolvedValue(1),
        ping: vi.fn().mockResolvedValue("PONG"),
      },
    }));

    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("$2b$12$hashedpassword"),
    }));

    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("saltsalt"),
      hashOtp: vi.fn().mockReturnValue("otp-hash-value"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));

    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    // Reset modules and re-import to pick up mocks
    vi.resetModules();

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.message).toContain("Registration OTP created");
    expect(json.otp_sent).toBe(true);

    // Check Set-Cookie header was set
    const setCookie = res.headers.get("Set-Cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie!).toContain("fp_flow=");
    // Regression guard (FU2-a): the flow cookie must also be sent to
    // /api/auth/verify-otp. Path=/api/auth/register fails RFC 6265
    // path-match against /api/auth/verify-otp, so the browser never
    // returns the cookie and verification always 400s with
    // "Missing flow cookie. Please login first."
    expect(setCookie!).toContain("Path=/api/auth;");
    expect(setCookie!).not.toContain("Path=/api/auth/register");
  });

  // ── Rate Limit ───────────────────────────────────────────────────────

  it("returns 429 when rate limit exceeded (3 sends/hour)", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    // Redis returns existing counter at max (3), so rate limited
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue("3"), // already 3 sends
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn().mockResolvedValue(4),
        del: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(3600),
        expire: vi.fn().mockResolvedValue(1),
        ping: vi.fn().mockResolvedValue("PONG"),
      },
    }));

    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("$2b$12$hashedpassword"),
    }));

    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("saltsalt"),
      hashOtp: vi.fn().mockReturnValue("otp-hash-value"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));

    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.message).toContain("OTP send limit exceeded");
  });

  // ── Redis Error ──────────────────────────────────────────────────────

  it("returns 503 when Redis is unavailable", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [];
          }
          return [];
        },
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

    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("$2b$12$hashedpassword"),
    }));

    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("saltsalt"),
      hashOtp: vi.fn().mockReturnValue("otp-hash-value"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));

    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.message).toBe("Service temporarily unavailable");
  });
});




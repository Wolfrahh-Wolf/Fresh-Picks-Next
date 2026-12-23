/**
 * Unit tests for POST /api/auth/register/resend-otp
 *
 * Covers:
 * - Missing client token (400)
 * - No pending registration (400)
 * - Rate limit exceeded (429)
 * - Success: new OTP stored, refreshed fp_flow cookie set (200)
 *
 * Regression guard (FU2-a): the refreshed fp_flow cookie must use
 * Path=/api/auth. Path=/api/auth/register fails RFC 6265 path-match
 * against /api/auth/verify-otp, so the browser never returns the cookie
 * to the verify endpoint and registration can never complete.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";
import { parseFlowCookie, signFlowCookie } from "@/lib/flow-cookie";

// ── Setup ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "development");
  process.env.SESSION_HMAC_SECRET = "a".repeat(64);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── Helpers ────────────────────────────────────────────────────────────────

function makeResendRequest(body: Record<string, unknown> = {}) {
  return {
    json: vi.fn().mockResolvedValue(body),
    // The route reads req.cookies.get("fp_flow") as a property.
    cookies: { get: vi.fn().mockReturnValue(undefined) },
    nextUrl: { pathname: "/api/auth/register/resend-otp" },
  } as unknown as NextRequest;
}

function mockPool(rows: unknown[] = []) {
  return Object.assign(
    async function pool(_strings: TemplateStringsArray, ..._vals: unknown[]) {
      return rows;
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

function mockDependencies(rows: unknown[] = []) {
  vi.doMock("@/db", () => ({ default: mockPool(rows) }));
  vi.doMock("@/lib/otp", () => ({
    generateOtp: vi.fn().mockReturnValue("123456"),
    generateSalt: vi.fn().mockReturnValue("saltsalt"),
    hashOtp: vi.fn().mockReturnValue("otp-hash-value"),
    getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
  }));
  vi.doMock("@/lib/rate-limit", () => ({
    otpSendRateLimit: vi.fn().mockResolvedValue({ allowed: true, temporary: false }),
  }));
  vi.doMock("@/lib/auth/otp-email", () => ({
    sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
  }));
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("POST /api/auth/register/resend-otp", () => {
  it("returns 400 when no client token is provided", async () => {
    mockDependencies();

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/register/resend-otp/route");

    const req = makeResendRequest({});
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Missing flow cookie");
  });

  it("returns 400 when there is no pending registration", async () => {
    mockDependencies([]); // SELECT finds no OTP record

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/register/resend-otp/route");

    const req = makeResendRequest({ client_token: "stale-token" });
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("No pending registration found. Please register again.");
  });

  it("returns 429 when the resend rate limit is exceeded", async () => {
    mockDependencies([{ id: 1, recipient: "user@example.com", purpose: "register" }]);
    vi.doMock("@/lib/rate-limit", () => ({
      otpSendRateLimit: vi.fn().mockResolvedValue({ allowed: false, temporary: false }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/register/resend-otp/route");

    const req = makeResendRequest({ client_token: "some-token" });
    const res = await POST(req);

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.message).toContain("Too many OTP requests");
  });

  it("returns 200 and sets fp_flow with Path=/api/auth on success", async () => {
    mockDependencies([{ id: 1, recipient: "user@example.com", purpose: "register" }]);

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/register/resend-otp/route");

    const req = makeResendRequest({ client_token: "some-token" });
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");

    // The refreshed flow cookie must be readable at /api/auth/verify-otp
    // (RFC 6265 path-match) — Path=/api/auth/register does not match.
    const setCookie = res.headers.get("Set-Cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie!).toContain("fp_flow=");
    expect(setCookie!).toContain("Path=/api/auth;");
    expect(setCookie!).not.toContain("Path=/api/auth/register");
    // Bundle (e): pin the remaining fp_flow attributes (see register.test.ts
    // for the per-attribute rationale).
    expect(setCookie!).toContain("HttpOnly");
    expect(setCookie!).toContain("Secure");
    expect(setCookie!).toContain("SameSite=Lax");
    // FU3 commit 5 (D8): the refreshed cookie is signed — it must
    // round-trip through parseFlowCookie.
    const flowValue = setCookie!.match(/fp_flow=([^;]+)/)![1];
    const parsedFlow = await parseFlowCookie(flowValue);
    expect(parsedFlow).not.toBeNull();
    expect(parsedFlow!.token).toBeTruthy();
    expect(parsedFlow!.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("ignores a tampered fp_flow cookie and 400s without a body token (D8)", async () => {
    mockDependencies([{ id: 1, recipient: "user@example.com", purpose: "register" }]);

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/register/resend-otp/route");

    const valid = await signFlowCookie("victim-token", new Date(Date.now() + 600000));
    const last = valid[valid.length - 1];
    const tampered = valid.slice(0, -1) + (last === "0" ? "1" : "0");
    const req = {
      json: vi.fn().mockResolvedValue({}),
      // The route reads req.cookies.get("fp_flow") as a property.
      cookies: { get: vi.fn().mockReturnValue({ value: tampered }) },
      nextUrl: { pathname: "/api/auth/register/resend-otp" },
    } as unknown as NextRequest;
    const res = await POST(req);

    // Tampered cookie yields no token; without a body token the route 400s.
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Missing flow cookie");
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    mockDependencies();

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/register/resend-otp/route");

    // FU1: a malformed body makes req.json() reject with SyntaxError (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      // The route reads req.cookies.get("fp_flow") as a property.
      cookies: { get: vi.fn().mockReturnValue(undefined) },
      nextUrl: { pathname: "/api/auth/register/resend-otp" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});

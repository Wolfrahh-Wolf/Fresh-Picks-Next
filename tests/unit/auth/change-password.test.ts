/**
 * Unit tests for POST /api/auth/change-password
 *
 * Covers:
 * - Missing fields (400)
 * - Weak password (400)
 * - Same as old (400)
 * - No session → 401
 * - Invalid session → 401
 * - Rate limit (429)
 * - Wrong old password (400)
 * - OTP not found (400)
 * - OTP expired (400)
 * - OTP wrong (400)
 * - OTP attempts cap reached (429, FU3 commit 3 — S2)
 * - Wrong OTP increments the attempts counter (FU3 commit 3)
 * - Success (200)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

// The route reads the session via next/headers cookies() (Next 16 async API),
// which throws outside a request scope — mock it and feed the token under
// test through a mutable holder set by makeChangePasswordRequest.
const cookieToken = vi.hoisted(() => ({ value: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "fp_session" && cookieToken.value !== undefined
        ? { value: cookieToken.value }
        : undefined,
  })),
}));

// FU3 commit 2a: spy on the mandatory session-version cache-invalidation
// hook (delSessionVersionKey) so success-path tests can pin the DEL call.
const delVersionKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session-version", () => ({
  delSessionVersionKey: delVersionKey,
}));

function makeChangePasswordRequest(
  body: Record<string, unknown>,
  sessionToken: string | undefined
) {
  cookieToken.value = sessionToken;
  return {
    json: vi.fn().mockResolvedValue(body),
    headers: new Map(),
    cookies: vi.fn().mockReturnValue({
      get: vi.fn().mockReturnValue(sessionToken ? { value: sessionToken } : undefined),
    }),
    nextUrl: { pathname: "/api/auth/change-password" },
  } as unknown as NextRequest;
}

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

function mockPoolForSession(sessionVersion: number) {
  return Object.assign(
    async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
      if (strings[0]?.includes("SELECT")) {
        return [{ password: "$2b$12$currenthash", session_version: sessionVersion }];
      }
      return [];
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

describe("POST /api/auth/change-password", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("returns 401 when no session cookie", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({ parseSession: vi.fn().mockReturnValue({ valid: false }) }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest({}, undefined);
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Unauthorized");
  });

  it("returns 401 when session is invalid", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({ valid: false, reason: "bad signature" }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest({ old_password: "old1234!", new_password: "new1234!" }, "invalid-token");
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Unauthorized");
  });

  // ── Body validation ──────────────────────────────────────────────────

  it("returns 400 when old_password is missing", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest({ new_password: "new1234!", otp_code: "123456" }, "valid-token");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("old_password, new_password, and otp_code are required");
  });

  it("returns 400 when new_password is missing", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest({ old_password: "old1234!", otp_code: "123456" }, "valid-token");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("old_password, new_password, and otp_code are required");
  });

  it("returns 400 when otp_code is missing", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest({ old_password: "old1234!", new_password: "new1234!" }, "valid-token");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("old_password, new_password, and otp_code are required");
  });

  it("returns 400 for weak new password", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "old1234!", new_password: "weakpass", otp_code: "123456" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
  });

  it("returns 400 when new password is same as old", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "OldPass1!", new_password: "OldPass1!", otp_code: "123456" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("New password must differ from old password");
  });

  // ── Rate limit ───────────────────────────────────────────────────────

  it("returns 429 when rate limit exceeded", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue("1"), // key exists → rate limited
        setex: vi.fn(),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "OldPass1!", new_password: "NewPass1!", otp_code: "123456" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.message).toBe("Too many requests. Try again in 1 hour.");
  });

  // ── Wrong old password ───────────────────────────────────────────────

  it("returns 400 when old password is incorrect", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));
    vi.doMock("@/lib/auth", () => ({
      verifyPassword: vi.fn().mockResolvedValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "WrongOld1!", new_password: "NewPass1!", otp_code: "123456" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Old password is incorrect");
  });

  // ── OTP validation ───────────────────────────────────────────────────

  it("returns 400 when OTP not found", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("users")) {
            return [{ password: "$2b$12$currenthash", session_version: 0 }];
          }
          // OTP lookup returns empty
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));
    vi.doMock("@/lib/auth", () => ({
      verifyPassword: vi.fn().mockResolvedValue(true),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "OldPass1!", new_password: "NewPass1!", otp_code: "123456" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("OTP not found. Please request a new one.");
  });

  it("returns 400 when OTP expired", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("users")) {
            return [{ password: "$2b$12$currenthash", session_version: 0 }];
          }
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() - 60000),
              attempts: 0,
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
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
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(true),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "OldPass1!", new_password: "NewPass1!", otp_code: "123456" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("OTP expired. Please request a new one.");
  });

  it("returns 400 when OTP is wrong", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("users")) {
            return [{ password: "$2b$12$currenthash", session_version: 0 }];
          }
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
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
      verifyOtpCode: vi.fn().mockReturnValue(false),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "OldPass1!", new_password: "NewPass1!", otp_code: "wrongcode" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Incorrect OTP. Please try again.");
  });

  // ── FU3 commit 3: OTP attempts cap (S2 — 5 per flow) ─────────────────

  it("returns 429 without verifying when the OTP attempts cap is reached", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("users")) {
            return [{ password: "$2b$12$currenthash", session_version: 0 }];
          }
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              id: 42,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 5, // MAX_VERIFY_ATTEMPTS — 5 wrong codes already burned
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));
    vi.doMock("@/lib/auth", () => ({
      verifyPassword: vi.fn().mockResolvedValue(true),
    }));
    const verifyOtpMock = vi.fn().mockReturnValue(true);
    const hasAttemptsMock = vi.fn().mockReturnValue(true);
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: verifyOtpMock,
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: hasAttemptsMock,
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    // 6th attempt: even the CORRECT code must not verify — the DB counter
    // gates the flow (S2: flow invalidated once attempts are exhausted).
    const req = makeChangePasswordRequest(
      { old_password: "OldPass1!", new_password: "NewPass1!", otp_code: "123456" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.message).toBe("Too many attempts. Please request a new OTP.");
    expect(hasAttemptsMock).toHaveBeenCalledWith(5);
    expect(verifyOtpMock).not.toHaveBeenCalled();
  });

  it("increments otp_verifications.attempts when the submitted code is wrong", async () => {
    const queries: string[] = [];
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          queries.push(strings[0] ?? "");
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("users")) {
            return [{ password: "$2b$12$currenthash", session_version: 0 }];
          }
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              id: 42,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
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
      verifyOtpCode: vi.fn().mockReturnValue(false),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "OldPass1!", new_password: "NewPass1!", otp_code: "wrongcode" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Incorrect OTP. Please try again.");

    // FU3 commit 3: the failed attempt must increment the DB counter so the
    // cap can fire on the 6th attempt (verify-otp:134 pattern).
    const updateQuery = queries.find((q) => q.includes("UPDATE otp_verifications"));
    expect(updateQuery).toBeDefined();
    expect(updateQuery).toContain("attempts = attempts + 1");
    expect(updateQuery).toContain("WHERE id = ");
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("returns 200 on successful password change", async () => {
    delVersionKey.mockClear();
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("users")) {
            return [{ password: "$2b$12$currenthash", session_version: 0 }];
          }
          // OTP lookup
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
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
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    const req = makeChangePasswordRequest(
      { old_password: "OldPass1!", new_password: "NewPass1!", otp_code: "123456" },
      "valid-token"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.message).toBe("Password changed successfully");

    // FU3 commit 2a: password change bumps session_version — the bump site
    // must DEL the cached version directly after the UPDATE (§ B2 mandatory
    // hook).
    expect(delVersionKey).toHaveBeenCalledWith("users", "U1001");
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolForSession(0) }));
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/change-password/route");

    // FU1: session cookie present so the handler reaches the body parse;
    // req.json() then rejects with SyntaxError for a malformed body (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    cookieToken.value = "valid-token";
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      headers: new Map(),
      cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue({ value: "valid-token" }) }),
      nextUrl: { pathname: "/api/auth/change-password" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});





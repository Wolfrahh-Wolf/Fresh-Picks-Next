/**
 * Unit tests for POST /api/auth/verify-otp
 *
 * Covers:
 * - Missing OTP (400)
 * - Missing flow cookie (400)
 * - Invalid flow cookie (400)
 * - Tampered/expired signed flow cookie (400, FU3 commit 5 D8)
 * - OTP expired (400)
 * - Too many attempts (429)
 * - Wrong code (400)
 * - Success: register flow (200)
 * - Success: login flow (200)
 * - Role mismatch → 403
 * - Account not found → 404
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";
import { signFlowCookie } from "@/lib/flow-cookie";

// The route reads the flow token via next/headers cookies() (Next 16 async
// API), which throws outside a request scope — mock it and feed the cookie
// under test through a mutable holder set by makeVerifyRequest.
const cookieToken = vi.hoisted(() => ({ value: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "fp_flow" && cookieToken.value !== undefined
        ? { value: cookieToken.value }
        : undefined,
  })),
}));

function makeVerifyRequest(body: Record<string, unknown>, flowCookie: string | undefined) {
  cookieToken.value = flowCookie;
  return {
    json: vi.fn().mockResolvedValue(body),
    headers: new Map(),
    cookies: vi.fn().mockReturnValue({
      get: vi.fn().mockReturnValue(flowCookie ? { value: flowCookie } : undefined),
    }),
    nextUrl: { pathname: "/api/auth/verify-otp" },
  } as unknown as NextRequest;
}

// FU3 commit 5 (D8): fp_flow cookies are signed — build valid ones with the
// real signer (SESSION_HMAC_SECRET is set in beforeEach).
async function signedFlow(token: string, ttlMs = 600000): Promise<string> {
  return signFlowCookie(token, new Date(Date.now() + ttlMs));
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

function mockPoolReturns(rows: unknown[]) {
  return Object.assign(
    async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
      return rows;
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

describe("POST /api/auth/verify-otp", () => {
  // ── Validation ───────────────────────────────────────────────────────

  it("returns 400 when OTP is missing", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolReturns([]) }));
    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn(),
      hasAttemptsExceeded: vi.fn(),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({}, "fake-token:2099-12-31T23:59:59Z");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("OTP is required");
  });

  it("returns 400 when flow cookie is missing", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolReturns([]) }));
    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn(),
      hasAttemptsExceeded: vi.fn(),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456" }, undefined);
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Missing flow cookie. Please login first.");
  });

  it("returns 400 when flow cookie is malformed", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolReturns([]) }));
    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn(),
      hasAttemptsExceeded: vi.fn(),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    // Leading ":" → empty token / 2-part legacy shape → parseFlowCookie
    // rejects it → hits the "Invalid flow cookie" branch (an empty cookie
    // value is treated as missing instead).
    const req = makeVerifyRequest({ otp: "123456" }, ":2099-12-31T23:59:59Z");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Invalid flow cookie. Please start over.");
  });

  // ── FU3 commit 5 (D8): signed fp_flow cookie ──────────────────────────

  it("returns 400 when the flow cookie signature is tampered (D8)", async () => {
    const poolCalls: string[] = [];
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          poolCalls.push(strings[0] ?? "");
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn(),
      hasAttemptsExceeded: vi.fn(),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const valid = await signedFlow("victim-token");
    // Flip the last hex char of the signature segment → HMAC mismatch.
    const last = valid[valid.length - 1];
    const tampered = valid.slice(0, -1) + (last === "0" ? "1" : "0");
    const req = makeVerifyRequest({ otp: "123456" }, tampered);
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Invalid flow cookie. Please start over.");
    // Rejected at the cookie gate — the OTP lookup must never run.
    expect(poolCalls).toHaveLength(0);
  });

  it("returns 400 when the signed flow cookie is expired (D8)", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolReturns([]) }));
    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn(),
      hasAttemptsExceeded: vi.fn(),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    // Expiry in the past (valid signature, stale window).
    const expired = await signedFlow("old-token", -60000);
    const req = makeVerifyRequest({ otp: "123456" }, expired);
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Invalid flow cookie. Please start over.");
  });

  // ── OTP record not found / expired ───────────────────────────────────

  it("returns 400 when OTP record not found", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolReturns([]) }));
    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn(),
      hasAttemptsExceeded: vi.fn(),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456" }, await signedFlow("some-token"));
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("OTP expired or not found. Please request a new OTP.");
  });

  it("returns 400 when OTP is expired", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return [{
            id: 1,
            otp_hash: "hash",
            otp_salt: "salt",
            expires_at: new Date(Date.now() - 60000), // expired 1 min ago
            attempts: 0,
            client_token: "token",
            flow_key: "login:user:U1001",
            purpose: "login",
            recipient: "test@example.com",
          }];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn().mockReturnValue(true),
      hasAttemptsExceeded: vi.fn(),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("OTP expired or not found. Please request a new OTP.");
  });

  it("returns 429 when too many attempts", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return [{
            id: 1,
            otp_hash: "hash",
            otp_salt: "salt",
            expires_at: new Date(Date.now() + 600000),
            attempts: 5,
            client_token: "token",
            flow_key: "login:user:U1001",
            purpose: "login",
            recipient: "test@example.com",
          }];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(true),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.message).toBe("Too many attempts. Please request a new OTP.");
  });

  it("returns 400 for wrong OTP code", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "login:user:U1001",
              purpose: "login",
              recipient: "test@example.com",
            }];
          }
          // UPDATE attempts
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(false),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "wrongcode" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Incorrect OTP. Please try again.");
  });

  // ── Success: login flow ──────────────────────────────────────────────

  it("returns 200 for successful login verification", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "login:user:U1001",
              purpose: "login",
              recipient: "test@example.com",
            }];
          }
          // Pre-fix the account query was a tagged template; keep the
          // branch so this test passes with either implementation.
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("session_version")) {
            return [{ session_version: 0 }];
          }
          return [];
        },
        {
          begin: vi.fn(),
          on: vi.fn(),
          end: vi.fn(),
          // Post-fix the account session_version lookup goes through
          // pool.unsafe (hardcoded table variant + $1 binding).
          unsafe: vi.fn(async () => [{ session_version: 0 }]),
        }
      ),
    }));

    const createSessionPayload = vi.fn().mockReturnValue({ subject_id: "U1001", role: "user" });
    const createSessionCookie = vi.fn().mockReturnValue("fp_session=signed.value.abc123; Path=/; HttpOnly; Secure; SameSite=Lax");

    vi.doMock("@/lib/session", () => ({
      createSessionPayload,
      createSessionCookie,
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456", role: "user" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.message).toBe("Authentication successful");
    expect(json.role).toBe("user");
    expect(json.redirect).toBe("/dashboard");
    expect(createSessionPayload).toHaveBeenCalledWith("U1001", "user", 0);

    // Session cookie set
    const setCookies = res.headers.get("Set-Cookie");
    expect(setCookies).toContain("fp_session=");
    expect(setCookies).toContain("fp_flow="); // flow cookie cleared
    // Bundle (b): the clear must match the issuer's cookie identity —
    // RFC 6265 §5.2.3: name + domain + PATH. All 4 fp_flow issuers set
    // Path=/api/auth; a Path=/ clear targets a different cookie, so the
    // dead flow token lingers until expiry (≤10 min post-verify).
    expect(setCookies).toContain("fp_flow=; Path=/api/auth");
  });

  // ── Success: register flow ───────────────────────────────────────────

  it("returns 200 for successful register flow verification", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "register",
              purpose: "register",
              recipient: "newuser@example.com",
            }];
          }
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("session_version")) {
            // Register user lookup (SELECT list also contains
            // "session_version"). The account session_version query now
            // goes through pool.unsafe (hardcoded table variant), not the
            // tagged template.
            return [{ user_id: "U1001", session_version: 0 }];
          }
          return [];
        },
        {
          begin: vi.fn(),
          on: vi.fn(),
          end: vi.fn(),
          unsafe: vi.fn(async () => [{ session_version: 0 }]),
        }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn().mockReturnValue({}),
      createSessionCookie: vi.fn().mockReturnValue("fp_session=signed.value; Path=/; HttpOnly"),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.role).toBe("user");
  });

  // Regression (FU2-e): the register-branch user lookup used
  // "ORDER BY created_at DESC NULLS LAST" against users — a column that does
  // not exist (DB.md:44: users = user_id, username, password, email,
  // session_version; created_at exists only on orders/otp_verifications), so
  // every register verification 500'd ("column \"created_at\" does not
  // exist"). Fix: deterministic "ORDER BY user_id DESC" — email is NOT
  // unique (DB.md:44, until the FU3 UNIQUE decision) so duplicate rows are
  // possible; under max-scan allocation a higher U#### ≈ newer, which
  // approximates the original recency intent. NULLS LAST was moot (the PK
  // is never null).
  it("register-flow user lookup does not reference the phantom created_at column (FU2-e)", async () => {
    const poolCalls: string[] = [];

    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          poolCalls.push(strings.join("?"));
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "register",
              purpose: "register",
              recipient: "newuser@example.com",
            }];
          }
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("FROM users")) {
            return [{ user_id: "U1006", session_version: 0 }];
          }
          return [];
        },
        {
          begin: vi.fn(),
          on: vi.fn(),
          end: vi.fn(),
          unsafe: vi.fn(async () => [{ session_version: 0 }]),
        }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn().mockReturnValue({}),
      createSessionCookie: vi.fn().mockReturnValue("fp_session=signed.value; Path=/; HttpOnly"),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(200);

    const userLookup = poolCalls.find((s) => s.includes("FROM users"));
    expect(userLookup).toBeTruthy();
    // The users table has NO created_at column (DB.md:44) — referencing it
    // is a deterministic 500 on every register verification.
    expect(userLookup).not.toContain("created_at");
    // Deterministic selection under duplicate emails (DB.md:44): order by
    // the PK, which under max-scan allocation approximates recency.
    expect(userLookup).toContain("ORDER BY user_id DESC");
  });

  // ── Role mismatch ────────────────────────────────────────────────────

  it("returns 403 for role mismatch (request user, flow admin)", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "login:admin:A1001",
              purpose: "login",
              recipient: "admin@example.com",
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    // Requesting "user" role but flow_key says "admin"
    const req = makeVerifyRequest({ otp: "123456", role: "user" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.message).toBe("Forbidden: role mismatch");
  });

  // ── Account not found ────────────────────────────────────────────────

  it("returns 404 when register flow user not found by email", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "register",
              purpose: "register",
              recipient: "ghost@example.com",
            }];
          }
          // User lookup returns empty
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.message).toBe("Account not found. Please register again.");
  });

  it("returns 404 when account deleted after OTP created", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("otp_verifications")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "login:user:U9999",
              purpose: "login",
              recipient: "deleted@example.com",
            }];
          }
          // Session version lookup returns empty (account deleted) — via
          // the tagged template (pre-fix shape) or pool.unsafe (post-fix).
          return [];
        },
        {
          begin: vi.fn(),
          on: vi.fn(),
          end: vi.fn(),
          unsafe: vi.fn(async () => []),
        }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456", role: "user" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.message).toBe("Account not found.");
  });

  // ── SQL binding regression (FU2-c) ─────────────────────────────────────

  it("binds the account session_version lookup via pool.unsafe (user variant)", async () => {
    const unsafeCalls: Array<{ query: string; params: unknown[] }> = [];

    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("otp_verifications")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "login:user:U1001",
              purpose: "login",
              recipient: "test@example.com",
            }];
          }
          return [];
        },
        {
          begin: vi.fn(),
          on: vi.fn(),
          end: vi.fn(),
          unsafe: vi.fn(async (query: string, params?: unknown[]) => {
            unsafeCalls.push({ query, params: Array.isArray(params) ? params : [] });
            return [{ session_version: 0 }];
          }),
        }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn().mockReturnValue({}),
      createSessionCookie: vi.fn().mockReturnValue("fp_session=signed.value; Path=/; HttpOnly"),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456", role: "user" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(200);

    // Regression guard: postgres.js tagged templates bind interpolated
    // strings as $n parameter VALUES (node_modules/postgres/src/build.js
    // part()→value()), so interpolating the table/column name through the
    // template produced "SELECT session_version FROM $1 WHERE $2 = $3"
    // → syntax error → catch → 500. The fix uses hardcoded variants via
    // pool.unsafe with subjectId bound as $1 (FIX2 precedent:
    // users/me/patch). Names are server-derived literals — no injection.
    expect(unsafeCalls).toHaveLength(1);
    expect(unsafeCalls[0].query).toBe(
      "SELECT session_version FROM users WHERE user_id = $1"
    );
    expect(unsafeCalls[0].params).toEqual(["U1001"]);
  });

  it("binds the account session_version lookup via pool.unsafe (admin variant)", async () => {
    const unsafeCalls: Array<{ query: string; params: unknown[] }> = [];

    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("otp_verifications")) {
            return [{
              id: 1,
              otp_hash: "correct-hash",
              otp_salt: "salt",
              expires_at: new Date(Date.now() + 600000),
              attempts: 0,
              client_token: "token",
              flow_key: "login:admin:A1001",
              purpose: "login",
              recipient: "admin@example.com",
            }];
          }
          return [];
        },
        {
          begin: vi.fn(),
          on: vi.fn(),
          end: vi.fn(),
          unsafe: vi.fn(async (query: string, params?: unknown[]) => {
            unsafeCalls.push({ query, params: Array.isArray(params) ? params : [] });
            return [{ session_version: 0 }];
          }),
        }
      ),
    }));

    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn().mockReturnValue({}),
      createSessionCookie: vi.fn().mockReturnValue("fp_session=signed.value; Path=/; HttpOnly"),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn().mockReturnValue(true),
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    const req = makeVerifyRequest({ otp: "123456", role: "admin" }, await signedFlow("token"));
    const res = await POST(req);

    expect(res.status).toBe(200);

    expect(unsafeCalls).toHaveLength(1);
    expect(unsafeCalls[0].query).toBe(
      "SELECT session_version FROM admins WHERE admin_id = $1"
    );
    expect(unsafeCalls[0].params).toEqual(["A1001"]);
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    vi.doMock("@/db", () => ({ default: mockPoolReturns([]) }));
    vi.doMock("@/lib/session", () => ({
      createSessionPayload: vi.fn(),
      createSessionCookie: vi.fn(),
    }));
    vi.doMock("@/lib/otp", () => ({
      verifyOtpCode: vi.fn(),
      isOtpExpired: vi.fn(),
      hasAttemptsExceeded: vi.fn(),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/verify-otp/route");

    // FU1: a malformed body makes req.json() reject with SyntaxError (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});





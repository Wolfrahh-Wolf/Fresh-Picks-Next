/**
 * Unit tests for session management — HMAC-SHA256 signed cookies.
 *
 * Tests:
 * - Session payload creation
 * - Cookie signing and verification
 * - Signature tamper detection
 * - Expiry detection
 * - Missing cookie handling
 * - Cookie creation and clearing
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  createSessionPayload,
  createSessionCookie,
  clearSessionCookie,
  parseSession,
} from "@/lib/session";

// Set up test secret
const TEST_SECRET = "a".repeat(64); // 64 hex chars = 32 bytes

// Override env for tests
const originalSecret = process.env.SESSION_HMAC_SECRET;
const originalTtl = process.env.SESSION_TTL_HOURS;

beforeEach(() => {
  process.env.SESSION_HMAC_SECRET = TEST_SECRET;
  process.env.SESSION_TTL_HOURS = "1"; // 1 hour for faster expiry tests
});

afterEach(() => {
  process.env.SESSION_HMAC_SECRET = originalSecret;
  process.env.SESSION_TTL_HOURS = originalTtl;
});

describe("session creation", () => {
  it("should create a session payload with correct fields", () => {
    const payload = createSessionPayload("U1001", "user", 0);
    expect(payload.subject_id).toBe("U1001");
    expect(payload.role).toBe("user");
    expect(payload.session_version).toBe(0);
    expect(payload.exp).toBeDefined();
    // Expiry should be ~1 hour from now (SESSION_TTL_HOURS=1)
    const expDate = new Date(payload.exp);
    const now = new Date();
    const diffMinutes = (expDate.getTime() - now.getTime()) / (1000 * 60);
    expect(diffMinutes).toBeGreaterThan(55);
    expect(diffMinutes).toBeLessThanOrEqual(65);
  });

  it("should create admin session payload", () => {
    const payload = createSessionPayload("A1001", "admin", 1);
    expect(payload.role).toBe("admin");
    expect(payload.session_version).toBe(1);
  });
});

describe("session signing and verification", () => {
  it("should sign and parse a session cookie", async () => {
    const payload = createSessionPayload("U1001", "user", 0);
    const cookie = await createSessionCookie(payload);
    // Cookie format: fp_session=<signed_value>; Path=/; ...
    expect(cookie).toContain("fp_session=");
    expect(cookie).toContain("."); // signature separator
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("should parse a valid session", async () => {
    const payload = createSessionPayload("U1001", "user", 0);
    const cookie = await createSessionCookie(payload);
    // Extract the signed value
    const match = cookie.match(/fp_session=([^;]+)/);
    expect(match).toBeTruthy();
    const signedValue = match![1];

    const result = await parseSession(signedValue);
    expect(result.valid).toBe(true);
    expect(result.payload?.subject_id).toBe("U1001");
    expect(result.payload?.role).toBe("user");
    expect(result.payload?.session_version).toBe(0);
  });

  it("should reject tampered signature", async () => {
    const payload = createSessionPayload("U1001", "user", 0);
    const cookie = await createSessionCookie(payload);
    const match = cookie.match(/fp_session=([^;]+)/);
    expect(match).toBeTruthy();

    // Tamper with the payload
    const tampered = match![1] + "0";
    const result = await parseSession(tampered);
    expect(result.valid).toBe(false);
    expect(result.reason).toBeDefined();
  });

  it("should reject wrong secret", async () => {
    const payload = createSessionPayload("U1001", "user", 0);
    const cookie = await createSessionCookie(payload);
    const match = cookie.match(/fp_session=([^;]+)/);
    expect(match).toBeTruthy();

    // Parse with a different secret
    process.env.SESSION_HMAC_SECRET = "b".repeat(64);
    const result = await parseSession(match![1]);
    expect(result.valid).toBe(false);
  });

  it("should reject malformed cookie", async () => {
    expect((await parseSession("not-a-valid-cookie")).valid).toBe(false);
    expect((await parseSession("")).valid).toBe(false);
    expect((await parseSession(null as unknown as string)).valid).toBe(false);
    expect((await parseSession(undefined as unknown as string)).valid).toBe(false);
  });
});

describe("session expiry", () => {
  it("should reject expired session", async () => {
    // Manually create a payload with expired expiry
    const expiredPayload = {
      subject_id: "U1001",
      role: "user" as const,
      session_version: 0,
      exp: new Date(Date.now() - 60000).toISOString(), // 1 min ago
    };
    const cookie = await createSessionCookie(expiredPayload);
    const match = cookie.match(/fp_session=([^;]+)/);
    expect(match).toBeTruthy();
    const result = await parseSession(match![1]);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("invalid signature or payload");
  });
});

describe("session cookie clearing", () => {
  it("should produce a clear-cookie header", () => {
    const cookie = clearSessionCookie();
    expect(cookie).toContain("fp_session=");
    expect(cookie).toContain("Max-Age=0");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
  });
});

/**
 * Unit tests for POST /api/auth/reset/request
 *
 * FU1: a malformed JSON body must return 400 with the generic error envelope
 * (previously the uncaught SyntaxError from req.json() fell through to 500).
 *
 * FU3 commit 4 (D6): the reset token is 24 random bytes (48 hex) — kept for
 * URL length/entropy. F4 (FU-backlog): hash-only storage — full_key =
 * hex(SHA-256(rawToken)), client_token = 48-char hash-prefix placeholder;
 * the raw token exists ONLY in the emailed reset URL. Anti-enumeration
 * "always 200" behavior pinned as a regression guard.
 */

import crypto from "crypto";
import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

// F4: shared sendEmail mock so the storage test can capture the emailed
// reset URL (the only place the raw token is allowed to appear).
const sendEmailMock = vi.hoisted(() => vi.fn().mockResolvedValue({ success: true }));

describe("POST /api/auth/reset/request", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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
    vi.doMock("@/lib/mailer", () => ({
      sendEmail: sendEmailMock,
    }));
    vi.doMock("@/lib/email-templates", () => ({
      passwordResetTemplate: vi.fn().mockReturnValue("<p>reset</p>"),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/reset/request/route");

    // FU1: a malformed body makes req.json() reject with SyntaxError (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      nextUrl: { pathname: "/api/auth/reset/request" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });

  // ── F4: hash-only storage — raw token lives only in the URL ───────────

  it("stores hash-only (full_key = SHA-256 hash, client_token = 48-char prefix) and keeps the raw token in the URL only", async () => {
    sendEmailMock.mockClear();
    const insertParams: unknown[][] = [];
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ...vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("users")) {
            return [{ user_id: "U1001", full_name: "Test User" }];
          }
          if (strings[0]?.includes("INSERT") && strings[0]?.includes("otp_verifications")) {
            insertParams.push(vals);
            return [];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn(),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));
    vi.doMock("@/lib/mailer", () => ({
      sendEmail: sendEmailMock,
    }));
    vi.doMock("@/lib/email-templates", () => ({
      passwordResetTemplate: "<p>{{ full_name or 'Customer' }} — {{ reset_url }}</p>",
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/reset/request/route");

    const req = {
      json: vi.fn().mockResolvedValue({ email: "user@example.com" }),
      nextUrl: { pathname: "/api/auth/reset/request" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.message).toBe("If your email is registered, a password reset link has been sent.");

    // F4: the raw token exists ONLY in the emailed reset URL — and the URL
    // token stays 24 bytes / 48 hex (FU3 commit 4 (D6) length unchanged).
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    const urlMatch = html.match(/[?&]token=([0-9a-f]{48})/);
    expect(urlMatch).not.toBeNull();
    const urlToken = urlMatch![1];

    // Stored values are hash-bound: full_key = hex(SHA-256(rawToken)),
    // client_token = the 48-char prefix of that hash, otp_hash = the hash.
    const expectedHash = crypto
      .createHash("sha256")
      .update(urlToken)
      .digest("hex");

    expect(insertParams.length).toBe(1);
    const params = insertParams[0];
    // INSERT binding order: client_token, full_key, otp_hash, recipient,
    // expires_at (flow_key/purpose/otp_salt/attempts are inline SQL literals).
    const [clientToken, fullKey, otpHash] = params as [string, string, string];
    expect(fullKey).toMatch(/^[0-9a-f]{64}$/); // 64-hex SHA-256 ≤ varchar(200)
    expect(fullKey).not.toContain(":"); // disjoint from "<clientToken>:<flowKey>" namespaces
    expect(clientToken).toMatch(/^[0-9a-f]{48}$/); // fits varchar(48), unguessable
    expect(clientToken.length).toBe(48);
    expect(clientToken).toBe(expectedHash.slice(0, 48));
    expect(fullKey).toBe(expectedHash);
    expect(otpHash).toBe(expectedHash);
    // The raw token is absent from every stored value.
    expect(params).not.toContain(urlToken);
  });

  it("returns 200 with the anti-enumeration message for an unknown email (regression guard)", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return []; // no user with this email
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn(),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));
    vi.doMock("@/lib/mailer", () => ({
      sendEmail: sendEmailMock,
    }));
    vi.doMock("@/lib/email-templates", () => ({
      passwordResetTemplate: "<p>reset</p>",
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/reset/request/route");

    const req = {
      json: vi.fn().mockResolvedValue({ email: "nobody@example.com" }),
      nextUrl: { pathname: "/api/auth/reset/request" },
    } as unknown as NextRequest;
    const res = await POST(req);

    // Anti-enumeration: unknown email → identical 200 envelope, no 404/400.
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.message).toBe("If your email is registered, a password reset link has been sent.");
  });
});
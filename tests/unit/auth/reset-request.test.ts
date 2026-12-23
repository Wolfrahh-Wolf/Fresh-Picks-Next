/**
 * Unit tests for POST /api/auth/reset/request
 *
 * FU1: a malformed JSON body must return 400 with the generic error envelope
 * (previously the uncaught SyntaxError from req.json() fell through to 500).
 *
 * FU3 commit 4 (D6): the stored token must be 48 hex chars (24 bytes) so it
 * fits otp_verifications.client_token varchar(48); anti-enumeration
 * "always 200" behavior pinned as a regression guard.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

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
      sendEmail: vi.fn().mockResolvedValue({ success: true }),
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

  // ── FU3 commit 4 (D6): token fits client_token varchar(48) ────────────

  it("stores a 48-hex-char token that fits client_token varchar(48)", async () => {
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
      sendEmail: vi.fn().mockResolvedValue({ success: true }),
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

    // FU3 commit 4 (D6): rawToken is inserted as client_token (varchar(48))
    // AND full_key. 24 random bytes → exactly 48 hex chars; randomBytes(32)
    // produced 64 hex chars and caused a guaranteed insert failure (500).
    expect(insertParams.length).toBe(1);
    const params = insertParams[0];
    const clientToken = params[0] as string;
    expect(clientToken).toMatch(/^[0-9a-f]{48}$/);
    expect(clientToken.length).toBe(48); // fits varchar(48)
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
      sendEmail: vi.fn().mockResolvedValue({ success: true }),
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
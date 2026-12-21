/**
 * Unit tests for POST /api/auth/password-reset/request
 *
 * FU1: a malformed JSON body must return 400 with the generic error envelope
 * (previously the uncaught SyntaxError from req.json() fell through to 500).
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

describe("POST /api/auth/password-reset/request", () => {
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
    vi.doMock("@/lib/rate-limit", () => ({
      passwordResetRateLimit: vi.fn().mockResolvedValue({ temporary: false }),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpPasswordResetEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/password-reset/request/route");

    // FU1: a malformed body makes req.json() reject with SyntaxError (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      nextUrl: { pathname: "/api/auth/password-reset/request" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});
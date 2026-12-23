/**
 * Unit tests for POST /api/auth/reset/confirm
 *
 * FU1: a malformed JSON body must return 400 with the generic error envelope
 * (previously the uncaught SyntaxError from req.json() fell through to 500).
 */

import crypto from "crypto";
import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

// FU3 commit 2a: spy on the mandatory session-version cache-invalidation
// hook (delSessionVersionKey) so success-path tests can pin the DEL call.
const delVersionKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session-version", () => ({
  delSessionVersionKey: delVersionKey,
}));

describe("POST /api/auth/reset/confirm", () => {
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
    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("hashed"),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/reset/confirm/route");

    // FU1: a malformed body makes req.json() reject with SyntaxError (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      nextUrl: { pathname: "/api/auth/reset/confirm" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });

  // ── FU3 commit 2a: session_version bump cache-invalidation hook ─────────

  it("resets the password, bumps session_version, and DELs the cached key", async () => {
    delVersionKey.mockClear();

    const rawToken = "reset-token-abc";
    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");

    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          const sql = strings[0] ?? "";
          if (sql.includes("SELECT recipient")) {
            return [{ recipient: "test@example.com" }];
          }
          if (sql.includes("SELECT id, otp_hash, expires_at")) {
            return [
              {
                id: 1,
                otp_hash: tokenHash,
                expires_at: new Date(Date.now() + 600000),
              },
            ];
          }
          if (sql.includes("SELECT user_id, session_version FROM users")) {
            return [{ user_id: "U1001", session_version: 0 }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("hashed"),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/reset/confirm/route");

    const req = {
      json: vi.fn().mockResolvedValue({
        token: rawToken,
        new_password: "NewPass1!",
      }),
      nextUrl: { pathname: "/api/auth/reset/confirm" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.message).toBe("Password reset successful");
    // § B2 mandatory hook: DEL directly after the bump UPDATE.
    expect(delVersionKey).toHaveBeenCalledWith("users", "U1001");
  });
});
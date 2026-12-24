/**
 * Unit tests for POST /api/auth/reset/confirm
 *
 * FU1: a malformed JSON body must return 400 with the generic error envelope
 * (previously the uncaught SyntaxError from req.json() fell through to 500).
 *
 * F4 (FU-backlog): the lookup is hash-bound — full_key binds the token's
 * SHA-256 hash, never the raw token (a raw binding finds no row → 400).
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
  //    F4: the mock is keyed by hash — it returns the OTP row ONLY when the
  //    lookup binds the token's SHA-256 hash (a raw-token binding finds
  //    nothing → the route answers 400 "Invalid or expired reset token").

  it("resets the password, bumps session_version, and DELs the cached key", async () => {
    delVersionKey.mockClear();

    const rawToken = "reset-token-abc";
    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");

    let lookupBound: unknown;
    const deleteIds: number[] = [];
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ...vals: unknown[]) {
          const sql = strings[0] ?? "";
          if (sql.includes("SELECT id, otp_hash, expires_at, recipient")) {
            lookupBound = vals[0];
            if (vals[0] === tokenHash) {
              return [
                {
                  id: 1,
                  otp_hash: tokenHash,
                  expires_at: new Date(Date.now() + 600000),
                  recipient: "test@example.com",
                },
              ];
            }
            return [];
          }
          if (sql.includes("SELECT user_id, session_version FROM users")) {
            return [{ user_id: "U1001", session_version: 0 }];
          }
          if (sql.includes("DELETE FROM otp_verifications")) {
            deleteIds.push(vals[0] as number);
            return [];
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
    // F4: the lookup binds the hash, never the raw token.
    expect(lookupBound).toBe(tokenHash);
    expect(lookupBound).not.toBe(rawToken);
    // § B2 mandatory hook: DEL directly after the bump UPDATE.
    expect(delVersionKey).toHaveBeenCalledWith("users", "U1001");
    // F4 single-use: the OTP row is deleted after successful use.
    expect(deleteIds).toEqual([1]);
  });
});
/**
 * Unit tests for PATCH /api/users/me/password
 *
 * FU1: a malformed JSON body must return 400 with the generic error envelope
 * (previously the uncaught SyntaxError from req.json() fell through to 500).
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

const sessionState = vi.hoisted(() => ({
  result: null as {
    valid: boolean;
    payload?: { subject_id: string; session_version: number };
  } | null,
}));

vi.mock("@/lib/session", () => ({
  getSessionFromRequest: vi.fn(async () => sessionState.result),
}));

function makePool() {
  return Object.assign(
    async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) { return []; },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

describe("PATCH /api/users/me/password", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionState.result = null;
  });

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "user-123", session_version: 0 },
    };
    vi.doMock("@/db", () => ({ default: makePool() }));
    vi.doMock("@/lib/auth", () => ({
      verifyPassword: vi.fn().mockResolvedValue(true),
      hashPassword: vi.fn().mockResolvedValue("hashed"),
    }));
    vi.doMock("@/lib/otp", () => ({
      isOtpExpired: vi.fn().mockReturnValue(false),
      hasAttemptsExceeded: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { PATCH } = await import("@/app/api/users/me/password/route");

    // FU1: session passes so the handler reaches the body parse; req.json()
    // then rejects with SyntaxError for a malformed body (as NextRequest does
    // for "{invalid"). The handler must answer 400 with the generic envelope
    // instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
    } as unknown as NextRequest;
    const res = await PATCH(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});
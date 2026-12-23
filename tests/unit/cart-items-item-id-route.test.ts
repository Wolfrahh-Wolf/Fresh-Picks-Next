/**
 * Unit tests for PATCH /api/cart/items/[item_id]
 *
 * FU1: a malformed JSON body must return 400 with the generic error envelope
 * (previously the uncaught SyntaxError from req.json() fell through to 500).
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

// The route reads the session via next/headers cookies() (Next 16 async API),
// which throws outside a request scope — mock it and feed the token under
// test through a mutable holder (same pattern as cart-items-route.test.ts).
const cookieToken = vi.hoisted(() => ({ value: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "fp_session" && cookieToken.value !== undefined
        ? { value: cookieToken.value }
        : undefined,
  })),
}));

// FU3 commit 2b: the shared validateSession() calls isSessionPayloadCurrent
// after parseSession; a false verdict (stale session_version) must 401 for
// BOTH PATCH and DELETE before any cart/business logic.
const versionState = vi.hoisted(() => ({ current: true }));

vi.mock("@/lib/session-version", () => ({
  isSessionPayloadCurrent: vi.fn(async () => versionState.current),
}));

describe("PATCH /api/cart/items/[item_id]", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cookieToken.value = undefined;
    versionState.current = true;
  });

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        updateItemQty: vi.fn().mockResolvedValue(undefined),
      },
    }));

    vi.resetModules();
    const { PATCH } = await import("@/app/api/cart/items/[item_id]/route");

    // FU1: session passes and checkout is not pending so the handler reaches
    // the body parse; req.json() then rejects with SyntaxError for a malformed
    // body (as NextRequest does for "{invalid"). The handler must answer 400
    // with the generic envelope instead of letting the SyntaxError fall
    // through to 500.
    cookieToken.value = "valid.token";
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      nextUrl: { pathname: "/api/cart/items/item-1" },
    } as unknown as NextRequest;
    const res = await PATCH(req, {
      params: Promise.resolve({ item_id: "item-1" }),
    });

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });

  it("returns 401 when the session_version is stale (FU3 commit 2b)", async () => {
    // Cookie passes parseSession but carries a bumped session_version; the
    // shared validateSession() must reject it for PATCH (and DELETE).
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: {
          subject_id: "U1001",
          role: "user",
          session_version: 5,
          exp: "2099-01-01T00:00:00.000Z",
        },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        updateItemQty: vi.fn().mockResolvedValue(undefined),
      },
    }));
    versionState.current = false;

    vi.resetModules();
    const { PATCH } = await import("@/app/api/cart/items/[item_id]/route");

    cookieToken.value = "stale.token";
    const req = {
      json: vi.fn().mockResolvedValue({ qty_g: 500 }),
      nextUrl: { pathname: "/api/cart/items/item-1" },
    } as unknown as NextRequest;
    const res = await PATCH(req, {
      params: Promise.resolve({ item_id: "item-1" }),
    });

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Session expired. Please log in again.");
  });
});
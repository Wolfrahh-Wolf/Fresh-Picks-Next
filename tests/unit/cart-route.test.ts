/**
 * Unit tests for GET /api/cart
 *
 * FU3 commit 2b coverage:
 * - Missing session cookie → 401 "Unauthorized"
 * - Invalid session → 401 "Unauthorized"
 * - Stale session_version → 401 "Session expired. Please log in again."
 *   (rejected before any cart fetch)
 * - Current session_version → 200 with the cart payload
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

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

// FU3 commit 2b: version verdict for the route's post-parseSession check.
const versionState = vi.hoisted(() => ({ current: true }));

vi.mock("@/lib/session-version", () => ({
  isSessionPayloadCurrent: vi.fn(async () => versionState.current),
}));

// Cart service stub — hoisted so the stale-version test can assert that
// getCartItems was never reached.
const cartState = vi.hoisted(() => ({
  getCartItems: vi.fn(async () => ({
    status: "SUCCESS" as string,
    total: 0,
    items: [] as Array<Record<string, unknown>>,
    freebie: { eligible: false },
  })),
}));

const CART_RESULT = {
  status: "SUCCESS",
  total: 250,
  items: [{ veg_id: "V1001", qty_g: 500 }],
  freebie: { eligible: false },
};

function validSession() {
  return {
    valid: true,
    payload: {
      subject_id: "U1001",
      role: "user",
      session_version: 5,
      exp: "2099-01-01T00:00:00.000Z",
    },
  };
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  process.env.SESSION_HMAC_SECRET = "a".repeat(64);
  versionState.current = true;
  cartState.getCartItems.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  cookieToken.value = undefined;
});

describe("GET /api/cart", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("returns 401 when no session cookie", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({ valid: false }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: { getCartItems: cartState.getCartItems },
    }));
    cookieToken.value = undefined;

    vi.resetModules();
    const { GET } = await import("@/app/api/cart/route");

    const res = await GET();

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Unauthorized");
  });

  it("returns 401 for invalid session", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: false,
        reason: "expired",
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: { getCartItems: cartState.getCartItems },
    }));
    cookieToken.value = "expired.token";

    vi.resetModules();
    const { GET } = await import("@/app/api/cart/route");

    const res = await GET();

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Unauthorized");
  });

  it("returns 401 when the session_version is stale (FU3 commit 2b)", async () => {
    // Cookie passes parseSession but carries a bumped session_version.
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockResolvedValue(validSession()),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: { getCartItems: cartState.getCartItems },
    }));
    versionState.current = false;
    cookieToken.value = "stale.token";

    vi.resetModules();
    const { GET } = await import("@/app/api/cart/route");

    const res = await GET();

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Session expired. Please log in again.");
    // Rejected before any business logic — the cart was never fetched.
    expect(cartState.getCartItems).not.toHaveBeenCalled();
  });

  // ── Success ───────────────────────────────────────────────────────────

  it("returns 200 with the cart payload when the session_version is current", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockResolvedValue(validSession()),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: { getCartItems: cartState.getCartItems },
    }));
    versionState.current = true;
    cookieToken.value = "valid.token";
    cartState.getCartItems.mockResolvedValueOnce(CART_RESULT);

    vi.resetModules();
    const { GET } = await import("@/app/api/cart/route");

    const res = await GET();

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.total).toBe(250);
    expect(json.items).toEqual([{ veg_id: "V1001", qty_g: 500 }]);
    expect(cartState.getCartItems).toHaveBeenCalledWith("U1001");
  });
});
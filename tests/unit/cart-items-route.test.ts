/**
 * Unit tests for POST /api/cart/items
 *
 * Covers:
 * - Missing session → 401
 * - Invalid session → 401
 * - Checkout pending → 409
 * - Missing veg_id → 400
 * - Invalid qty_g → 400
 * - Success → 200
 * - Product not found → 404
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

// The route reads the session via next/headers cookies() (Next 16 async API),
// which throws outside a request scope — mock it and feed the token under
// test through a mutable holder set by makeCartRequest.
const cookieToken = vi.hoisted(() => ({ value: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "fp_session" && cookieToken.value !== undefined
        ? { value: cookieToken.value }
        : undefined,
  })),
}));

// FU3 commit 2b: the route calls isSessionPayloadCurrent(payload) right after
// parseSession; a false verdict (stale session_version) must 401 before any
// cart/business logic. The static mock keeps the real module (and its Redis/DB
// connections) out of the unit test entirely.
const versionState = vi.hoisted(() => ({ current: true }));

vi.mock("@/lib/session-version", () => ({
  isSessionPayloadCurrent: vi.fn(async () => versionState.current),
}));

function makeCartRequest(
  body: Record<string, unknown>,
  sessionToken: string | undefined
) {
  cookieToken.value = sessionToken;
  return {
    json: vi.fn().mockResolvedValue(body),
    headers: new Map(),
    cookies: vi.fn().mockReturnValue({
      get: vi.fn().mockReturnValue(sessionToken ? { value: sessionToken } : undefined),
    }),
    nextUrl: { pathname: "/api/cart/items" },
  } as unknown as NextRequest;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "development");
  process.env.SESSION_HMAC_SECRET = "a".repeat(64);
  versionState.current = true;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /api/cart/items", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("returns 401 when no session cookie", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({ valid: false }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V1001", qty_g: 500 }, undefined);
    const res = await POST(req);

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
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V1001", qty_g: 500 }, "expired.token");
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Unauthorized");
  });

  it("returns 401 when the session_version is stale (FU3 commit 2b)", async () => {
    // Cookie passes parseSession but carries a bumped session_version.
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockResolvedValue({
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
        upsertItem: vi.fn(),
      },
    }));
    versionState.current = false;

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V1001", qty_g: 500 }, "stale.token");
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Session expired. Please log in again.");
  });

  // ── Checkout pending ─────────────────────────────────────────────────

  it("returns 409 when checkout is pending", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(true),
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V1001", qty_g: 500 }, "valid.token");
    const res = await POST(req);

    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.message).toBe("Cart locked: checkout in progress");
  });

  // ── Body validation ──────────────────────────────────────────────────

  it("returns 400 when veg_id is missing", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ qty_g: 500 }, "valid.token");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("veg_id is required");
  });

  it("returns 400 when veg_id is empty", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "", qty_g: 500 }, "valid.token");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("veg_id is required");
  });

  it("returns 400 when qty_g is not an integer", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V1001", qty_g: 1.5 }, "valid.token");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("qty_g must be a positive integer");
  });

  it("returns 400 when qty_g is zero", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V1001", qty_g: 0 }, "valid.token");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("qty_g must be a positive integer");
  });

  it("returns 400 when qty_g is negative", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V1001", qty_g: -100 }, "valid.token");
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("qty_g must be a positive integer");
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("returns 200 on successful add", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn().mockResolvedValue(undefined),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V1001", qty_g: 500 }, "valid.token");
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.message).toBe("Item added to cart");
  });

  // ── Product not found ────────────────────────────────────────────────

  it("returns 404 when product does not exist", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      default: {
        isCheckoutPending: vi.fn().mockResolvedValue(false),
        upsertItem: vi.fn().mockRejectedValue(new Error("Product not found: V9999")),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    const req = makeCartRequest({ veg_id: "V9999", qty_g: 500 }, "valid.token");
    const res = await POST(req);

    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.message).toBe("Product not found: V9999");
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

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
        upsertItem: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/cart/items/route");

    // FU1: session passes so the handler reaches the body parse; req.json()
    // then rejects with SyntaxError for a malformed body (as NextRequest does
    // for "{invalid"). The handler must answer 400 with the generic envelope
    // instead of letting the SyntaxError fall through to 500.
    cookieToken.value = "valid.token";
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      headers: new Map(),
      cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue({ value: "valid.token" }) }),
      nextUrl: { pathname: "/api/cart/items" },
    } as unknown as NextRequest;
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});


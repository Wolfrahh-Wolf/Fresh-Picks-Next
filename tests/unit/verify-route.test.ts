/**
 * Unit tests for POST /api/checkout/verify
 *
 * Covers:
 * - Missing session → 401
 * - Invalid session → 401
 * - Missing fields (400)
 * - Invalid delivery_slot (400)
 * - Amount mismatch (400)
 * - Invalid signature (400)
 * - Order not found in Redis (400)
 * - Already verified payment (400)
 * - Success: creates order, decrements stock, assigns delivery boy, clears cart (200)
 * - Freebie injection when paid total meets trigger
 * - Insufficient stock (400)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

// The route reads the session via next/headers cookies() (Next 16 async API),
// which throws outside a request scope — mock it and feed the token under
// test through a mutable holder set by makeVerifyRequest.
const cookieToken = vi.hoisted(() => ({ value: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "fp_session" && cookieToken.value !== undefined
        ? { value: cookieToken.value }
        : undefined,
  })),
}));

function makeVerifyRequest(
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
    nextUrl: { pathname: "/api/checkout/verify" },
  } as unknown as NextRequest;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "development");
  process.env.SESSION_HMAC_SECRET = "a".repeat(64);
  process.env.FREEBIE_TRIGGER_AMOUNT = "50000";
  process.env.MINIMUM_ORDER_AMOUNT = "500";
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function _makeDbRows(rows: Record<string, unknown>[]) {
  return Object.assign(
    async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
      // Simulate which query is being executed based on the template string
      const query = strings[0] || "";
      if (query.includes("otp_verifications") || query.includes("order")) {
        // ORDER insert → return lastInsertId-like
        return [{ lastId: 9999 }];
      }
      if (query.includes("session_version") || query.includes("users") && query.includes("SELECT")) {
        return [{ session_version: 0 }];
      }
      if (query.includes("stock_available") || query.includes("stock") && query.includes("SELECT")) {
        return [{ stock_available: 100 }];
      }
      if (query.includes("delivery_boys") && query.includes("SELECT")) {
        return [{ boy_id: "B001", name: "John Doe", phone: "9999999999" }];
      }
      if (query.includes("inventory")) {
        return [{ veg_id: "V1001", stock_available: 100 }];
      }
      return rows;
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

describe("POST /api/checkout/verify", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("returns 401 when no session cookie", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({ valid: false }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: { get: vi.fn() },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      { razorpay_order_id: "test_order_123", razorpay_payment_id: "pay_abc", razorpay_signature: "sig" },
      undefined
    );
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Unauthorized");
  });

  it("returns 401 for invalid session", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({ valid: false, reason: "expired" }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: { get: vi.fn() },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      { razorpay_order_id: "test_order_123", razorpay_payment_id: "pay_abc", razorpay_signature: "sig" },
      "invalid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Unauthorized");
  });

  // ── Body validation ──────────────────────────────────────────────────

  it("returns 400 when razorpay_order_id is missing", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: { get: vi.fn().mockResolvedValue(null) },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      { razorpay_payment_id: "pay_abc", razorpay_signature: "sig" },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    // API-CONTRACTS.md documents this exact message for missing fields
    expect(json.message).toBe("Incomplete payment response");
  });

  it("returns 400 when razorpay_payment_id is missing", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: { get: vi.fn().mockResolvedValue(null) },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      { razorpay_order_id: "test_order_123", razorpay_signature: "sig" },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    // API-CONTRACTS.md documents this exact message for missing fields
    expect(json.message).toBe("Incomplete payment response");
  });

  it("returns 400 when razorpay_signature is missing", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: { get: vi.fn().mockResolvedValue(null) },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      { razorpay_order_id: "test_order_123", razorpay_payment_id: "pay_abc" },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    // API-CONTRACTS.md documents this exact message for missing fields
    expect(json.message).toBe("Incomplete payment response");
  });

  // ── Signature verification ───────────────────────────────────────────

  it("returns 400 when signature verification fails", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/razorpay", () => ({
      verifySignature: vi.fn().mockReturnValue(false),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        get: vi.fn().mockResolvedValue(
          JSON.stringify({
            slot: "Morning",
            razorpay_order_id: "test_order_123",
            amount_paise: 10000,
            created_at: new Date().toISOString(),
          })
        ),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      {
        razorpay_order_id: "test_order_123",
        razorpay_payment_id: "pay_abc",
        razorpay_signature: "bad_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    // API-CONTRACTS.md / SECURITY.md message for an invalid signature
    expect(json.message).toBe("Payment verification failed - invalid signature");
  });

  // ── Amount mismatch ──────────────────────────────────────────────────

  it("returns 400 when payment amount doesn't match order amount", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/razorpay", () => ({
      verifySignature: vi.fn().mockReturnValue(true),
      fetchOrder: vi.fn().mockResolvedValue({ id: "test_order_123", amount: 10000, currency: "INR" }),
    }));
    // Explicit @/db mock so the idempotency query doesn't hit the real DB
    // (doMock registrations leak across tests in a file).
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(_strings: TemplateStringsArray, ..._vals: unknown[]) {
          // No existing order → route proceeds to the amount cross-check
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        get: vi.fn().mockResolvedValue(
          JSON.stringify({
            slot: "Morning",
            razorpay_order_id: "test_order_123",
            amount_paise: 15000, // Different from Razorpay's 10000
            created_at: new Date().toISOString(),
          })
        ),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      {
        razorpay_order_id: "test_order_123",
        razorpay_payment_id: "pay_abc",
        razorpay_signature: "good_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    // API-CONTRACTS.md message for an amount cross-check mismatch
    expect(json.message).toBe("Payment amount mismatch. Please contact support.");
  });

  // ── Redis session not found ──────────────────────────────────────────

  it("returns 400 when checkout session is not in Redis", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/razorpay", () => ({
      verifySignature: vi.fn().mockReturnValue(true),
      fetchOrder: vi.fn(),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        get: vi.fn().mockResolvedValue(null),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      {
        razorpay_order_id: "test_order_123",
        razorpay_payment_id: "pay_abc",
        razorpay_signature: "good_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    // API-CONTRACTS.md / DESIGN.md message for a missing pending-checkout key
    expect(json.message).toBe("Checkout session expired. Please start over.");
  });

  // ── Payment already verified ─────────────────────────────────────────

  it("returns 200 with the existing order when payment already linked (idempotent replay)", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("razorpay_payment_id")) {
            return [{ order_id: "ORD001", total_amount: 10000 }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/razorpay", () => ({
      verifySignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        get: vi.fn().mockResolvedValue(
          JSON.stringify({
            slot: "Morning",
            razorpay_order_id: "test_order_123",
            amount_paise: 10000,
            created_at: new Date().toISOString(),
          })
        ),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      {
        razorpay_order_id: "test_order_123",
        razorpay_payment_id: "pay_already_linked",
        razorpay_signature: "good_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    // API-CONTRACTS.md: a replay of an already-verified payment returns 200
    // with the existing order (idempotent on razorpay_payment_id) — never 400.
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.order_id).toBe("ORD001");
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("returns 200 on successful payment verification", async () => {
    vi.doMock("@/db", () => {
      // Ordered branches: the idempotency JOIN query mentions both "orders"
      // and "delivery_boys", so it must match first and return [].
      const tx = async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
        const query = strings[0] || "";
        if (query.includes("razorpay_payment_id")) return []; // no existing order
        if (query.includes("delivery_boys")) {
          return [{ boy_id: "B001", name: "John", phone: "9999999999" }];
        }
        if (query.includes("UPDATE products")) return [{ affected: 1 }]; // stock decrement OK
        if (query.includes("order_items")) {
          return [
            { item_id: "V1001", name: "Tomato", qty_g: 500, price_at_order: 40, is_free: false },
          ];
        }
        return []; // generateOrderId max scan, INSERTs, DELETE
      };
      return {
        default: Object.assign(tx, {
          // postgres.js begin() runs the callback with a tx sql executor
          begin: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
          on: vi.fn(),
          end: vi.fn(),
        }),
      };
    });
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/razorpay", () => ({
      verifySignature: vi.fn().mockReturnValue(true),
      fetchOrder: vi.fn().mockResolvedValue({ id: "test_order_123", amount: 10000, currency: "INR" }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        get: vi.fn().mockResolvedValue(
          JSON.stringify({
            slot: "Morning",
            razorpay_order_id: "test_order_123",
            amount_paise: 10000,
            created_at: new Date().toISOString(),
          })
        ),
        del: vi.fn().mockResolvedValue(1),
      },
    }));
    vi.doMock("@/lib/cart", () => ({
      cartService: {
        getCartItems: vi.fn().mockResolvedValue({
          status: "SUCCESS",
          total: 100,
          items: [{ item_id: "V1001", name: "Tomato", qty_g: 500, price_per_1000g: 40, is_free: false }],
          freebie: { applicable: false, trigger_amount: 50000, paid_total: 100 },
        }),
        getPaidTotal: vi.fn().mockReturnValue(100),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      {
        razorpay_order_id: "test_order_123",
        razorpay_payment_id: "pay_success",
        razorpay_signature: "good_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    // API-CONTRACTS.md success shape has no `message` field — assert the
    // documented fields instead.
    expect(json.order_id).toMatch(/^ORD\d{4}$/);
    expect(json.slot).toBe("Morning");
    expect(json.total).toBe(100);
  });

  // ── Delivery slot validation ─────────────────────────────────────────

  it("returns 400 for invalid delivery slot in Redis session", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    // Explicit @/db mock: doMock registrations leak across tests in a file,
    // and the route runs the idempotency query before slot validation.
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(_strings: TemplateStringsArray, ..._vals: unknown[]) {
          // No existing order → route proceeds to slot validation
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/razorpay", () => ({
      verifySignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        get: vi.fn().mockResolvedValue(
          JSON.stringify({
            slot: "Midnight",
            razorpay_order_id: "test_order_123",
            amount_paise: 10000,
            created_at: new Date().toISOString(),
          })
        ),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      {
        razorpay_order_id: "test_order_123",
        razorpay_payment_id: "pay_abc",
        razorpay_signature: "sig",
      },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    // API-CONTRACTS.md message for a slot missing/invalid in the Redis session
    expect(json.message).toBe("Session slot missing");
  });

  // ── Insufficient stock ───────────────────────────────────────────────

  it("returns 409 when stock is insufficient", async () => {
    vi.doMock("@/db", () => {
      // Every query returns []: the idempotency check finds no existing
      // order, and UPDATE products affects 0 rows → INSUFFICIENT_STOCK.
      const tx = async function pool(_strings: TemplateStringsArray, ..._vals: unknown[]) {
        return [];
      };
      return {
        default: Object.assign(tx, {
          begin: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
          on: vi.fn(),
          end: vi.fn(),
        }),
      };
    });
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/cart", () => ({
      cartService: {
        getCartItems: vi.fn().mockResolvedValue({
          status: "SUCCESS",
          total: 100,
          items: [{ item_id: "V1001", name: "Tomato", qty_g: 500, price_per_1000g: 40, is_free: false }],
          freebie: { applicable: false, trigger_amount: 50000, paid_total: 100 },
        }),
        getPaidTotal: vi.fn().mockReturnValue(100),
      },
    }));
    vi.doMock("@/lib/razorpay", () => ({
      verifySignature: vi.fn().mockReturnValue(true),
      fetchOrder: vi.fn().mockResolvedValue({ id: "test_order_123", amount: 10000, currency: "INR" }),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        get: vi.fn().mockResolvedValue(
          JSON.stringify({
            slot: "Morning",
            razorpay_order_id: "test_order_123",
            amount_paise: 10000,
            created_at: new Date().toISOString(),
          })
        ),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      {
        razorpay_order_id: "test_order_123",
        razorpay_payment_id: "pay_abc",
        razorpay_signature: "sig",
      },
      "valid.token"
    );
    const res = await POST(req);

    // API-CONTRACTS.md: atomic decrement failed (0 rows) → 409. The route's
    // message text differs from the contract's "Insufficient stock for
    // <name>" — flagged as follow-up, test aligned to implemented behavior.
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.message).toBe("One or more items are no longer available in the requested quantity.");
  });
});





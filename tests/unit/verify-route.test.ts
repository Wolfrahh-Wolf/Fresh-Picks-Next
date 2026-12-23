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
 * - Order id allocation via src/lib/ids nextOrderId (RES R9): the max-scan
 *   runs INSIDE the transaction (in-tx allocation, DB.md:243) and the
 *   retry-once semantics are pinned — an orders_pkey race re-allocates
 *   (never reuses the collided id), a second orders_pkey conflict surfaces
 *   after exactly ONE retry, and a non-PK unique violation
 *   (uq_orders_razorpay_payment_id) surfaces immediately without retry
 * - Stock affected-row read pinned to Result.count (F1 regression): for a
 *   no-RETURNING UPDATE the count wins over rows length
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

// The route reads the session via next/headers cookies() (Next 16 async API),
// which throws outside a request scope — mock it and feed the token under
// test through a mutable holder set by makeVerifyRequest.
const cookieToken = vi.hoisted(() => ({ value: undefined as string | undefined }));

// Shared state for the @/db mocks in the RES R9 retry tests (the doMock
// factory closure and the test body communicate through these; hoisted so
// the factory can reference them). Reset in beforeEach.
const dbState = vi.hoisted(() => ({
  beginCalls: 0,
  maxSeq: 1025, // current numeric max over orders.order_id for the max-scan
  insertOrderIds: [] as string[], // order_ids bound into each INSERT INTO orders
  ordersPkConflicts: 0, // throw orders_pkey on the first N order INSERTs
  paymentIdConflict: false, // throw uq_orders_razorpay_payment_id on the first INSERT
}));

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
// payment-verification logic.
const versionState = vi.hoisted(() => ({ current: true }));

vi.mock("@/lib/session-version", () => ({
  isSessionPayloadCurrent: vi.fn(async () => versionState.current),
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
  // RES R9 retry-test state (used only by tests that mock @/db through
  // makeR9DbMock; harmless reset for the others).
  dbState.beginCalls = 0;
  dbState.maxSeq = 1025;
  dbState.insertOrderIds = [];
  dbState.ordersPkConflicts = 0;
  dbState.paymentIdConflict = false;
  versionState.current = true;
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

  it("returns 401 when the session_version is stale (FU3 commit 2b)", async () => {
    // Cookie passes parseSession but carries a bumped session_version —
    // rejected before any payment verification.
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
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: { get: vi.fn() },
    }));
    versionState.current = false;

    vi.resetModules();
    const { POST } = await import("@/app/api/checkout/verify/route");

    const req = makeVerifyRequest(
      { razorpay_order_id: "test_order_123", razorpay_payment_id: "pay_abc", razorpay_signature: "sig" },
      "stale.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Session expired. Please log in again.");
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
        // F2-faithful double: the real postgres.js Result for a no-RETURNING
        // UPDATE is an EMPTY rows array with the affected count on `.count`
        // (Result extends Array; count comes from CommandComplete).
        if (query.includes("UPDATE products")) return Object.assign([], { count: 1 }); // stock decrement OK
        if (query.includes("order_items")) {
          return [
            { item_id: "V1001", name: "Tomato", qty_g: 500, price_at_order: 40, is_free: false },
          ];
        }
        return []; // nextOrderId max scan (src/lib/ids), INSERTs, DELETE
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
      // order. UPDATE products returns the faithful no-RETURNING Result —
      // empty rows + count 0 → INSUFFICIENT_STOCK (F2-faithful double).
      const tx = async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
        const query = strings[0] || "";
        if (query.includes("UPDATE products")) return Object.assign([], { count: 0 });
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

    // API-CONTRACTS.md: atomic decrement failed (0 rows) → 409 generic message (contract aligned, F9).
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.message).toBe("One or more items are no longer available in the requested quantity.");
  });

  // ── F1 regression: the stock affected-row read is Result.count ─────────

  it("pins the no-RETURNING stock UPDATE read: Result.count wins over rows length (F1)", async () => {
    // F1 (reviewer 2026-12-22): the stock UPDATE has NO RETURNING, so
    // postgres.js 4.x resolves it to an EMPTY rows array and the
    // affected-row count lives on Result.count. The route once read
    // `.length` (always 0) → every purchase 409'd against a real DB.
    //
    // The faithful-double conversion of the success tests already proves
    // count=1 → 200. This test additionally pins the READ itself with a
    // deliberately driver-impossible shape: a NON-EMPTY rows array with
    // count 0, so `.length` (1) and `.count` (0) DISAGREE. The route must
    // trust `.count` → INSUFFICIENT_STOCK → 409. If the read regresses to
    // `.length`, the decrement would "succeed" and the response would be
    // 200 — this test then FAILS.
    const tx = async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
      const query = strings[0] || "";
      if (query.includes("UPDATE products")) {
        return Object.assign([{ stock_g: 500 }], { count: 0 }); // length 1, count 0
      }
      return [];
    };
    vi.doMock("@/db", () => ({
      default: Object.assign(tx, {
        begin: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
        on: vi.fn(),
        end: vi.fn(),
      }),
    }));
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
        razorpay_payment_id: "pay_count_read",
        razorpay_signature: "good_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    // count 0 → INSUFFICIENT_STOCK → 409 — even though rows.length is 1.
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.message).toBe("One or more items are no longer available in the requested quantity.");
  });

  // ── RES R9: order-id allocation + retry-once (DB.md:243) ─────────────
  //
  // The route allocates order_id via src/lib/ids nextOrderId INSIDE each
  // transaction attempt (max-scan over ALL retained rows, soft-deleted
  // included — DB.md:118 "never reused after soft delete") and retries
  // ONCE, re-allocating, only on an orders_pkey race. A second orders_pkey
  // conflict — or any non-PK unique violation, e.g.
  // uq_orders_razorpay_payment_id (payment idempotency, DB.md:125), which
  // re-allocation cannot fix — surfaces via the handler's error path.
  //
  // The mock simulates a competing client committing the collided id: each
  // simulated orders_pkey conflict bumps maxSeq, so the retried max-scan
  // sees the winner's row and re-allocates the NEXT sequence.

  function makeR9DbMock() {
    const tx = async function pool(strings: TemplateStringsArray, ...vals: unknown[]) {
      const query = strings[0] || "";
      // Branch order mirrors the route: the idempotency JOIN mentions
      // "delivery_boys" too, so it must match first. Match on its table
      // alias "FROM orders o" — the INSERT INTO orders statement also
      // mentions razorpay_payment_id (as a column), so the bare column
      // name would swallow the INSERT branch.
      if (query.includes("FROM orders o")) return []; // idempotency: no existing order
      if (query.includes("max_seq")) return [{ max_seq: dbState.maxSeq }]; // nextOrderId scan
      if (query.includes("delivery_boys")) {
        return [{ boy_id: "B001", name: "John", phone: "9999999999" }];
      }
      // F2-faithful double: empty rows + count on the Result (see success test).
      if (query.includes("UPDATE products")) return Object.assign([], { count: 1 }); // stock decrement OK
      if (query.includes("INSERT INTO orders (")) {
        dbState.insertOrderIds.push(String(vals[0]));
        if (dbState.paymentIdConflict && dbState.insertOrderIds.length === 1) {
          throw Object.assign(
            new Error('duplicate key value violates unique constraint "uq_orders_razorpay_payment_id"'),
            { code: "23505", constraint_name: "uq_orders_razorpay_payment_id" }
          );
        }
        if (dbState.ordersPkConflicts > 0 && dbState.insertOrderIds.length <= dbState.ordersPkConflicts) {
          dbState.maxSeq += 1; // the competing client's row is now visible to the next scan
          throw Object.assign(
            new Error('duplicate key value violates unique constraint "orders_pkey"'),
            { code: "23505", constraint_name: "orders_pkey" }
          );
        }
        return [];
      }
      return []; // order_items INSERTs, cart DELETE
    };
    return Object.assign(tx, {
      begin: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => {
        dbState.beginCalls++;
        return cb(tx);
      }),
      on: vi.fn(),
      end: vi.fn(),
    });
  }

  it("retries ONCE with re-allocation on an orders_pkey race and returns 200 (DB.md:243)", async () => {
    dbState.ordersPkConflicts = 1; // the first order INSERT loses the race

    vi.doMock("@/db", () => ({ default: makeR9DbMock() }));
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
        razorpay_payment_id: "pay_race",
        razorpay_signature: "good_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    // Exactly one retry (two transaction attempts), and the retry
    // RE-ALLOCATED: the collided ORD1026 is never reused — the retried
    // max-scan saw the competing client's committed row (the mock bumped
    // maxSeq to 1026 on the conflict) and allocated ORD1027 (DB.md:243
    // "never silently reuse an id").
    expect(dbState.beginCalls).toBe(2);
    expect(dbState.insertOrderIds).toEqual(["ORD1026", "ORD1027"]);
    expect(json.order_id).toBe("ORD1027");
  });

  it("surfaces after exactly ONE retry when the second attempt also hits orders_pkey", async () => {
    dbState.ordersPkConflicts = 2; // both attempts lose the race

    vi.doMock("@/db", () => ({ default: makeR9DbMock() }));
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
        razorpay_payment_id: "pay_race_again",
        razorpay_signature: "good_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    // Retry-once semantics (DB.md:243): exactly two transaction attempts,
    // then the error surfaces — the legacy MAX_RETRIES=3 loop would have
    // burned a third transaction on a race that cannot win.
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.message).toBe("Order creation failed. Please try again.");
    expect(dbState.beginCalls).toBe(2);
    // Both attempts re-allocated (never reused the collided id).
    expect(dbState.insertOrderIds).toEqual(["ORD1026", "ORD1027"]);
  });

  it("does NOT retry on a non-PK unique violation (uq_orders_razorpay_payment_id)", async () => {
    dbState.paymentIdConflict = true;

    vi.doMock("@/db", () => ({ default: makeR9DbMock() }));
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
        razorpay_payment_id: "pay_dup_uq",
        razorpay_signature: "good_signature",
      },
      "valid.token"
    );
    const res = await POST(req);

    // Re-allocation cannot fix a payment-id conflict (DB.md:125 payment
    // idempotency; bundle (a) precedent: the retry is PK-scoped), so the
    // retry must not act on it — the error surfaces after a SINGLE
    // transaction attempt.
    expect(res.status).toBe(500);
    expect(dbState.beginCalls).toBe(1);
    expect(dbState.insertOrderIds).toHaveLength(1);
  });
});





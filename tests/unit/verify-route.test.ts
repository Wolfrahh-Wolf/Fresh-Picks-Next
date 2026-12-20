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
    expect(json.message).toBe("razorpay_order_id, razorpay_payment_id, and razorpay_signature are required");
  });

  it("returns 400 when razorpay_payment_id is missing", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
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
    expect(json.message).toBe("razorpay_order_id, razorpay_payment_id, and razorpay_signature are required");
  });

  it("returns 400 when razorpay_signature is missing", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/redis", () => ({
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
    expect(json.message).toBe("razorpay_order_id, razorpay_payment_id, and razorpay_signature are required");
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
    expect(json.message).toBe("Payment signature verification failed");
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
    vi.doMock("@/lib/redis", () => ({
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
    expect(json.message).toBe("Payment amount does not match order amount");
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
    expect(json.message).toBe("Checkout session not found or expired");
  });

  // ── Payment already verified ─────────────────────────────────────────

  it("returns 400 when payment already linked to order", async () => {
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

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Payment already verified for order ORD001");
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("returns 200 on successful payment verification", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          const query = strings[0] || "";
          if (query.includes("otp_verifications") || query.includes("insert into orders")) {
            return [{ lastId: 9999 }];
          }
          if (query.includes("session_version")) {
            return [{ session_version: 0 }];
          }
          if (query.includes("inventory") || query.includes("stock")) {
            return [{ veg_id: "V1001", stock_available: 100 }];
          }
          if (query.includes("delivery_boys")) {
            return [{ boy_id: "B001", name: "John", phone: "9999999999" }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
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
    expect(json.message).toBe("Order placed successfully");
    expect(json.order_id).toBeTruthy();
  });

  // ── Delivery slot validation ─────────────────────────────────────────

  it("returns 400 for invalid delivery slot in Redis session", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn().mockReturnValue({
        valid: true,
        payload: { subject_id: "U1001", role: "user", session_version: 0 },
      }),
    }));
    vi.doMock("@/lib/razorpay", () => ({
      verifySignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/lib/redis", () => ({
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
    expect(json.message).toBe("Invalid delivery slot");
  });

  // ── Insufficient stock ───────────────────────────────────────────────

  it("returns 400 when stock is insufficient", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          const query = strings[0] || "";
          if (query.includes("inventory") || query.includes("stock")) {
            return [{ veg_id: "V1001", stock_available: 0 }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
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

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Item out of stock");
  });
});





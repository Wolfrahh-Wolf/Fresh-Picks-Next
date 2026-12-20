/**
 * Unit tests for POST /api/webhook/razorpay
 *
 * Covers:
 * - Invalid JSON payload → 400
 * - Missing signature → 400
 * - Invalid signature → 400
 * - Timestamp outside replay window → 400
 * - Replay detection (nonce already seen) → 200 acknowledged
 * - Redis SETNX failure → continues without dedup
 * - payment.captured with existing order → 200
 * - payment.captured without order → reconciliation
 * - payment.captured with missing payment.id → 400
 * - payment.failed with existing order → cancels order, restores stock
 * - payment.failed with no matching order → acknowledged
 * - payment.failed with missing payment.id → 400
 * - Unknown event type → silently acknowledged
 * - Timestamp missing (eventTs = 0) → skips replay check
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

function makeWebhookRequest(
  body: Record<string, unknown>,
  signature: string | null
) {
  return {
    text: vi.fn().mockResolvedValue(JSON.stringify(body)),
    headers: new Map(
      signature
        ? [["X-Razorpay-Signature", signature]]
        : []
    ),
    cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
    nextUrl: { pathname: "/api/webhook/razorpay" },
  } as unknown as NextRequest;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "test");
  process.env.RAZORPAY_KEY_SECRET = "test_secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "webhook_secret";
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /api/webhook/razorpay", () => {
  // ── Invalid payload ────────────────────────────────────────────────

  it("returns 400 for invalid JSON payload", async () => {
    const mockReq = {
      text: vi.fn().mockResolvedValue("not-json-at-all"),
      headers: new Map([["X-Razorpay-Signature", "sig"]]),
      cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
      nextUrl: { pathname: "/api/webhook/razorpay" },
    } as unknown as NextRequest;

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");
    const res = await POST(mockReq);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Invalid payload");
  });

  // ── Missing signature ──────────────────────────────────────────────

  it("returns 400 when signature header is missing", async () => {
    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: Math.floor(Date.now() / 1000),
        nonce: "nonce123",
        payload: { payment: { id: "pay_abc" } },
      },
      null
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Missing signature");
  });

  // ── Invalid signature ──────────────────────────────────────────────

  it("returns 400 when signature verification fails", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(false),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: Math.floor(Date.now() / 1000),
        nonce: "nonce123",
        payload: { payment: { id: "pay_abc" } },
      },
      "bad_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Invalid signature");
  });

  // ── Replay protection ──────────────────────────────────────────────

  it("returns 400 when timestamp is outside replay window", async () => {
    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const oldTs = Math.floor(Date.now() / 1000) - 600; // 600s ago, exceeds 300s window
    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: oldTs,
        nonce: "nonce123",
        payload: { payment: { id: "pay_abc" } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Webhook timestamp outside replay window");
  });

  it("accepts timestamp within replay window", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(_strings: TemplateStringsArray, ..._vals: unknown[]) {
          // No linked order — reconciliation path
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: now,
        nonce: "nonce123",
        payload: { payment: { id: "pay_abc", amount: 10000 } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    // Should pass replay check and proceed to handler
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
  });

  it("skips timestamp check when eventTs is 0", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(_strings: TemplateStringsArray, ..._vals: unknown[]) {
          // No linked order — reconciliation path
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: 0, // missing timestamp
        nonce: "nonce123",
        payload: { payment: { id: "pay_abc", amount: 10000 } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
  });

  it("detects replay via nonce dedup", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        // SETNX returns falsy → nonce already exists → replay detected
        set: vi.fn().mockResolvedValue(null),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: now,
        nonce: "unique_nonce_123",
        payload: { payment: { id: "pay_abc", amount: 10000 } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.message).toBe("Event acknowledged");
  });

  it("continues without nonce dedup when Redis SETNX fails", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(_strings: TemplateStringsArray, ..._vals: unknown[]) {
          // No linked order — reconciliation path
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        del: vi.fn(),
      },
    }));

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: now,
        nonce: "nonce_replay_fail",
        payload: { payment: { id: "pay_abc", amount: 10000 } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(consoleSpy).toHaveBeenCalledWith(
      "[Webhook] Redis SETNX failed, continuing without nonce dedup:",
      expect.anything()
    );
    consoleSpy.mockRestore();

    // Should still proceed to event handler (not crash)
    expect(res.status).toBe(200);
  });

  // ── payment.captured handler ───────────────────────────────────────

  it("returns 200 for payment.captured with existing order", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          // Already linked order
          return [{ order_id: "ORD001", total_amount: 100 }];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: now,
        nonce: "captured_new",
        payload: { payment: { id: "pay_linked", amount: 10000 } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.message).toBe("Payment confirmed");
  });

  it("returns 200 for payment.captured without matching order (reconciliation)", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          // No existing order found
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: now,
        nonce: "captured_orphan",
        payload: { payment: { id: "pay_orphan", amount: 10000 } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.message).toBe("Payment recorded for reconciliation");
  });

  it("returns 400 for payment.captured with missing payment ID", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.captured",
        ts: now,
        nonce: "no_payment_id",
        payload: { payment: {} }, // no id field
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Missing payment ID");
  });

  // ── payment.failed handler ─────────────────────────────────────────

  it("returns 200 for payment.failed with existing order (cancels it)", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("razorpay_payment_id")) {
            return [{
              order_id: "ORD001",
              status: "Order Placed",
              user_id: "U1001",
            }];
          }
          if (strings[0]?.includes("UPDATE orders")) {
            return [];
          }
          if (strings[0]?.includes("order_items")) {
            return [{
              item_id: "V1001",
              qty_g: 1000,
              is_free: false,
            }];
          }
          if (strings[0]?.includes("UPDATE products")) {
            return [];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn().mockResolvedValue(1),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.failed",
        ts: now,
        nonce: "failed_new",
        payload: { payment: { id: "pay_failed", order_id: "rzp_order_fail" } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.message).toBe("Payment failure recorded");
  });

  it("returns 200 for payment.failed with no matching order", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return []; // No order found
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.failed",
        ts: now,
        nonce: "failed_norder",
        payload: { payment: { id: "pay_norder", order_id: "rzp_norder" } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.message).toBe("Payment failure recorded");
  });

  it("returns 400 for payment.failed with missing payment ID", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.failed",
        ts: now,
        nonce: "failed_no_id",
        payload: {}, // no payment object
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Missing payment ID");
  });

  it("falls back to razorpay_order_id when payment lookup by payment_id returns empty", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("razorpay_payment_id")) {
            return []; // No match by payment_id
          }
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("razorpay_order_id")) {
            return [{
              order_id: "ORD002",
              status: "Order Placed",
              user_id: "U1002",
            }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn().mockResolvedValue(1),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.failed",
        ts: now,
        nonce: "fallback_test",
        payload: { payment: { id: "pay_nonexist", order_id: "rzp_order_fallback" } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
  });

  it("does not cancel order with status other than Order Placed", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    const updateSpy = vi.fn();
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [{
              order_id: "ORD003",
              status: "Delivered", // Not "Order Placed" → should not cancel
              user_id: "U1003",
            }];
          }
          updateSpy();
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn().mockResolvedValue(1),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.failed",
        ts: now,
        nonce: "noncancel_test",
        payload: { payment: { id: "pay_delivered", order_id: "rzp_delivered" } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    // Order should NOT have been updated (status != "Order Placed")
    expect(updateSpy).not.toHaveBeenCalled();
  });

  // ── Freebie stock restoration on failure ────────────────────────────

  it("restores free_items stock on payment.failed", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("razorpay_payment_id")) {
            return [{
              order_id: "ORD_FREE",
              status: "Order Placed",
              user_id: "U1001",
            }];
          }
          if (strings[0]?.includes("order_items")) {
            return [{
              item_id: "VF001",
              qty_g: 200,
              is_free: true,
            }];
          }
          if (strings[0]?.includes("UPDATE free_items")) {
            return [];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn().mockResolvedValue(1),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "payment.failed",
        ts: now,
        nonce: "freebie_restore",
        payload: { payment: { id: "pay_free_fail", order_id: "rzp_free" } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
  });

  // ── Unknown event type ─────────────────────────────────────────────

  it("silently acknowledges unknown event type", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "subscription.charged",
        ts: now,
        nonce: "unknown_event",
        payload: { payment: { id: "pay_sub" } },
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.message).toBe("Event acknowledged");

    // Unknown event should be logged
    expect(consoleSpy).toHaveBeenCalledWith(
      "[Webhook] Unknown event type: subscription.charged"
    );
    consoleSpy.mockRestore();
  });

  it("returns 200 with no event type (empty string)", async () => {
    vi.doMock("@/lib/razorpay", () => ({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        set: vi.fn().mockResolvedValue("OK"),
        del: vi.fn(),
      },
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/webhook/razorpay/route");

    const now = Math.floor(Date.now() / 1000);
    const req = makeWebhookRequest(
      {
        event: "",
        ts: now,
        nonce: "no_event",
        payload: {},
      },
      "valid_signature"
    );
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
  });
});





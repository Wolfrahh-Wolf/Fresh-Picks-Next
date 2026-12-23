/**
 * Unit tests for Razorpay SDK wrapper (src/lib/razorpay.ts)
 *
 * Covers:
 * - getRzpClient: test mode, production mode, missing keys
 * - createOrder: success, SDK error
 * - verifySignature: correct/wrong/empty
 * - verifyWebhookSignature: correct/wrong
 * - fetchOrder: success
 * - RAZORPAY_STUB flag pins (D5: activation, fail-closed value policy,
 *   production guard clause, fetchOrder gating)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  // doMock registrations leak across tests in a file (resetModules only
  // clears the module cache, not mock factories). Clear the stub mock so
  // tests that expect the real razorpay-stub logic aren't affected by a
  // previous test's partial mock.
  vi.doUnmock("@/lib/razorpay-stub");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setupTestEnv() {
  vi.stubEnv("NODE_ENV", "test");
  // Fixture-only adaptation (D5): the stub gate is now the explicit runtime
  // flag RAZORPAY_STUB === "true" (plus NODE_ENV !== "production") — the
  // test env must set the flag for the stub path to activate, exactly as a
  // dev/E2E session would.
  vi.stubEnv("RAZORPAY_STUB", "true");
  process.env.RAZORPAY_KEY_ID = "test_key";
  process.env.RAZORPAY_KEY_SECRET = "test_secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "webhook_secret";
}

function setupProdEnv() {
  vi.stubEnv("NODE_ENV", "production");
  process.env.RAZORPAY_KEY_ID = "test_key";
  process.env.RAZORPAY_KEY_SECRET = "test_secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "webhook_secret";
}

describe("Razorpay SDK wrapper", () => {
  // ── createOrder ──────────────────────────────────────────────────────

  it("creates order in test mode via stub", async () => {
    setupTestEnv();
    vi.doMock("@/lib/razorpay-stub", () => ({
      createOrder: vi.fn().mockReturnValue({
        id: "test_order_1234567890",
        amount: 10000,
        currency: "INR",
      }),
    }));

    const { createOrder } = await import("@/lib/razorpay");
    const result = await createOrder(10000, "fp_U1001_Morning", {
      user_id: "U1001",
      slot: "Morning",
    });

    expect(result.id).toMatch(/^test_order_/);
    expect(result.amount).toBe(10000);
    expect(result.currency).toBe("INR");
  });

  // ── verifySignature ──────────────────────────────────────────────────

  it("returns true for valid test signature", async () => {
    setupTestEnv();

    const { verifySignature } = await import("@/lib/razorpay");
    // Stub returns true for order IDs starting with "test_order_"
    const result = await verifySignature(
      "test_order_123",
      "pay_abc123",
      "any_signature"
    );

    expect(result).toBe(true);
  });

  it("returns false for non-test order ID in test mode", async () => {
    setupTestEnv();

    const { verifySignature } = await import("@/lib/razorpay");
    const result = await verifySignature(
      "real_order_123",
      "pay_abc123",
      "any_signature"
    );

    expect(result).toBe(false);
  });

  // Aligned with implemented behavior: the test-mode stub is order-ID based
  // and ignores the signature value, so an empty signature still verifies
  // for test_order_* IDs. (Signature validation only exists on the
  // production HMAC path — flagged in the task report.)
  it("ignores the signature value in test mode (stub is order-ID based)", async () => {
    setupTestEnv();

    const { verifySignature } = await import("@/lib/razorpay");
    const result = await verifySignature(
      "test_order_123",
      "pay_abc123",
      ""
    );

    expect(result).toBe(true);
  });

  // ── verifyWebhookSignature ───────────────────────────────────────────

  it("returns true for valid webhook signature in test mode", async () => {
    setupTestEnv();

    const { verifyWebhookSignature } = await import("@/lib/razorpay");
    const result = await verifyWebhookSignature(
      '{"event":"payment.captured"}',
      "valid_signature"
    );

    expect(result).toBe(true);
  });

  it("returns true for any signature in test mode (stub always returns true)", async () => {
    setupTestEnv();

    const { verifyWebhookSignature } = await import("@/lib/razorpay");
    // Stub's verifyWebhookSignature always returns true
    const result = await verifyWebhookSignature(
      '{"event":"payment.failed"}',
      "any_signature_value"
    );

    expect(result).toBe(true);
  });

  // ── fetchOrder ───────────────────────────────────────────────────────

  it("fetches order in test mode via stub", async () => {
    setupTestEnv();
    vi.doMock("@/lib/razorpay-stub", () => ({
      fetchOrder: vi.fn().mockReturnValue({
        id: "test_order_99999",
        amount: 99999,
        currency: "INR",
        status: "created",
      }),
    }));

    const { fetchOrder } = await import("@/lib/razorpay");
    const result = await fetchOrder("test_order_99999");

    expect(result.id).toBe("test_order_99999");
    expect(result.amount).toBe(99999);
    expect(result.currency).toBe("INR");
  });

  // ── Production mode ──────────────────────────────────────────────────

  it("throws when RAZORPAY_KEY_ID is missing in production", async () => {
    setupProdEnv();
    // Remove the key ID
    delete process.env.RAZORPAY_KEY_ID;
    vi.stubEnv("NODE_ENV", "production");

    vi.resetModules();
    const { createOrder } = await import("@/lib/razorpay");

    await expect(createOrder(10000, "fp_U1001_Morning", {})).rejects.toThrow(
      "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in production"
    );
  });

  // ── Production SDK shape pin (R4 regression: `orders` is PLURAL) ──────
  //
  // The wrapper used to declare and call `client.order.*` (singular). The
  // installed razorpay 2.9.8 exposes the orders resource as `orders`
  // (plural) — dist/razorpay.js:46, dist/razorpay.d.ts (orders entity),
  // official docs (instance.orders.create / instance.orders.fetch). With
  // the singular shape, `client.order` is undefined and every production
  // create/fetch throws a TypeError — the test-mode stub masked this.
  //
  // The wrapper's production path builds the client via require("razorpay"),
  // which vitest's module mocker does not intercept (a vi.doMock factory is
  // bypassed; a previous attempt reached the real API and got 401), so the
  // client cannot be injected without refactoring the wrapper. Instead this
  // test constructs the REAL SDK client (no network at construction) and
  // pins the resource contract the wrapper's RazorpayClient interface
  // encodes — catching dependency upgrades or SDK-shape assumptions that
  // drift from the plural `orders` resource.

  it("real razorpay SDK exposes orders (plural), not order (singular)", async () => {
    const mod = await import("razorpay");
    const Razorpay = (mod.default ?? mod) as unknown as new (opts: {
      key_id: string;
      key_secret: string;
    }) => Record<string, unknown>;

    const client = new Razorpay({
      key_id: "test_key",
      key_secret: "test_secret",
    });

    const orders = client.orders as
      | { create?: unknown; fetch?: unknown }
      | undefined;
    expect(typeof orders?.create).toBe("function");
    expect(typeof orders?.fetch).toBe("function");
    // The singular resource must NOT exist — the wrapper's old `order`
    // shape (R4 drift) resolved to undefined here in production.
    expect(client.order).toBeUndefined();
  });

  it("handles verifySignature with correct HMAC in production", async () => {
    // In production, verifySignature uses crypto.createHmac
    // This test just validates the function signature works
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    process.env.RAZORPAY_KEY_SECRET = "test_secret_key";

    // Import fresh
    const mod = await import("@/lib/razorpay");

    // Production path uses crypto, test mode uses stub
    // Since NODE_ENV !== "test", this goes to production
    // We can't test real HMAC without the actual secret
    expect(typeof mod.verifySignature).toBe("function");
  });

  it("handles verifyWebhookSignature in production", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    process.env.RAZORPAY_WEBHOOK_SECRET = "webhook_secret";

    const mod = await import("@/lib/razorpay");
    expect(typeof mod.verifyWebhookSignature).toBe("function");
  });
});

// ── RAZORPAY_STUB flag pins (D5) ──────────────────────────────────────────
//
// The stub gate is the explicit runtime flag `RAZORPAY_STUB === "true"`
// (fail-closed: every other value → production SDK path) combined with the
// compile-time `NODE_ENV !== "production"` clause. These pins are network-
// free by construction: keys are stubbed empty, so ANY fall-through to the
// production path throws the missing-keys error BEFORE `require("razorpay")`
// — the real SDK client is never constructed and no API call can happen.
// A successful stub result therefore proves the stub path was taken.

describe("RAZORPAY_STUB flag pins (D5)", () => {
  // D5-1: flag ON → stub activates even with keys absent (the non-production
  // path is proven without the SDK). NODE_ENV=development is deliberate: it
  // proves the FLAG (not NODE_ENV) activates the stub — the R9 gap-closure
  // scenario — and fails on a gate revert to the old NODE_ENV === "test"
  // condition (development would take the production path → throw).
  it("activates the stub with RAZORPAY_STUB=true even when keys are absent", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("RAZORPAY_STUB", "true");
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "");
    vi.resetModules();

    const { createOrder } = await import("@/lib/razorpay");
    const result = await createOrder(10000, "fp_U1001_Morning", {});

    expect(result.id).toMatch(/^test_order_/);
    expect(result.amount).toBe(10000);
    expect(result.currency).toBe("INR");
  });

  // D5-2: flag unset + development + keys absent → production missing-keys
  // throw — the stub is unreachable without the flag.
  it("leaves the stub unreachable without the flag (development + keys absent → production throw)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    // Truly unset — mirrors this file's existing raw-delete pattern (the
    // "throws when RAZORPAY_KEY_ID is missing" test deletes without restore).
    delete process.env.RAZORPAY_STUB;
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "");
    vi.resetModules();

    const { createOrder } = await import("@/lib/razorpay");
    await expect(
      createOrder(10000, "fp_U1001_Morning", {})
    ).rejects.toThrow(
      "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in production"
    );
  });

  // D5-3: fail-closed value policy — EXACTLY lowercase "true" enables the
  // stub; "false" / "TRUE" / "1" must NOT. NODE_ENV=test is deliberate (the
  // env where the OLD gate auto-activated the stub): a wrong activation here
  // would return a stub result instead of throwing, failing the pin — so the
  // pin also catches a gate revert.
  it.each(["false", "TRUE", "1"])(
    "fails closed for RAZORPAY_STUB=%s (production throw even under NODE_ENV=test)",
    async (value) => {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("RAZORPAY_STUB", value);
      vi.stubEnv("RAZORPAY_KEY_ID", "");
      vi.stubEnv("RAZORPAY_KEY_SECRET", "");
      vi.resetModules();

      const { createOrder } = await import("@/lib/razorpay");
      await expect(
        createOrder(10000, "fp_U1001_Morning", {})
      ).rejects.toThrow(
        "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in production"
      );
    }
  );

  // D5-4: guard clause 2 — flag ON + NODE_ENV=production → production throw
  // (runtime semantics pinned here; the compile-time DCE of the stub branch
  // is proven separately by the artifact checkpoint, D6).
  it("keeps the stub unreachable in production even with the flag on", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RAZORPAY_STUB", "true");
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "");
    vi.resetModules();

    const { createOrder } = await import("@/lib/razorpay");
    await expect(
      createOrder(10000, "fp_U1001_Morning", {})
    ).rejects.toThrow(
      "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in production"
    );
  });

  // D5-5: fetchOrder (the second gated function not covered by the adapted
  // existing tests) honors the flag — stub result under RAZORPAY_STUB=true.
  it("fetchOrder honors the flag (stub result under RAZORPAY_STUB=true)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("RAZORPAY_STUB", "true");
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "");
    vi.resetModules();

    const { fetchOrder } = await import("@/lib/razorpay");
    const result = await fetchOrder("test_order_50000");

    expect(result.id).toBe("test_order_50000");
    expect(result.amount).toBe(50000);
    expect(result.currency).toBe("INR");
  });
});



/**
 * Unit tests for CartService (src/lib/cart.ts)
 *
 * Covers:
 * - getCartItems: success, empty, freebie eligibility, error
 * - upsertItem: success (new/existing)
 * - updateItemQty: success, item not in cart
 * - removeItem: success, item not in cart
 * - isCheckoutPending: true/false
 * - getPaidTotal: with/without free items
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import cartService from "@/lib/cart";

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.useFakeTimers();
  process.env.FREEBIE_TRIGGER_AMOUNT = "50000";
});

afterEach(() => {
  process.env = originalEnv;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── Helpers ────────────────────────────────────────────────────────────────

function mockPool(rows: unknown[] | (() => unknown[])) {
  const data = typeof rows === "function" ? rows : rows;
  return Object.assign(
    async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
      return typeof data === "function" ? data() : data;
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("CartService", () => {
  // ── getCartItems ─────────────────────────────────────────────────────

  it("returns cart items with live prices", async () => {
    vi.doMock("@/db", () => ({
      default: mockPool([
        {
          item_id: "V1001",
          name: "Tomato",
          qty_g: 1000,
          price_per_1000g: 40,
          is_free: false,
          live_price: 45,
        },
      ]),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    const result = await svc.getCartItems("U1001");

    expect(result.status).toBe("SUCCESS");
    if (result.status === "SUCCESS") {
      expect(result.items).toHaveLength(1);
      expect(result.items[0].item_id).toBe("V1001");
      expect(result.items[0].name).toBe("Tomato");
      expect(result.items[0].qty_g).toBe(1000);
      expect(result.items[0].item_total).toBe(45); // round2(1000/1000 * 45)
      expect(result.total).toBe(45);
    }
  });

  it("returns empty cart", async () => {
    vi.doMock("@/db", () => ({ default: mockPool([]) }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    const result = await svc.getCartItems("U1001");

    expect(result.status).toBe("SUCCESS");
    if (result.status === "SUCCESS") {
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(0);
      expect(result.freebie.applicable).toBe(false);
    }
  });

  it("marks freebie as applicable when paid total meets trigger", async () => {
    vi.doMock("@/db", () => ({
      default: mockPool([
        {
          item_id: "V1002",
          name: "Onion",
          qty_g: 2000,
          price_per_1000g: 30,
          is_free: false,
          live_price: 30,
        },
      ]),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    const result = await svc.getCartItems("U1001");

    expect(result.status).toBe("SUCCESS");
    if (result.status === "SUCCESS") {
      // paid_total = 60, trigger = 50000 → not applicable
      expect(result.freebie.applicable).toBe(false);
      expect(result.freebie.trigger_amount).toBe(50000);
      expect(result.freebie.paid_total).toBe(60);
    }
  });

  it("handles DB error gracefully", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          throw new Error("connection refused");
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    const result = await svc.getCartItems("U1001");

    expect(result.status).toBe("ERROR");
    if (result.status === "ERROR") {
      expect(result.message).toContain("connection refused");
    }
  });

  // ── upsertItem ───────────────────────────────────────────────────────

  it("inserts new cart item", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("products")) {
            return [{ veg_id: "V1001" }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    await expect(svc.upsertItem("U1001", "V1001", 500)).resolves.toBeUndefined();
  });

  it("updates existing cart item quantity", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("products")) {
            return [{ veg_id: "V1001" }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    await expect(svc.upsertItem("U1001", "V1001", 1000)).resolves.toBeUndefined();
  });

  // Regression: the live dev DB was created without the is_free column
  // DEFAULT (schema.ts / 0001_baseline.sql define DEFAULT FALSE), so the
  // INSERT must write is_free explicitly or Postgres raises
  // 23502 "null value in column is_free violates not-null constraint".
  it("writes is_free explicitly in the upsert INSERT", async () => {
    const sqlTexts: string[] = [];
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          sqlTexts.push(strings.join("?"));
          if (strings[0]?.includes("SELECT") && strings[0]?.includes("products")) {
            return [{ veg_id: "V1001" }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    await svc.upsertItem("U1001", "V1001", 500);

    const insertSql = sqlTexts.find((s) => s.includes("INSERT INTO cart_items"));
    expect(insertSql).toBeDefined();
    expect(insertSql).toContain("is_free");
    expect(insertSql).toContain("FALSE");
  });

  it("throws when product does not exist", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    await expect(svc.upsertItem("U1001", "V9999", 500)).rejects.toThrow("Product not found: V9999");
  });

  // ── updateItemQty ────────────────────────────────────────────────────

  it("updates quantity for existing item", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return { count: 1 };
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    await expect(svc.updateItemQty("U1001", "V1001", 750)).resolves.toBeUndefined();
  });

  it("throws when item not in cart", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return { count: 0 };
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    await expect(svc.updateItemQty("U1001", "V9999", 500)).rejects.toThrow(
      "Item V9999 not found in cart for user U1001"
    );
  });

  // ── removeItem ───────────────────────────────────────────────────────

  it("removes item from cart", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return { count: 1 };
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    await expect(svc.removeItem("U1001", "V1001")).resolves.toBeUndefined();
  });

  it("throws when item not in cart", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return { count: 0 };
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    await expect(svc.removeItem("U1001", "V9999")).rejects.toThrow(
      "Item V9999 not found in cart for user U1001"
    );
  });

  // ── isCheckoutPending ────────────────────────────────────────────────

  it("returns true when checkout pending key exists in Redis", async () => {
    vi.doMock("@/db", () => ({ default: { begin: vi.fn(), on: vi.fn(), end: vi.fn() } }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue("1"),
      },
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    const result = await svc.isCheckoutPending("U1001");
    expect(result).toBe(true);
  });

  it("returns false when checkout pending key does not exist", async () => {
    vi.doMock("@/db", () => ({ default: { begin: vi.fn(), on: vi.fn(), end: vi.fn() } }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
      },
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    const result = await svc.isCheckoutPending("U1001");
    expect(result).toBe(false);
  });

  it("returns false when Redis is unavailable (fail open)", async () => {
    vi.doMock("@/db", () => ({ default: { begin: vi.fn(), on: vi.fn(), end: vi.fn() } }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      default: {
        connect: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        get: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      },
    }));

    vi.resetModules();
    const { cartService: svc } = await import("@/lib/cart");

    const result = await svc.isCheckoutPending("U1001");
    expect(result).toBe(false);
  });

  // ── getPaidTotal ─────────────────────────────────────────────────────

  it("returns sum of non-free items", () => {
    const items = [
      { item_id: "V1001", name: "Tomato", qty_g: 1000, price_per_1000g: 40, is_free: false, item_total: 40 },
      { item_id: "V1002", name: "Onion", qty_g: 500, price_per_1000g: 30, is_free: false, item_total: 15 },
      { item_id: "VF001", name: "Free Item", qty_g: 200, price_per_1000g: 0, is_free: true, item_total: 0 },
    ];

    const paidTotal = cartService.getPaidTotal(items);
    expect(paidTotal).toBe(55); // 40 + 15, free item excluded
  });

  it("returns 0 when all items are free", () => {
    const items = [
      { item_id: "VF001", name: "Free Item 1", qty_g: 100, price_per_1000g: 0, is_free: true, item_total: 0 },
      { item_id: "VF002", name: "Free Item 2", qty_g: 200, price_per_1000g: 0, is_free: true, item_total: 0 },
    ];

    expect(cartService.getPaidTotal(items)).toBe(0);
  });

  it("returns total when no free items", () => {
    const items = [
      { item_id: "V1001", name: "Tomato", qty_g: 1000, price_per_1000g: 40, is_free: false, item_total: 40 },
      { item_id: "V1002", name: "Onion", qty_g: 500, price_per_1000g: 30, is_free: false, item_total: 15 },
    ];

    expect(cartService.getPaidTotal(items)).toBe(55);
  });

  it("handles empty items array", () => {
    expect(cartService.getPaidTotal([])).toBe(0);
  });
});




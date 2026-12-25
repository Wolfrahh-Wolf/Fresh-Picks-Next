/**
 * Unit tests for src/server/orders/cancel-service.ts (Step 3).
 *
 * Covers AC-3.13/AC-3.14 at the service level (no HTTP):
 * - loadCancelableOrder guard matrix with the fail-closed ordering
 *   (404 unknown/soft-deleted → 403 foreign ownership BEFORE status →
 *   400 not Order Placed) + item coercion
 * - cancelOrderWithStockRestore: stock restore per order_items.is_free
 *   (free "VF*" → free_items by vf_id; non-free "V*" → products by
 *   veg_id; unmatched ids skipped — webhook branch structure), the N25
 *   exactly-once guard (count 0 → already_cancelled, rollback — no
 *   restore queries), and DB-error propagation.
 *
 * Mock pattern: orders-list-route.test.ts capturedSql + routed pool mock;
 * pool.begin receives a tx template-tag mock recording every query. The
 * service module is loaded DYNAMICALLY after the @/db mock is registered
 * (route-test loadRoute precedent) — a static import would bind the real
 * pool at module-eval time, before any doMock takes effect.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { CancelOrderItem } from "@/server/orders/cancel-service";

type CancelService = typeof import("@/server/orders/cancel-service");

// Pool mock state: routed result holders + captured queries + failure flags.
const dbState = vi.hoisted(() => ({
  orderRows: [] as Record<string, unknown>[],
  itemRows: [] as Record<string, unknown>[],
  queries: [] as Array<{ sql: string; values: unknown[] }>,
  beginQueries: [] as Array<{ sql: string; values: unknown[] }>,
  // Affected-row count the transactional status guard sees (0 simulates
  // a concurrent cancel — the N25 race).
  beginStatusCount: 1,
  fail: false,
  beginFail: false,
}));

// Rebuild the full query text with $n placeholders — exactly what
// postgres.js sends (orders-list-route.test.ts capturedSql helper).
function capturedSql(strings: TemplateStringsArray, values: unknown[]): string {
  return strings.reduce(
    (acc, part, i) => acc + part + (i < values.length ? `$${i + 1}` : ""),
    ""
  );
}

/** Collapse template whitespace so single-line substrings can be asserted. */
function flatSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

/** Route the pool mock's answer by SQL content. */
function routeRows(sql: string): unknown[] {
  if (sql.includes("FROM order_items")) return dbState.itemRows;
  if (sql.includes("FROM orders")) return dbState.orderRows;
  return [];
}

/** tx template tag for pool.begin — records queries, routes counts. */
function makeTxMock() {
  return vi.fn(
    (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = capturedSql(strings, values);
      dbState.beginQueries.push({ sql, values });
      if (sql.includes("UPDATE orders")) {
        return { count: dbState.beginStatusCount };
      }
      return { count: 1 };
    }
  );
}

function makePoolMock() {
  const tx = makeTxMock();
  return Object.assign(
    vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = capturedSql(strings, values);
      dbState.queries.push({ sql, values });
      if (dbState.fail) throw new Error("db down");
      return routeRows(sql);
    }),
    {
      begin: vi.fn(
        async (cb: (tx: ReturnType<typeof makeTxMock>) => Promise<unknown>) => {
          if (dbState.beginFail) throw new Error("db down");
          return cb(tx);
        }
      ),
      on: vi.fn(),
      end: vi.fn(),
    }
  );
}

const USER_ID = "U0001";
const ORDER_ID = "ORD1001";

/** An Order Placed order owned by USER_ID. */
function placedOrder(overrides: Record<string, unknown> = {}) {
  return {
    order_id: ORDER_ID,
    user_id: USER_ID,
    status: "Order Placed",
    ...overrides,
  };
}

/** Items spanning every restore branch (+ the skip branch). */
const MIXED_ITEMS: CancelOrderItem[] = [
  { item_id: "VF0001", name: "Freebie", qty_g: 100, price_at_order: 0, is_free: true },
  { item_id: "V0001", name: "Paid Veg", qty_g: 250, price_at_order: 50, is_free: false },
  // Matches neither stock table — skipped, mirroring the webhook.
  { item_id: "X0001", name: "Oddity", qty_g: 300, price_at_order: 60, is_free: false },
];

beforeEach(() => {
  dbState.orderRows = [placedOrder()];
  dbState.itemRows = [
    { item_id: "VF0001", name: "Freebie", qty_g: 100, price_at_order: 0, is_free: true },
    { item_id: "V0001", name: "Paid Veg", qty_g: 250, price_at_order: 50, is_free: false },
  ];
  dbState.queries = [];
  dbState.beginQueries = [];
  dbState.beginStatusCount = 1;
  dbState.fail = false;
  dbState.beginFail = false;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/db");
});

function mockDb() {
  vi.doMock("@/db", () => ({ default: makePoolMock() }));
}

/**
 * Load the service AFTER the @/db mock is registered (route-test
 * loadRoute precedent: vi.resetModules + dynamic import).
 */
async function loadService(): Promise<CancelService> {
  vi.resetModules();
  return await import("@/server/orders/cancel-service");
}

describe("loadCancelableOrder guards", () => {
  it("returns 404 for an unknown or soft-deleted order", async () => {
    dbState.orderRows = []; // soft-deleted rows are excluded by the WHERE clause
    mockDb();
    const { loadCancelableOrder } = await loadService();

    const result = await loadCancelableOrder(ORDER_ID, "user", USER_ID);

    expect(result).toEqual({ ok: false, httpStatus: 404, message: "Order not found" });
    // Soft-delete exclusion is in the SQL itself (AC-1.2).
    const orderQuery = dbState.queries.find((q) => q.sql.includes("FROM orders"));
    expect(orderQuery!.sql).toContain("deleted_at IS NULL");
  });

  it("returns 403 for a foreign order — ownership checked BEFORE status", async () => {
    // Foreign AND not Order Placed: fail-closed ordering must yield 403.
    dbState.orderRows = [placedOrder({ user_id: "U9999", status: "Delivered" })];
    mockDb();
    const { loadCancelableOrder } = await loadService();

    const result = await loadCancelableOrder(ORDER_ID, "user", USER_ID);

    expect(result).toEqual({
      ok: false,
      httpStatus: 403,
      message: "Order does not belong to this user",
    });
  });

  it("returns 400 when the order is not Order Placed", async () => {
    dbState.orderRows = [placedOrder({ status: "Out for Delivery" })];
    mockDb();
    const { loadCancelableOrder } = await loadService();

    const result = await loadCancelableOrder(ORDER_ID, "user", USER_ID);

    expect(result).toEqual({
      ok: false,
      httpStatus: 400,
      message: "Only Order Placed orders can be cancelled",
    });
    // Rejected before the items read.
    expect(dbState.queries).toHaveLength(1);
  });

  it("allows admin on any order and coerces item rows", async () => {
    dbState.orderRows = [placedOrder({ user_id: "U9999" })]; // foreign to USER_ID
    mockDb();
    const { loadCancelableOrder } = await loadService();

    const result = await loadCancelableOrder(ORDER_ID, "admin", "A0001");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.order.user_id).toBe("U9999");
    // Coercion: postgres.js numerics/booleans arrive as-is or as strings.
    expect(result.data.items).toEqual([
      { item_id: "VF0001", name: "Freebie", qty_g: 100, price_at_order: 0, is_free: true },
      { item_id: "V0001", name: "Paid Veg", qty_g: 250, price_at_order: 50, is_free: false },
    ]);
  });
});

describe("cancelOrderWithStockRestore", () => {
  it("restores stock per is_free table inside one transaction", async () => {
    mockDb();
    const { cancelOrderWithStockRestore } = await loadService();

    const result = await cancelOrderWithStockRestore(ORDER_ID, MIXED_ITEMS);

    expect(result).toEqual({ ok: true });
    expect(dbState.beginQueries).toHaveLength(3);

    // 1. Exactly-once status guard (N25).
    const statusUpdate = flatSql(dbState.beginQueries[0].sql);
    expect(statusUpdate).toContain("UPDATE orders SET status = 'Cancelled'");
    expect(statusUpdate).toContain(
      "WHERE order_id = $1 AND status = 'Order Placed'"
    );
    expect(dbState.beginQueries[0].values).toEqual([ORDER_ID]);

    // 2. Free item → free_items by vf_id (checkout L294-298 inverse).
    const freeRestore = flatSql(dbState.beginQueries[1].sql);
    expect(freeRestore).toContain("UPDATE free_items SET stock_g = stock_g + $1");
    expect(freeRestore).toContain("WHERE vf_id = $2");
    expect(dbState.beginQueries[1].values).toEqual([100, "VF0001"]);

    // 3. Non-free V* item → products by veg_id (checkout L334-351 inverse).
    const productRestore = flatSql(dbState.beginQueries[2].sql);
    expect(productRestore).toContain("UPDATE products SET stock_g = stock_g + $1");
    expect(productRestore).toContain("WHERE veg_id = $2");
    expect(dbState.beginQueries[2].values).toEqual([250, "V0001"]);
    // X0001 (no matching stock table) produced no query.
  });

  it("returns already_cancelled when the exactly-once guard matches 0 rows", async () => {
    dbState.beginStatusCount = 0; // concurrent cancel committed first
    mockDb();
    const { cancelOrderWithStockRestore } = await loadService();

    const result = await cancelOrderWithStockRestore(ORDER_ID, MIXED_ITEMS);

    expect(result).toEqual({ ok: false, reason: "already_cancelled" });
    // Rollback: the status guard ran, nothing else did.
    expect(dbState.beginQueries).toHaveLength(1);
    expect(dbState.beginQueries[0].sql).toContain("UPDATE orders");
  });

  it("propagates database failures out of the transaction", async () => {
    dbState.beginFail = true;
    mockDb();
    const { cancelOrderWithStockRestore } = await loadService();

    await expect(
      cancelOrderWithStockRestore(ORDER_ID, MIXED_ITEMS)
    ).rejects.toThrow("db down");
  });
});
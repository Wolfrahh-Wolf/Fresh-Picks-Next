/**
 * Unit tests for GET /api/admin/inventory
 *
 * FU3 commit 2b coverage:
 * - No session → 401 "Not authenticated"
 * - Non-admin session → 403 "Admin only"
 * - Stale admin session_version → 401 "Session expired. Please log in
 *   again." (after the role gate, before any DB/cache work)
 * - Current admin session_version → 200 (cache MISS path)
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

const sessionState = vi.hoisted(() => ({
  result: null as {
    valid: boolean;
    payload?: {
      subject_id: string;
      role: string;
      session_version: number;
      exp: string;
    };
  } | null,
}));

vi.mock("@/lib/session", () => ({
  getSessionFromRequest: vi.fn(async () => sessionState.result),
}));

// FU3 commit 2b: version verdict for the route's post-role-gate check.
const versionState = vi.hoisted(() => ({ current: true }));

vi.mock("@/lib/session-version", () => ({
  isSessionPayloadCurrent: vi.fn(async () => versionState.current),
}));

// Cache stub — the route reads the inventory key, then writes on MISS.
const cacheState = vi.hoisted(() => ({
  get: vi.fn(async () => null),
  set: vi.fn(async () => undefined),
}));

vi.mock("@/lib/cache", () => ({
  cache: cacheState,
  CACHE_TTL: { inventory: 60 },
}));

interface PoolOptions {
  products?: Array<Record<string, unknown>>;
  freeItems?: Array<Record<string, unknown>>;
}

function makePool(options: PoolOptions = {}) {
  const { products = [], freeItems = [] } = options;
  const queries: string[] = [];

  const poolFn = Object.assign(
    async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
      const query = strings.join("?");
      queries.push(query);
      if (query.includes("FROM products")) return products;
      if (query.includes("FROM free_items")) return freeItems;
      return [];
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );

  return { pool: poolFn, queries };
}

async function loadGet(pool: ReturnType<typeof makePool>["pool"]) {
  vi.doMock("@/db", () => ({ default: pool }));
  vi.resetModules();
  const mod = await import("@/app/api/admin/inventory/route");
  return mod.GET;
}

function adminSession() {
  sessionState.result = {
    valid: true,
    payload: {
      subject_id: "A1001",
      role: "admin",
      session_version: 2,
      exp: "2099-01-01T00:00:00.000Z",
    },
  };
}

const PRODUCT_ROW = {
  veg_id: "V1001",
  category: "vegetables",
  name: "Tomato",
  stock_g: 500,
  price_per_1000g: 120,
  tag: null,
  validity_days: 3,
};

const FREE_ITEM_ROW = { vf_id: "F1001", name: "Papad", stock_g: 200, free_qty_g: 50 };

describe("GET /api/admin/inventory", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionState.result = null;
    versionState.current = true;
    cacheState.get.mockClear();
    cacheState.set.mockClear();
  });

  // ── Auth ───────────────────────────────────────────────────────────────

  it("returns 401 when there is no session", async () => {
    sessionState.result = null;
    const { pool } = makePool();
    const GET = await loadGet(pool);

    const res = await GET({} as NextRequest);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Not authenticated");
  });

  it("returns 403 for a non-admin session", async () => {
    sessionState.result = {
      valid: true,
      payload: {
        subject_id: "U1001",
        role: "user",
        session_version: 0,
        exp: "2099-01-01T00:00:00.000Z",
      },
    };
    const { pool } = makePool();
    const GET = await loadGet(pool);

    const res = await GET({} as NextRequest);

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.message).toBe("Admin only");
  });

  // ── FU3 commit 2b: stale session_version ──────────────────────────────

  it("returns 401 when the admin session_version is stale (FU3 commit 2b)", async () => {
    // Admin role passes the role gate, but the cookie's session_version is
    // stale — rejected before any DB/cache work.
    adminSession();
    versionState.current = false;
    const { pool, queries } = makePool();
    const GET = await loadGet(pool);

    const res = await GET({} as NextRequest);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Session expired. Please log in again.");
    expect(queries).toHaveLength(0);
    expect(cacheState.get).not.toHaveBeenCalled();
  });

  // ── Success (cache MISS) ───────────────────────────────────────────────

  it("returns 200 with products and free_items on a cache MISS", async () => {
    adminSession();
    versionState.current = true;
    const { pool, queries } = makePool({
      products: [PRODUCT_ROW],
      freeItems: [FREE_ITEM_ROW],
    });
    const GET = await loadGet(pool);

    const res = await GET({} as NextRequest);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.products).toHaveLength(1);
    expect(json.products[0]).toEqual(PRODUCT_ROW);
    expect(json.free_items).toHaveLength(1);
    expect(json.free_items[0]).toEqual(FREE_ITEM_ROW);
    expect(res.headers.get("X-Cache")).toBe("MISS");
    expect(queries.some((q) => q.includes("FROM products"))).toBe(true);
    expect(queries.some((q) => q.includes("FROM free_items"))).toBe(true);
    expect(cacheState.set).toHaveBeenCalled();
  });
});
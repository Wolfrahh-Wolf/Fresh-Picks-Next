/**
 * Unit tests for GET /api/orders
 *
 * Covers:
 * - Missing/invalid session → 401 (checkout/verify route pattern)
 * - Stale session_version → 401 "Session expired. Please log in again."
 *   (isSessionPayloadCurrent re-check — ADR-0004; DB read never happens)
 * - Owner-only (N1): the query binds the session's user_id and excludes
 *   soft-deleted orders (deleted_at IS NULL); newest first
 *   (ORDER BY created_at DESC)
 * - Nested items[] grouped per order; LEFT JOIN null-item row tolerated
 * - ISO-8601 UTC created_at + numeric coercion in the payload
 * - Empty list for a user with no orders
 * - Database failure → 500
 *
 * Logged-out gating for /api/orders is src/proxy.ts's job (PD-6/C7) — the
 * handler is never reached without a session cookie in production; the 401s
 * here are defence-in-depth for direct invocation.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// The route reads the session via next/headers cookies() (Next 16 async API),
// which throws outside a request scope — mock it and feed the token under
// test through a mutable holder (verify-route.test.ts pattern).
const cookieToken = vi.hoisted(() => ({ value: undefined as string | undefined }));

// isSessionPayloadCurrent verdict — false simulates a stale session_version.
const versionState = vi.hoisted(() => ({ current: true }));

// Captured SQL + failure injection for the @/db mock.
const dbState = vi.hoisted(() => ({
  queries: [] as Array<{ sql: string; values: unknown[] }>,
  fail: false,
}));

// Rebuild the full query text with $n placeholders — exactly what
// postgres.js sends. The orders SQL has a parameter mid-query
// (WHERE o.user_id = $1 AND o.deleted_at IS NULL), so capturing only
// strings[0] (the verify-route precedent) would truncate the clauses
// after the placeholder.
function capturedSql(strings: TemplateStringsArray, values: unknown[]): string {
  return strings.reduce(
    (acc, part, i) => acc + part + (i < values.length ? `$${i + 1}` : ""),
    ""
  );
}

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "fp_session" && cookieToken.value !== undefined
        ? { value: cookieToken.value }
        : undefined,
  })),
}));

vi.mock("@/lib/session-version", () => ({
  isSessionPayloadCurrent: vi.fn(async () => versionState.current),
}));

const SESSION_USER = "U0001";

const validSession = {
  valid: true,
  payload: { subject_id: SESSION_USER, role: "user", session_version: 0 },
};

function makePoolMock(rows: Record<string, unknown>[]) {
  return Object.assign(
    vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      dbState.queries.push({ sql: capturedSql(strings, values), values });
      if (dbState.fail) throw new Error("db down");
      return rows;
    }),
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

async function loadRoute() {
  vi.resetModules();
  const mod = await import("@/app/api/orders/route");
  return mod.GET;
}

/** One joined (orders LEFT JOIN order_items) row. */
function joinedRow(overrides: Record<string, unknown> = {}) {
  return {
    order_id: "ORD1001",
    user_id: SESSION_USER,
    total_amount: "250.00",
    delivery_slot: "Morning",
    delivery_boy_id: null,
    status: "Order Placed",
    created_at: new Date("2026-12-20T10:00:00.000Z"),
    item_id: "V1001",
    name: "Tomato",
    qty_g: 500,
    price_at_order: "50.00",
    is_free: false,
    ...overrides,
  };
}

beforeEach(() => {
  cookieToken.value = "valid-session-token";
  versionState.current = true;
  dbState.queries = [];
  dbState.fail = false;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/session");
  vi.doUnmock("@/db");
});

describe("GET /api/orders", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("returns 401 when no session cookie", async () => {
    cookieToken.value = undefined;
    vi.doMock("@/lib/session", () => ({ parseSession: vi.fn() }));
    vi.doMock("@/db", () => ({ default: makePoolMock([]) }));

    const GET = await loadRoute();
    const res = await GET();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Unauthorized",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("returns 401 when the session is invalid", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn(async () => ({ valid: false })),
    }));
    vi.doMock("@/db", () => ({ default: makePoolMock([]) }));

    const GET = await loadRoute();
    const res = await GET();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Unauthorized",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("returns 401 with the session-expired message when session_version is stale", async () => {
    versionState.current = false;
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn(async () => validSession),
    }));
    vi.doMock("@/db", () => ({ default: makePoolMock([]) }));

    const GET = await loadRoute();
    const res = await GET();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Session expired. Please log in again.",
    });
    // Rejected before any data read (checkout/verify L63-70 pattern).
    expect(dbState.queries).toHaveLength(0);
  });

  // ── Happy path ───────────────────────────────────────────────────────

  it("returns the owner's orders newest first with nested items", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn(async () => validSession),
    }));
    // Query order = newest first: ORD1002 (12-22) before ORD1001 (12-20).
    // ORD1001 has two items; ORD1002's LEFT JOIN null-item row must not
    // produce a phantom item.
    vi.doMock("@/db", () => ({
      default: makePoolMock([
        joinedRow({
          order_id: "ORD1002",
          created_at: new Date("2026-12-22T08:30:00.000Z"),
          item_id: null,
          name: null,
          qty_g: null,
          price_at_order: null,
          is_free: null,
        }),
        joinedRow(),
        joinedRow({
          item_id: "VF2001",
          name: "Curry Leaves",
          qty_g: 50,
          price_at_order: "0.00",
          is_free: true,
        }),
      ]),
    }));

    const GET = await loadRoute();
    const res = await GET();

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("SUCCESS");
    expect(body.orders).toHaveLength(2);

    // Newest first (row order preserved from the query).
    expect(body.orders[0].order_id).toBe("ORD1002");
    expect(body.orders[0].items).toEqual([]);
    expect(body.orders[0].created_at).toBe("2026-12-22T08:30:00.000Z");
    expect(body.orders[0].delivery_boy_id).toBeNull();

    expect(body.orders[1].order_id).toBe("ORD1001");
    expect(body.orders[1].created_at).toBe("2026-12-20T10:00:00.000Z");
    expect(body.orders[1].total_amount).toBe(250);
    expect(body.orders[1].items).toEqual([
      { item_id: "V1001", name: "Tomato", qty_g: 500, price_at_order: 50, is_free: false },
      {
        item_id: "VF2001",
        name: "Curry Leaves",
        qty_g: 50,
        price_at_order: 0,
        is_free: true,
      },
    ]);
  });

  it("binds the session user_id, excludes soft-deleted orders, sorts newest first", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn(async () => validSession),
    }));
    vi.doMock("@/db", () => ({ default: makePoolMock([]) }));

    const GET = await loadRoute();
    await GET();

    expect(dbState.queries).toHaveLength(1);
    const { sql, values } = dbState.queries[0];
    // Owner-only (N1): the session's user_id is the bound filter.
    expect(sql).toContain("WHERE o.user_id =");
    expect(values).toContain(SESSION_USER);
    // Soft-deleted never appear (AC-1.2).
    expect(sql).toContain("o.deleted_at IS NULL");
    // Newest first (AC-1.3).
    expect(sql).toContain("ORDER BY o.created_at DESC");
  });

  it("returns an empty list when the user has no orders", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn(async () => validSession),
    }));
    vi.doMock("@/db", () => ({ default: makePoolMock([]) }));

    const GET = await loadRoute();
    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "SUCCESS", orders: [] });
  });

  // ── Failure ──────────────────────────────────────────────────────────

  it("returns 500 on database failure", async () => {
    vi.doMock("@/lib/session", () => ({
      parseSession: vi.fn(async () => validSession),
    }));
    dbState.fail = true;
    vi.doMock("@/db", () => ({ default: makePoolMock([]) }));

    const GET = await loadRoute();
    const res = await GET();

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Internal server error",
    });
  });
});

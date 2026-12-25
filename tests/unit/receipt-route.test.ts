/**
 * Unit tests for GET /api/orders/[order_id]/receipt
 *
 * Covers AC-4 (contract L417-423):
 * - Session 401s (missing / invalid / stale session_version — no DB read)
 * - Role gate: non user/admin → 403 "Login required" (defence-in-depth)
 * - 403-vs-404 split (fail-closed ordering, cancel-service precedent):
 *   unknown order → 404 BEFORE ownership; foreign user → 403; foreign +
 *   unknown → 404 (a foreign caller cannot probe order state)
 * - Soft-deleted orders → 404 (the SQL filter `deleted_at IS NULL` is
 *   asserted present, and the mock applies it like the real DB)
 * - Admin may view any order (contract L419 owner-or-admin); owner sees
 *   their own order
 * - Success headers: Content-Type application/pdf +
 *   Content-Disposition attachment; filename="{order_id}_{user_id}.pdf"
 *   (contract L421; DESIGN U5 L162)
 * - %PDF magic-byte body (ADR-0002 requirement) via the REAL Step 4
 *   library (no lib mock — end-to-end route → service → pdfkit)
 * - PDF generation failure → 500 "PDF generation failed" (legacy
 *   _build_receipt_pdf L547-559 parity; cause logged, never leaked)
 * - Missing user row (unreachable under FK) → 500 (legacy L501-503 parity)
 * - DB failure → 500
 *
 * Mock pattern: cancel-send-otp-route.test.ts — vi.hoisted mutable
 * holders, static vi.mock for next/headers + session-version, vi.doMock
 * per test, route loaded dynamically after doMock (vi.resetModules()).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

// Session cookie value under test (undefined = absent).
const cookieToken = vi.hoisted(() => ({ value: undefined as string | undefined }));

// parseSession verdict + payload under test. role is loosely typed so the
// runtime role-gate test can feed a value outside "user" | "admin".
const sessionState = vi.hoisted(() => ({
  valid: true,
  payload: undefined as
    | { subject_id: string; role: string; session_version: number }
    | undefined,
}));

// isSessionPayloadCurrent verdict — false simulates a stale session_version.
const versionState = vi.hoisted(() => ({ current: true }));

// Pool mock state: routed result holders + captured queries + failure flag.
const dbState = vi.hoisted(() => ({
  orderRows: [] as Record<string, unknown>[],
  itemRows: [] as Record<string, unknown>[],
  userRows: [] as Record<string, unknown>[],
  boyRows: [] as Record<string, unknown>[],
  queries: [] as Array<{ sql: string; values: unknown[] }>,
  fail: false,
  /** Simulates the DB-side soft-delete filter on the orders query. */
  orderDeleted: false,
}));

// Rebuild the full query text with $n placeholders — exactly what
// postgres.js sends (orders-list-route.test.ts capturedSql helper).
function capturedSql(strings: TemplateStringsArray, values: unknown[]): string {
  return strings.reduce(
    (acc, part, i) => acc + part + (i < values.length ? `$${i + 1}` : ""),
    ""
  );
}

/** Route the pool mock's answer by SQL content (receipt-service queries). */
function routeRows(sql: string): unknown[] {
  if (sql.includes("FROM order_items")) return dbState.itemRows;
  if (sql.includes("FROM delivery_boys")) return dbState.boyRows;
  if (sql.includes("FROM orders")) {
    // The service filters soft-deleted rows in SQL; the mock applies the
    // same filter so the orderDeleted flag exercises the real 404 path.
    return sql.includes("deleted_at IS NULL") && dbState.orderDeleted
      ? []
      : dbState.orderRows;
  }
  if (sql.includes("FROM users")) return dbState.userRows;
  return [];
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

const USER_ID = "U0001";
const ADMIN_ID = "A0001";
const ORDER_ID = "ORD1001";

const userPayload = {
  subject_id: USER_ID,
  role: "user",
  session_version: 0,
};

const adminPayload = {
  subject_id: ADMIN_ID,
  role: "admin",
  session_version: 0,
};

/** A delivered order owned by USER_ID (all receipt-service columns). */
function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    order_id: ORDER_ID,
    user_id: USER_ID,
    total_amount: 250,
    delivery_slot: "07:00 AM - 08:00 AM",
    delivery_boy_id: null,
    status: "Delivered",
    created_at: new Date("2026-12-24T10:30:00Z"),
    ...overrides,
  };
}

function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    full_name: "Test Customer",
    phone: "9876543210",
    email: "customer@example.com",
    address: "12 Test Street, Test City",
    ...overrides,
  };
}

function itemRow(overrides: Record<string, unknown> = {}) {
  return {
    item_id: "V201",
    name: "Tomatoes",
    qty_g: 500,
    price_at_order: 50,
    ...overrides,
  };
}

function makePoolMock() {
  return Object.assign(
    vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = capturedSql(strings, values);
      dbState.queries.push({ sql, values });
      if (dbState.fail) throw new Error("db down");
      return routeRows(sql);
    }),
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

const reqStub = {} as NextRequest;

async function loadRoute() {
  vi.resetModules();
  const mod = await import(
    "@/app/api/orders/[order_id]/receipt/route"
  );
  return mod.GET;
}

/** Call GET with the order_id segment resolved. */
function callGet(
  GET: (req: NextRequest, ctx: { params: Promise<{ order_id: string }> }) => Promise<Response>,
  orderId = ORDER_ID
) {
  return GET(reqStub, { params: Promise.resolve({ order_id: orderId }) });
}

/** Response body as a Buffer (%PDF magic-byte checks). */
async function bodyBuffer(res: Response): Promise<Buffer> {
  return Buffer.from(await res.arrayBuffer());
}

beforeEach(() => {
  cookieToken.value = "valid-session-token";
  sessionState.valid = true;
  sessionState.payload = { ...userPayload };
  versionState.current = true;
  dbState.orderRows = [orderRow()];
  dbState.itemRows = [itemRow()];
  dbState.userRows = [customerRow()];
  dbState.boyRows = [];
  dbState.queries = [];
  dbState.fail = false;
  dbState.orderDeleted = false;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/session");
  vi.doUnmock("@/db");
  vi.doUnmock("@/server/receipt/receipt");
});

/** Install the standard per-test mocks (session + pool). */
function mockDeps(payload = sessionState.payload) {
  vi.doMock("@/lib/session", () => ({
    parseSession: vi.fn(async () => ({
      valid: sessionState.valid,
      payload: sessionState.valid ? payload : undefined,
    })),
  }));
  vi.doMock("@/db", () => ({ default: makePoolMock() }));
}

describe("GET /api/orders/[order_id]/receipt", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("401 Unauthorized when the session cookie is absent", async () => {
    cookieToken.value = undefined;
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Unauthorized",
    });
    expect(dbState.queries).toHaveLength(0); // no DB read
  });

  it("401 Unauthorized when the session token is invalid", async () => {
    sessionState.valid = false;
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Unauthorized",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("401 Session expired when session_version is stale (no DB read)", async () => {
    versionState.current = false;
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Session expired. Please log in again.",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("403 Login required for a role outside user/admin (defence-in-depth)", async () => {
    sessionState.payload = { ...userPayload, role: "boy" };
    mockDeps(sessionState.payload);
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Login required",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  // ── 403-vs-404 split (fail-closed ordering) ──────────────────────────

  it("404 Order not found for an unknown order", async () => {
    dbState.orderRows = [];
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order not found",
    });
  });

  it("404 for a soft-deleted order (SQL filter deleted_at IS NULL)", async () => {
    dbState.orderDeleted = true;
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order not found",
    });
    // The filter must be present in the issued SQL, not just in the mock.
    expect(dbState.queries[0].sql).toContain("deleted_at IS NULL");
  });

  it("403 Order does not belong to this user for a foreign user (N1 closed)", async () => {
    dbState.orderRows = [orderRow({ user_id: "U9999" })];
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order does not belong to this user",
    });
    // Fail-closed: the ownership check stops before customer/item queries.
    expect(dbState.queries).toHaveLength(1);
  });

  it("404 wins over 403 for a foreign user on an unknown order", async () => {
    dbState.orderRows = [];
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(404); // cannot probe order state
  });

  // ── Success: owner ───────────────────────────────────────────────────

  it("200 PDF for the owner with contract headers and %PDF body", async () => {
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe(
      `attachment; filename="${ORDER_ID}_${USER_ID}.pdf"`
    );

    const body = await bodyBuffer(res);
    // ADR-0002: %PDF magic-byte assertion on the real library output.
    expect(body.subarray(0, 4).toString("ascii")).toBe("%PDF");
    expect(body.length).toBeGreaterThan(1000);
  });

  it("resolves the delivery boy when assigned (boy row query)", async () => {
    dbState.orderRows = [orderRow({ delivery_boy_id: "B0001" })];
    dbState.boyRows = [{ name: "Ravi", phone: "9000000001" }];
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(200);
    const boyQuery = dbState.queries.find((q) =>
      q.sql.includes("FROM delivery_boys")
    );
    expect(boyQuery).toBeDefined();
    expect(boyQuery?.values).toContain("B0001");
  });

  // ── Success: admin (owner-or-admin, contract L419) ───────────────────

  it("200 PDF for an admin on any order", async () => {
    dbState.orderRows = [orderRow({ user_id: "U9999" })]; // foreign to session
    mockDeps({ ...adminPayload });
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe(
      `attachment; filename="${ORDER_ID}_U9999.pdf"`
    );
    const body = await bodyBuffer(res);
    expect(body.subarray(0, 4).toString("ascii")).toBe("%PDF");
  });

  // ── Failure paths ────────────────────────────────────────────────────

  it("500 PDF generation failed when generation throws (cause not leaked)", async () => {
    vi.doMock("@/server/receipt/receipt", () => ({
      generateReceiptBuffer: vi.fn(async () => {
        throw new Error("font file missing");
      }),
    }));
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(500);
    const json = (await res.json()) as { status: string; message: string };
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("PDF generation failed");
    expect(JSON.stringify(json)).not.toContain("font file missing");
  });

  it("500 Internal server error when the user row is missing (legacy L501-503)", async () => {
    dbState.userRows = [];
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Internal server error",
    });
  });

  it("500 Internal server error on DB failure", async () => {
    dbState.fail = true;
    mockDeps();
    const GET = await loadRoute();
    const res = await callGet(GET);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Internal server error",
    });
  });
});
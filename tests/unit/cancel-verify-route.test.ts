/**
 * Unit tests for POST /api/orders/[order_id]/cancel/verify
 *
 * Covers AC-3 (contract L407-413):
 * - Session 401s (missing / invalid / stale session_version — no DB read)
 * - Role gate: non user/admin → 403 "Login required"
 * - Body: invalid JSON → 400; missing/non-string otp → 400 "OTP is required"
 * - Flow cookie (AC-3.11): missing / invalid / expired → 401
 * - OTP lookup by order+role-scoped full key (PD-4): missing record and
 *   expired record → 400; attempts ≥ 5 → 429; wrong code → increment + 400
 * - T014 RE-CHECK at verify time: ownership 403, status 400, 404
 * - Happy path: exact success shape, stock restore per is_free table,
 *   OTP record deleted (single-use), flow cookie cleared on issuer path
 * - N25 exactly-once: second verify → 400; concurrent race (guard count 0)
 *   → 400 with the OTP record NOT consumed
 * - Admin may verify any order (role-scoped flow key)
 * - DB failure → 500
 *
 * Mock pattern: cancel-send-otp-route.test.ts — vi.hoisted mutable holders,
 * static vi.mock for next/headers + session-version, vi.doMock per test,
 * vi.resetModules + dynamic import in loadRoute(). The pool mock routes by
 * SQL content; DELETE FROM otp_verifications clears the stateful record
 * holder, simulating single-use consumption for the exactly-once test.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";
import { hashOtp } from "@/lib/otp";

// Cookie values under test (undefined = absent).
const cookieState = vi.hoisted(() => ({
  session: undefined as string | undefined,
  flow: undefined as string | undefined,
}));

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
// otpRecord is STATEFUL: the DELETE handler clears it (single-use).
const dbState = vi.hoisted(() => ({
  orderRows: [] as Record<string, unknown>[],
  itemRows: [] as Record<string, unknown>[],
  otpRecord: undefined as Record<string, unknown> | undefined,
  // Affected-row count the transactional status guard sees (0 simulates
  // the N25 concurrent-cancel race).
  beginStatusCount: 1,
  queries: [] as Array<{ sql: string; values: unknown[] }>,
  beginQueries: [] as Array<{ sql: string; values: unknown[] }>,
  fail: false,
}));

// parseFlowCookie verdict under test. null covers BOTH tampered and
// expired cookies — parseFlowCookie conflates them (flow-cookie.ts L132).
const flowState = vi.hoisted(() => ({
  parseResult: {
    token: "client-token-abc",
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  } as { token: string; expiresAt: Date } | null,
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

/** Route the pool mock's answer by SQL content (order matters). */
function routeRows(sql: string): unknown[] {
  if (sql.includes("DELETE FROM otp_verifications")) {
    // Single-use consumption: the next lookup finds nothing.
    dbState.otpRecord = undefined;
    return [];
  }
  if (sql.includes("UPDATE otp_verifications")) return []; // attempts increment
  if (sql.includes("FROM otp_verifications")) {
    return dbState.otpRecord ? [dbState.otpRecord] : [];
  }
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
        async (cb: (tx: ReturnType<typeof makeTxMock>) => Promise<unknown>) =>
          cb(tx)
      ),
      on: vi.fn(),
      end: vi.fn(),
    }
  );
}

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      if (name === "fp_session" && cookieState.session !== undefined) {
        return { value: cookieState.session };
      }
      if (name === "fp_flow" && cookieState.flow !== undefined) {
        return { value: cookieState.flow };
      }
      return undefined;
    },
  })),
}));

vi.mock("@/lib/session-version", () => ({
  isSessionPayloadCurrent: vi.fn(async () => versionState.current),
}));

const USER_ID = "U0001";
const ADMIN_ID = "A0001";
const ORDER_ID = "ORD1001";

// Real OTP material — @/lib/otp is NOT mocked (pure crypto); the route's
// verifyOtpCode runs against this genuine salted hash.
const OTP_CODE = "123456";
const OTP_SALT = "b".repeat(32);
const OTP_HASH = hashOtp(OTP_CODE, OTP_SALT);
const FLOW_TOKEN = "client-token-abc";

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

/** An Order Placed order owned by USER_ID. */
function placedOrder(overrides: Record<string, unknown> = {}) {
  return {
    order_id: ORDER_ID,
    user_id: USER_ID,
    status: "Order Placed",
    ...overrides,
  };
}

/** A valid, unexpired cancel OTP record. */
function otpRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    otp_hash: OTP_HASH,
    otp_salt: OTP_SALT,
    expires_at: new Date(Date.now() + 10 * 60 * 1000),
    attempts: 0,
    ...overrides,
  };
}

/** Items spanning the restore branches (free VF + paid V). */
const MIXED_ITEM_ROWS = [
  { item_id: "VF0001", name: "Freebie", qty_g: 100, price_at_order: 0, is_free: true },
  { item_id: "V0001", name: "Paid Veg", qty_g: 250, price_at_order: 50, is_free: false },
];

function makeReq(body: unknown) {
  return { json: async () => body } as unknown as NextRequest;
}

async function loadRoute() {
  vi.resetModules();
  const mod = await import(
    "@/app/api/orders/[order_id]/cancel/verify/route"
  );
  return mod.POST;
}

type PostFn = (
  req: NextRequest,
  ctx: { params: Promise<{ order_id: string }> }
) => Promise<Response>;

/** Call POST with a JSON body and the order_id segment resolved. */
function callPost(
  POST: PostFn,
  body: unknown = { otp: OTP_CODE },
  orderId = ORDER_ID
) {
  return POST(makeReq(body), { params: Promise.resolve({ order_id: orderId }) });
}

function otpSelectQuery() {
  return dbState.queries.find(
    (q) => q.sql.includes("SELECT") && q.sql.includes("FROM otp_verifications")
  );
}

function otpDeleteQuery() {
  return dbState.queries.find((q) =>
    q.sql.includes("DELETE FROM otp_verifications")
  );
}

function attemptsUpdateQuery() {
  return dbState.queries.find((q) =>
    q.sql.includes("UPDATE otp_verifications SET attempts")
  );
}

beforeEach(() => {
  cookieState.session = "valid-session-token";
  cookieState.flow = "valid-signed-flow-cookie";
  sessionState.valid = true;
  sessionState.payload = { ...userPayload };
  versionState.current = true;
  dbState.orderRows = [placedOrder()];
  dbState.itemRows = MIXED_ITEM_ROWS.map((row) => ({ ...row }));
  dbState.otpRecord = otpRecord();
  dbState.beginStatusCount = 1;
  dbState.queries = [];
  dbState.beginQueries = [];
  dbState.fail = false;
  flowState.parseResult = {
    token: FLOW_TOKEN,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/session");
  vi.doUnmock("@/db");
  vi.doUnmock("@/lib/flow-cookie");
});

/** Install the standard per-test mocks (session + libs); pool mock varies. */
function mockDeps(payload = sessionState.payload) {
  vi.doMock("@/lib/session", () => ({
    parseSession: vi.fn(async () => ({
      valid: sessionState.valid,
      payload: sessionState.valid ? payload : undefined,
    })),
  }));
  vi.doMock("@/db", () => ({ default: makePoolMock() }));
  vi.doMock("@/lib/flow-cookie", () => ({
    parseFlowCookie: vi.fn(async () => flowState.parseResult),
  }));
}

describe("POST /api/orders/[order_id]/cancel/verify", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("returns 401 when no session cookie", async () => {
    cookieState.session = undefined;
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Unauthorized",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("returns 401 when the session is invalid", async () => {
    sessionState.valid = false;
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Unauthorized",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("returns 401 with the session-expired message when session_version is stale", async () => {
    versionState.current = false;
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Session expired. Please log in again.",
    });
    // Rejected before any data read (checkout/verify L63-70 pattern).
    expect(dbState.queries).toHaveLength(0);
  });

  it("returns 403 Login required for a role outside user/admin", async () => {
    mockDeps({ subject_id: USER_ID, role: "boy", session_version: 0 });

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Login required",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  // ── Request body ─────────────────────────────────────────────────────

  it("returns 400 for an invalid request body", async () => {
    mockDeps();
    const POST = await loadRoute();

    const badReq = {
      json: async () => {
        throw new Error("not json");
      },
    } as unknown as NextRequest;
    const res = await POST(badReq, {
      params: Promise.resolve({ order_id: ORDER_ID }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Invalid request body",
    });
  });

  it("returns 400 when the OTP is missing", async () => {
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST, {});

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "OTP is required",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("treats a non-string OTP as missing (fail closed)", async () => {
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST, { otp: 123456 });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "OTP is required",
    });
  });

  // ── Flow cookie (AC-3.11) ────────────────────────────────────────────

  it("returns 401 when the flow cookie is missing", async () => {
    cookieState.flow = undefined;
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Missing flow cookie. Please request a new OTP.",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("returns 401 when the flow cookie is invalid (tampered signature)", async () => {
    // parseFlowCookie returns null for signature mismatch.
    flowState.parseResult = null;
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Invalid flow cookie. Please start over.",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  it("returns 401 when the flow cookie is expired", async () => {
    // parseFlowCookie conflates expiry with invalid (flow-cookie.ts L132)
    // — both surface as null → the same 401.
    flowState.parseResult = null;
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Invalid flow cookie. Please start over.",
    });
  });

  // ── OTP record lifecycle ─────────────────────────────────────────────

  it("returns 400 when no OTP record matches the order-scoped full key", async () => {
    dbState.otpRecord = undefined;
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "OTP expired or not found. Please request a new OTP.",
    });
  });

  it("looks the OTP up by the order+role-scoped full key (PD-4)", async () => {
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(200);
    const select = otpSelectQuery();
    expect(select).toBeDefined();
    expect(select!.sql).toContain("WHERE full_key = $1");
    expect(select!.values).toEqual([`${FLOW_TOKEN}:cancel_order:user:${ORDER_ID}`]);
  });

  it("returns 400 when the OTP record is expired", async () => {
    dbState.otpRecord = otpRecord({
      expires_at: new Date(Date.now() - 60 * 1000),
    });
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "OTP expired or not found. Please request a new OTP.",
    });
  });

  it("returns 429 after 5 failed attempts (before re-verifying)", async () => {
    dbState.otpRecord = otpRecord({ attempts: 5 });
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Too many attempts. Please request a new OTP.",
    });
    // Rejected before the OTP comparison — no increment, no re-check.
    expect(attemptsUpdateQuery()).toBeUndefined();
    expect(dbState.queries).toHaveLength(1); // the OTP SELECT only
  });

  it("returns 400 and increments attempts on a wrong OTP", async () => {
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST, { otp: "000000" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Incorrect OTP. Please try again.",
    });
    // AC-3.12: each failure increments the counter (verify-otp L139).
    const increment = attemptsUpdateQuery();
    expect(increment).toBeDefined();
    expect(increment!.values).toEqual([7]);
    // No cancel side-effects on a wrong code.
    expect(otpDeleteQuery()).toBeUndefined();
  });

  // ── T014 re-check at verify time ─────────────────────────────────────

  it("re-checks ownership at verify time — foreign order → 403", async () => {
    dbState.orderRows = [placedOrder({ user_id: "U9999" })];
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order does not belong to this user",
    });
    // Rejected before the transaction.
    expect(dbState.beginQueries).toHaveLength(0);
  });

  it("re-checks status at verify time — not Order Placed → 400", async () => {
    dbState.orderRows = [placedOrder({ status: "Delivered" })];
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Only Order Placed orders can be cancelled",
    });
    expect(dbState.beginQueries).toHaveLength(0);
  });

  it("returns 404 when the order vanished at verify time", async () => {
    dbState.orderRows = [];
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order not found",
    });
  });

  // ── Happy path (user role) ───────────────────────────────────────────

  it("cancels the order, restores stock, consumes the OTP, and clears the flow cookie", async () => {
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(200);
    // Success shape EXACTLY per contract L407-413 (AC-3.15).
    expect(await res.json()).toEqual({
      status: "SUCCESS",
      message: "Order cancelled",
    });

    // ONE transaction: guarded status flip + stock restore (AC-3.14).
    expect(dbState.beginQueries).toHaveLength(3);
    const statusUpdate = flatSql(dbState.beginQueries[0].sql);
    expect(statusUpdate).toContain("UPDATE orders SET status = 'Cancelled'");
    expect(statusUpdate).toContain(
      "WHERE order_id = $1 AND status = 'Order Placed'"
    );
    expect(dbState.beginQueries[0].values).toEqual([ORDER_ID]);
    const freeRestore = flatSql(dbState.beginQueries[1].sql);
    expect(freeRestore).toContain("UPDATE free_items SET stock_g = stock_g + $1");
    expect(freeRestore).toContain("WHERE vf_id = $2");
    expect(dbState.beginQueries[1].values).toEqual([100, "VF0001"]);
    const productRestore = flatSql(dbState.beginQueries[2].sql);
    expect(productRestore).toContain("UPDATE products SET stock_g = stock_g + $1");
    expect(productRestore).toContain("WHERE veg_id = $2");
    expect(dbState.beginQueries[2].values).toEqual([250, "V0001"]);

    // Single-use consumption (AC-3.12): the OTP record is deleted.
    const del = otpDeleteQuery();
    expect(del).toBeDefined();
    expect(del!.values).toEqual([7]);

    // Flow cookie cleared on the ISSUER path (PD-4; RFC 6265 identity).
    const setCookie = res.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("fp_flow=;");
    expect(setCookie).toContain("Path=/api/orders");
    expect(setCookie).toContain("Max-Age=0");
  });

  // ── Admin role ───────────────────────────────────────────────────────

  it("admin may verify any order; the flow key carries the admin role", async () => {
    dbState.orderRows = [placedOrder({ user_id: "U9999" })]; // foreign — admin allowed
    mockDeps(adminPayload);

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "SUCCESS",
      message: "Order cancelled",
    });
    const select = otpSelectQuery();
    expect(select!.values).toEqual([
      `${FLOW_TOKEN}:cancel_order:admin:${ORDER_ID}`,
    ]);
  });

  // ── N25 exactly-once ─────────────────────────────────────────────────

  it("rejects a second verify with 400 — the OTP record was consumed", async () => {
    mockDeps();
    const POST = await loadRoute();

    // First verify: success (the mock's DELETE clears the record holder).
    const first = await callPost(POST);
    expect(first.status).toBe(200);
    expect(dbState.otpRecord).toBeUndefined();

    // Second verify: no record left → 400 (AC-3 test list: exactly-once).
    const second = await callPost(POST);
    expect(second.status).toBe(400);
    expect(await second.json()).toEqual({
      status: "ERROR",
      message: "OTP expired or not found. Please request a new OTP.",
    });
  });

  it("maps the concurrent-cancel race to 400 without consuming the OTP", async () => {
    dbState.beginStatusCount = 0; // concurrent cancel committed between pre-check and tx
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Only Order Placed orders can be cancelled",
    });
    // The transaction ran (guard rolled back) but the flow was NOT consumed.
    expect(dbState.beginQueries).toHaveLength(1);
    expect(otpDeleteQuery()).toBeUndefined();
    expect(dbState.otpRecord).toBeDefined();
  });

  // ── Failure paths ────────────────────────────────────────────────────

  it("returns 500 on database failure", async () => {
    dbState.fail = true;
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Internal server error",
    });
  });
});
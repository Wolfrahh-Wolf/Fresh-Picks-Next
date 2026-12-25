/**
 * Unit tests for POST /api/orders/[order_id]/receipt/email
 *
 * Covers AC-5 (contract L425-431):
 * - Session 401s (missing / invalid / stale session_version — no DB read)
 * - USER-ROLE-ONLY gate: admin AND any other role → 403 "Login required"
 *   (legacy main_routes.py L1915 bare 403; contract L427/L431 message)
 * - 403-vs-404 split (fail-closed ordering): unknown → 404; foreign user
 *   → 403 "Order does not belong to this user"
 * - No valid email (empty / malformed after trim) → 400 "No valid email
 *   found for this order" (contract L429); whitespace-padded valid email
 *   is trimmed (legacy L1928 strip parity)
 * - Success shape EXACTLY {status:"SUCCESS", message:"Email sent",
 *   user_email} (contract L429)
 * - Mailer capture: subject "FreshPicks Receipt - {order_id}", legacy
 *   body text, attachment filename "{order_id}_receipt.pdf" (legacy
 *   L1946) with a real %PDF body (PD-7 attachments + real Step 4 lib)
 * - PD-5: mailer ERROR result → 502; mailer throw (e.g. config
 *   validation) → 502 — never silent success, never 500
 * - PDF generation failure → 500 "PDF generation failed"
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
// role-gate tests can feed values outside "user" | "admin".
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

// sendEmail recorder + verdict under test (stub failure injection).
const mailState = vi.hoisted(() => ({
  result: { status: "SUCCESS", message: "Email sent" } as {
    status: "SUCCESS" | "ERROR";
    message: string;
  },
  throwErr: undefined as Error | undefined,
  calls: [] as Array<Record<string, unknown>>,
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
    "@/app/api/orders/[order_id]/receipt/email/route"
  );
  return mod.POST;
}

/** Call POST with the order_id segment resolved. */
function callPost(
  POST: (req: NextRequest, ctx: { params: Promise<{ order_id: string }> }) => Promise<Response>,
  orderId = ORDER_ID
) {
  return POST(reqStub, { params: Promise.resolve({ order_id: orderId }) });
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
  mailState.result = { status: "SUCCESS", message: "Email sent" };
  mailState.throwErr = undefined;
  mailState.calls = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/session");
  vi.doUnmock("@/db");
  vi.doUnmock("@/lib/mailer");
  vi.doUnmock("@/server/receipt/receipt");
});

/** Install the standard per-test mocks (session + pool + mailer). */
function mockDeps(payload = sessionState.payload) {
  vi.doMock("@/lib/session", () => ({
    parseSession: vi.fn(async () => ({
      valid: sessionState.valid,
      payload: sessionState.valid ? payload : undefined,
    })),
  }));
  vi.doMock("@/db", () => ({ default: makePoolMock() }));
  vi.doMock("@/lib/mailer", () => ({
    sendEmail: vi.fn(async (options: Record<string, unknown>) => {
      mailState.calls.push(options);
      if (mailState.throwErr) throw mailState.throwErr;
      return mailState.result;
    }),
  }));
}

describe("POST /api/orders/[order_id]/receipt/email", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("401 Unauthorized when the session cookie is absent", async () => {
    cookieToken.value = undefined;
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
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
    const POST = await loadRoute();
    const res = await callPost(POST);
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
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Session expired. Please log in again.",
    });
    expect(dbState.queries).toHaveLength(0);
  });

  // ── Role gate: user-role-only ────────────────────────────────────────

  it("403 Login required for an admin session (contract L427/L431)", async () => {
    mockDeps({ ...adminPayload });
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Login required",
    });
    expect(dbState.queries).toHaveLength(0); // rejected before any read
    expect(mailState.calls).toHaveLength(0);
  });

  it("403 Login required for a role outside user/admin (defence-in-depth)", async () => {
    sessionState.payload = { ...userPayload, role: "boy" };
    mockDeps(sessionState.payload);
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Login required",
    });
  });

  // ── 403-vs-404 split (fail-closed ordering) ──────────────────────────

  it("404 Order not found for an unknown order", async () => {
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

  it("404 for a soft-deleted order (SQL filter deleted_at IS NULL)", async () => {
    dbState.orderDeleted = true;
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(404);
    expect(dbState.queries[0].sql).toContain("deleted_at IS NULL");
  });

  it("403 Order does not belong to this user for a foreign user", async () => {
    dbState.orderRows = [orderRow({ user_id: "U9999" })];
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order does not belong to this user",
    });
    expect(dbState.queries).toHaveLength(1); // stops before further reads
    expect(mailState.calls).toHaveLength(0);
  });

  // ── Recipient email validation ───────────────────────────────────────

  it("400 No valid email found for this order when the email is empty", async () => {
    dbState.userRows = [customerRow({ email: "" })];
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "No valid email found for this order",
    });
    expect(mailState.calls).toHaveLength(0); // no PDF, no send
  });

  it("400 No valid email found for this order when the email is malformed", async () => {
    dbState.userRows = [customerRow({ email: "not-an-email" })];
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "No valid email found for this order",
    });
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("200 exact success shape and captured send with PDF attachment", async () => {
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(200);
    // Contract L429: success shape EXACTLY.
    expect(await res.json()).toEqual({
      status: "SUCCESS",
      message: "Email sent",
      user_email: "customer@example.com",
    });

    expect(mailState.calls).toHaveLength(1);
    const call = mailState.calls[0];
    expect(call.to).toBe("customer@example.com");
    expect(call.subject).toBe(`FreshPicks Receipt - ${ORDER_ID}`);
    // Legacy body parity (main_routes.py L1937).
    expect(call.text).toContain("Dear Test Customer");
    expect(call.text).toContain(`order ${ORDER_ID} attached`);
    expect(call.text).toContain("Regards,\nFreshPicks");

    // PD-7 attachment (legacy L1946 filename) with a real %PDF body.
    const attachments = call.attachments as Array<{
      filename: string;
      content: Buffer;
    }>;
    expect(attachments).toHaveLength(1);
    expect(attachments[0].filename).toBe(`${ORDER_ID}_receipt.pdf`);
    expect(Buffer.isBuffer(attachments[0].content)).toBe(true);
    expect(
      attachments[0].content.subarray(0, 4).toString("ascii")
    ).toBe("%PDF");
  });

  it("trims a whitespace-padded email before sending (legacy strip parity)", async () => {
    dbState.userRows = [customerRow({ email: "  customer@example.com  " })];
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "SUCCESS",
      message: "Email sent",
      user_email: "customer@example.com",
    });
    expect(mailState.calls[0].to).toBe("customer@example.com");
  });

  // ── PD-5: mailer failure → 502, never silent, never 500 ──────────────

  it("502 when the mailer returns an ERROR result (stub failure injection)", async () => {
    mailState.result = { status: "ERROR", message: "SMTP connection refused" };
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(502);
    const json = (await res.json()) as { status: string; message: string };
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe(
      "Failed to send receipt email. Please try again later."
    );
    expect(JSON.stringify(json)).not.toContain("SMTP connection refused");
  });

  it("502 when the mailer throws (e.g. config validation) — never 500", async () => {
    mailState.throwErr = new Error("invalid mailer config");
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Failed to send receipt email. Please try again later.",
    });
  });

  // ── Other failure paths ──────────────────────────────────────────────

  it("500 PDF generation failed when generation throws (cause not leaked)", async () => {
    vi.doMock("@/server/receipt/receipt", () => ({
      generateReceiptBuffer: vi.fn(async () => {
        throw new Error("font file missing");
      }),
    }));
    mockDeps();
    const POST = await loadRoute();
    const res = await callPost(POST);
    expect(res.status).toBe(500);
    const json = (await res.json()) as { status: string; message: string };
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("PDF generation failed");
    expect(JSON.stringify(json)).not.toContain("font file missing");
    expect(mailState.calls).toHaveLength(0); // never sends without a PDF
  });

  it("500 Internal server error on DB failure", async () => {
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
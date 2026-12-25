/**
 * Unit tests for POST /api/orders/[order_id]/cancel/send-otp
 *
 * Covers AC-2 (contract L395-405):
 * - Session 401s (missing / invalid / stale session_version — no DB read)
 * - Role gate: non user/admin → 403 "Login required"
 * - Guard matrix via cancel-service: 404 unknown, 403 foreign (ownership
 *   BEFORE status — fail-closed ordering), 400 not Order Placed
 * - Recipient resolution: user → order's customer email (400 when missing
 *   or malformed); admin → the admin's OWN email
 * - Rate limit: exceeded → 429, Redis-down (temporary) → 503
 * - OTP storage: purpose cancel_order, reference order_id, full_key
 *   `${clientToken}:cancel_order:${role}:${orderId}`, salted hash, 10-min
 *   expiry, attempts 0
 * - Signed fp_flow cookie with Path=/api/orders (PD-4) + HttpOnly/Secure/
 *   SameSite=Lax
 * - Success shape EXACTLY {status, message, user_email} (AC-2.10)
 * - Mailer failure is non-fatal (register precedent)
 * - DB failure → 500
 *
 * Mock pattern: orders-list-route.test.ts — vi.hoisted mutable holders,
 * static vi.mock for next/headers + session-version, vi.doMock per test,
 * vi.resetModules + dynamic import in loadRoute(). The pool mock routes by
 * SQL content (the handler issues several queries in sequence) and rebuilds
 * the full query text with $n placeholders (capturedSql).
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
  adminRows: [] as Record<string, unknown>[],
  queries: [] as Array<{ sql: string; values: unknown[] }>,
  fail: false,
}));

// otpSendRateLimit verdict under test.
const rateState = vi.hoisted(() => ({
  result: { allowed: true, retryAfter: 0 } as {
    allowed: boolean;
    retryAfter: number;
    temporary?: boolean;
  },
  calls: [] as Array<[string, string]>,
}));

// sendOtpCancelOrderEmail recorder + success flag.
const emailState = vi.hoisted(() => ({
  success: true,
  error: undefined as string | undefined,
  calls: [] as Array<{
    email: string;
    otp: string;
    reference: string;
    fullName?: string;
  }>,
}));

// signFlowCookie recorder — returns a deterministic signed-looking value.
const flowState = vi.hoisted(() => ({
  calls: [] as Array<{ token: string; expiresAt: Date }>,
}));

// Rebuild the full query text with $n placeholders — exactly what
// postgres.js sends (orders-list-route.test.ts capturedSql helper).
function capturedSql(strings: TemplateStringsArray, values: unknown[]): string {
  return strings.reduce(
    (acc, part, i) => acc + part + (i < values.length ? `$${i + 1}` : ""),
    ""
  );
}

/** Route the pool mock's answer by SQL content. */
function routeRows(sql: string): unknown[] {
  if (sql.includes("FROM order_items")) return dbState.itemRows;
  if (sql.includes("FROM orders")) return dbState.orderRows;
  if (sql.includes("FROM users")) return dbState.userRows;
  if (sql.includes("FROM admins")) return dbState.adminRows;
  return []; // INSERT INTO otp_verifications and anything else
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

/** An Order Placed order owned by USER_ID. */
function placedOrder(overrides: Record<string, unknown> = {}) {
  return {
    order_id: ORDER_ID,
    user_id: USER_ID,
    status: "Order Placed",
    ...overrides,
  };
}

function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    full_name: "Test Customer",
    email: "customer@example.com",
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
    "@/app/api/orders/[order_id]/cancel/send-otp/route"
  );
  return mod.POST;
}

/** Call POST with the order_id segment resolved. */
function callPost(POST: (req: NextRequest, ctx: { params: Promise<{ order_id: string }> }) => Promise<Response>, orderId = ORDER_ID) {
  return POST(reqStub, { params: Promise.resolve({ order_id: orderId }) });
}

/** The captured otp_verifications INSERT (values in column order). */
function otpInsert() {
  const insert = dbState.queries.find((q) =>
    q.sql.includes("INSERT INTO otp_verifications")
  );
  return insert;
}

beforeEach(() => {
  cookieToken.value = "valid-session-token";
  sessionState.valid = true;
  sessionState.payload = { ...userPayload };
  versionState.current = true;
  dbState.orderRows = [placedOrder()];
  dbState.itemRows = [];
  dbState.userRows = [customerRow()];
  dbState.adminRows = [{ email: "admin@example.com" }];
  dbState.queries = [];
  dbState.fail = false;
  rateState.result = { allowed: true, retryAfter: 0 };
  rateState.calls = [];
  emailState.success = true;
  emailState.error = undefined;
  emailState.calls = [];
  flowState.calls = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/session");
  vi.doUnmock("@/db");
  vi.doUnmock("@/lib/rate-limit");
  vi.doUnmock("@/lib/auth/otp-email");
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
  vi.doMock("@/lib/rate-limit", () => ({
    otpSendRateLimit: vi.fn(async (email: string, purpose: string) => {
      rateState.calls.push([email, purpose]);
      return rateState.result;
    }),
  }));
  vi.doMock("@/lib/auth/otp-email", () => ({
    sendOtpCancelOrderEmail: vi.fn(
      async (
        email: string,
        otp: string,
        reference: string,
        fullName?: string
      ) => {
        emailState.calls.push({ email, otp, reference, fullName });
        return { success: emailState.success, error: emailState.error };
      }
    ),
  }));
  vi.doMock("@/lib/flow-cookie", () => ({
    signFlowCookie: vi.fn(async (token: string, expiresAt: Date) => {
      flowState.calls.push({ token, expiresAt });
      return `mockb64.${"a".repeat(8)}`;
    }),
  }));
}

describe("POST /api/orders/[order_id]/cancel/send-otp", () => {
  // ── Session validation ───────────────────────────────────────────────

  it("returns 401 when no session cookie", async () => {
    cookieToken.value = undefined;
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

  // ── Guard matrix (cancel-service) ────────────────────────────────────

  it("returns 404 for an unknown order", async () => {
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

  it("returns 403 for a foreign order — ownership checked before status", async () => {
    // Foreign AND not Order Placed: fail-closed ordering must yield 403.
    dbState.orderRows = [placedOrder({ user_id: "U9999", status: "Delivered" })];
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order does not belong to this user",
    });
  });

  it("returns 400 when the order is not Order Placed", async () => {
    dbState.orderRows = [placedOrder({ status: "Out for Delivery" })];
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Only Order Placed orders can be cancelled",
    });
    // Rejected before any recipient lookup / rate limit / OTP insert.
    expect(dbState.queries).toHaveLength(1); // order SELECT only (items not loaded)
    expect(rateState.calls).toHaveLength(0);
  });

  // ── Recipient resolution ─────────────────────────────────────────────

  it("returns 400 when the customer has no valid email (missing row)", async () => {
    dbState.userRows = [];
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "No valid email found for this order",
    });
    expect(rateState.calls).toHaveLength(0);
  });

  it("returns 400 when the customer email is malformed", async () => {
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

  // ── Rate limit ───────────────────────────────────────────────────────

  it("returns 429 when the 3/hr send limit is exceeded", async () => {
    rateState.result = { allowed: false, retryAfter: 120 };
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Too many OTP requests. Try again in 1 hour.",
    });
    // Rate limit keyed on recipient email + cancel_order purpose (AC-2.7).
    expect(rateState.calls).toEqual([["customer@example.com", "cancel_order"]]);
    expect(otpInsert()).toBeUndefined();
  });

  it("returns 503 when Redis is down (fail-closed temporary)", async () => {
    rateState.result = { allowed: false, retryAfter: 300, temporary: true };
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Service temporarily unavailable. Please try again later.",
    });
    expect(otpInsert()).toBeUndefined();
  });

  // ── Happy path (user role) ───────────────────────────────────────────

  it("stores the cancel OTP, emails the customer, and sets the fp_flow cookie", async () => {
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(200);
    // Success shape EXACTLY per contract L399-405 (AC-2.10).
    expect(await res.json()).toEqual({
      status: "SUCCESS",
      message: "Cancellation OTP sent successfully",
      user_email: "customer@example.com",
    });

    // OTP row (AC-2.8): the INSERT binds 8 values; purpose + attempts are
    // SQL literals, exactly like register L209-212.
    const insert = otpInsert();
    expect(insert).toBeDefined();
    const [
      clientToken,
      flowKey,
      fullKey,
      otpHash,
      otpSalt,
      recipient,
      reference,
      expiresAt,
    ] = insert!.values as [
      string, string, string, string, string, string, string, Date
    ];
    expect(insert!.sql).toContain(
      "VALUES ($1, $2, $3, $4, $5, $6, 'cancel_order', $7, $8, 0)"
    );
    expect(reference).toBe(ORDER_ID);
    expect(flowKey).toBe(`cancel_order:user:${ORDER_ID}`);
    expect(fullKey).toBe(`${clientToken}:${flowKey}`);
    expect(recipient).toBe("customer@example.com");
    expect(otpHash).toMatch(/^[0-9a-f]{64}$/); // SHA-256 hex of salt:otp
    expect(otpSalt).toMatch(/^[0-9a-f]{32}$/);
    expect(expiresAt).toBeInstanceOf(Date);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());

    // Email (AC-2.8): customer email, 6-digit OTP, reference = order_id,
    // customer full name for the template.
    expect(emailState.calls).toHaveLength(1);
    expect(emailState.calls[0].email).toBe("customer@example.com");
    expect(emailState.calls[0].otp).toMatch(/^\d{6}$/);
    expect(emailState.calls[0].reference).toBe(ORDER_ID);
    expect(emailState.calls[0].fullName).toBe("Test Customer");

    // Flow cookie (AC-2.9 / PD-4): signed value + Path=/api/orders.
    expect(flowState.calls).toHaveLength(1);
    expect(flowState.calls[0].token).toBe(clientToken);
    const setCookie = res.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("fp_flow=mockb64.");
    expect(setCookie).toContain("Path=/api/orders");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Expires=");
  });

  // ── Admin role ───────────────────────────────────────────────────────

  it("admin may cancel any order; the OTP goes to the admin's own email", async () => {
    // Foreign order (owned by another user) — admin allowed (contract L397).
    dbState.orderRows = [placedOrder({ user_id: "U9999" })];
    mockDeps(adminPayload);

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "SUCCESS",
      message: "Cancellation OTP sent successfully",
      user_email: "admin@example.com",
    });

    // Admin email looked up by the session's admin_id.
    const adminQuery = dbState.queries.find((q) => q.sql.includes("FROM admins"));
    expect(adminQuery).toBeDefined();
    expect(adminQuery!.values).toContain(ADMIN_ID);

    const insert = otpInsert();
    const values = insert!.values as unknown[];
    expect(values[1]).toBe(`cancel_order:admin:${ORDER_ID}`);
    expect(values[5]).toBe("admin@example.com");
    expect(rateState.calls).toEqual([["admin@example.com", "cancel_order"]]);
  });

  // ── Failure paths ────────────────────────────────────────────────────

  it("still returns success when the OTP email fails (register precedent)", async () => {
    emailState.success = false;
    emailState.error = "smtp down";
    mockDeps();

    const POST = await loadRoute();
    const res = await callPost(POST);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "SUCCESS",
      message: "Cancellation OTP sent successfully",
      user_email: "customer@example.com",
    });
    // The OTP row + cookie are still issued — resend is available.
    expect(otpInsert()).toBeDefined();
    expect(res.headers.get("Set-Cookie")).toContain("Path=/api/orders");
  });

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

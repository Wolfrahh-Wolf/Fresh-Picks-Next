/**
 * Unit tests for POST /api/auth/register
 *
 * Covers:
 * - Validation: missing fields, invalid email, weak password (400)
 * - Conflict: username already taken (409)
 * - Success: OTP generated, flow cookie set (200)
 *   (FU3 commit 5, D8: fp_flow cookie is signed — round-trip pinned)
 * - Regression (FU2-d): users INSERT allocates a spec-compliant U####
 *   user_id via max-scan (FR-036 / DB.md:243) with retry-once on PK conflict
 * - Rate limit: 3 sends/hour (429)
 * - Redis error: 503
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { POST } from "@/app/api/auth/register/route";
import type { NextRequest } from "next/server";
import { parseFlowCookie } from "@/lib/flow-cookie";

// ── Env setup ──────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "development");
  process.env.SESSION_HMAC_SECRET = "a".repeat(64);
  process.env.FREEBIE_TRIGGER_AMOUNT = "500";
  process.env.MINIMUM_ORDER_AMOUNT = "500";
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── Helpers ────────────────────────────────────────────────────────────────

function makeRegisterBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    username: "newuser",
    password: "Str0ng!Pass",
    full_name: "New User",
    email: "new@example.com",
    phone: "9876543210",
    door: "12A",
    street: "Main St",
    area: "Downtown",
    pincode: "110001",
    ...overrides,
  };
}

function makeRequest(body: Record<string, unknown>, overrides: Partial<Record<string, unknown>> = {}) {
  return {
    json: vi.fn().mockResolvedValue(body),
    cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
    nextUrl: { pathname: "/api/auth/register" },
    ...overrides,
  } as unknown as NextRequest;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("POST /api/auth/register", () => {
  // ── Validation ───────────────────────────────────────────────────────

  it("returns 400 when all fields are missing", async () => {
    const req = makeRequest({});
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("All fields required");
  });

  it("returns 400 when email is missing", async () => {
    const req = makeRequest(makeRegisterBody({ email: undefined }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("All fields required");
  });

  it("returns 400 when username is missing", async () => {
    const req = makeRequest(makeRegisterBody({ username: undefined }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("All fields required");
  });

  it("returns 400 when password is missing", async () => {
    const req = makeRequest(makeRegisterBody({ password: undefined }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("All fields required");
  });

  it("returns 400 for invalid email format", async () => {
    const req = makeRequest(makeRegisterBody({ email: "not-an-email" }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("A valid email is required");
  });

  it("returns 400 for weak password (no uppercase)", async () => {
    const req = makeRequest(makeRegisterBody({ password: "weakpassword1!" }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
  });

  it("returns 400 for weak password (no digit)", async () => {
    const req = makeRequest(makeRegisterBody({ password: "Weakpassword!" }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
  });

  it("returns 400 for weak password (too short)", async () => {
    const req = makeRequest(makeRegisterBody({ password: "Ab1!abc" }));
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Password must be 8+ chars with uppercase, lowercase, digit, and special character.");
  });

  // ── Conflict ─────────────────────────────────────────────────────────

  it("returns 409 when username already exists", async () => {
    vi.doMock("@/db", () => ({
      default: {
        begin: vi.fn(),
        on: vi.fn(),
        end: vi.fn(),
      },
    }));

    // Re-import to pick up the mock
    const { POST: _freshPost } = await import("@/app/api/auth/register/route");

    // Reset the module cache
    vi.resetModules();

    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.startsWith("SELECT")) {
            return [{ exists: true }];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn(),
      default: { connect: vi.fn(), get: vi.fn().mockResolvedValue(null), setex: vi.fn(), incr: vi.fn(), del: vi.fn(), ttl: vi.fn(), expire: vi.fn(), ping: vi.fn() },
    }));

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.message).toBe("Username already exists");
  });

  // ── Success ──────────────────────────────────────────────────────────

  it("returns 200 on successful registration", async () => {
    // Mock pool for INSERT queries
    const mockPool = {
      begin: vi.fn(),
      on: vi.fn(),
      end: vi.fn(),
    } as unknown as ReturnType<typeof import("@/db").default>;

    // The pool call will be for INSERT, so return empty array (no SELECT results)
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          return [];
        },
        mockPool
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn().mockResolvedValue(1),
        del: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(3600),
        expire: vi.fn().mockResolvedValue(1),
        ping: vi.fn().mockResolvedValue("PONG"),
      },
    }));

    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("$2b$12$hashedpassword"),
    }));

    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("saltsalt"),
      hashOtp: vi.fn().mockReturnValue("otp-hash-value"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));

    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    // Reset modules and re-import to pick up mocks
    vi.resetModules();

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.message).toContain("Registration OTP created");
    expect(json.otp_sent).toBe(true);

    // Check Set-Cookie header was set
    const setCookie = res.headers.get("Set-Cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie!).toContain("fp_flow=");
    // Regression guard (FU2-a): the flow cookie must also be sent to
    // /api/auth/verify-otp. Path=/api/auth/register fails RFC 6265
    // path-match against /api/auth/verify-otp, so the browser never
    // returns the cookie and verification always 400s with
    // "Missing flow cookie. Please login first."
    expect(setCookie!).toContain("Path=/api/auth;");
    expect(setCookie!).not.toContain("Path=/api/auth/register");
    // Bundle (e): pin the remaining fp_flow attributes. Losing any of them
    // changes the security posture: no HttpOnly → readable by injected
    // script; no Secure → sendable over plaintext HTTP; no SameSite=Lax →
    // CSRF-exposed cross-site POSTs carry the flow token.
    expect(setCookie!).toContain("HttpOnly");
    expect(setCookie!).toContain("Secure");
    expect(setCookie!).toContain("SameSite=Lax");
    // FU3 commit 5 (D8): the issued cookie is signed — it must round-trip
    // through parseFlowCookie (signature valid, expiry in the future).
    const flowValue = setCookie!.match(/fp_flow=([^;]+)/)![1];
    const parsedFlow = await parseFlowCookie(flowValue);
    expect(parsedFlow).not.toBeNull();
    expect(parsedFlow!.token).toBeTruthy();
    expect(parsedFlow!.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  // ── Regression (FU2-d, spec-aligned): U#### max-scan user_id allocation ──
  // schema.ts:24 declares user_id as VARCHAR(20) PRIMARY KEY with no default
  // and no trigger. Per DB.md:58/243 + PRD FR-036 the id must follow the
  // "U####" family shape (seeded U1001–U1005 → next U1006) and be allocated
  // by max-scan INSIDE the same transaction as the INSERT; PK uniqueness is
  // the race guard — on conflict retry ONCE (re-allocating), else surface.
  // The earlier random-hex approach (16c400b) deviated from that spec.

  // Shared mock harness: pool captures pool-level calls; pool.begin runs the
  // route's transaction callback against a fake tx that captures its calls
  // and answers the ids-module max-scan SELECT from a queue.
  function makeIdAllocationMocks(options: {
    maxSeqQueue: number[];
    conflictCount: number;
    /** Constraint/index name reported on the 23505 (default: users_pkey). */
    conflictConstraint?: string;
  }) {
    const poolCalls: Array<{ sql: string; values: unknown[] }> = [];
    const txCalls: Array<{ sql: string; values: unknown[] }> = [];
    let insertAttempts = 0;

    const tx = vi.fn(
      async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join("?");
        txCalls.push({ sql, values });
        if (sql.includes("max_seq")) {
          const seq =
            options.maxSeqQueue.length > 1
              ? options.maxSeqQueue.shift()
              : options.maxSeqQueue[0];
          return [{ max_seq: seq }];
        }
        if (sql.includes("INSERT INTO users")) {
          insertAttempts += 1;
          if (insertAttempts <= options.conflictCount) {
            const constraint = options.conflictConstraint ?? "users_pkey";
            throw Object.assign(
              new Error(
                `duplicate key value violates unique constraint "${constraint}"`
              ),
              {
                code: "23505",
                // postgres.js exposes the server's ErrorResponse field 'n' as
                // constraint_name (src/protocol.js errorFields[110]). A plain
                // UNIQUE INDEX violation reports the INDEX name (verified
                // empirically, PG 16.16-alpine: duplicate username →
                // constraint_name = "uq_users_username"), so the mock
                // reporting it here is faithful to the server; the scoped
                // route check rejects by VALUE (≠ "users_pkey"). The ids
                // tests cover the absent-field defensive branch.
                constraint_name: constraint,
              }
            );
          }
        }
        return [];
      }
    );

    const begin = vi.fn(async (cb: (client: unknown) => Promise<unknown>) =>
      cb(tx)
    );

    const poolFn = Object.assign(
      async function pool(strings: TemplateStringsArray, ...values: unknown[]) {
        poolCalls.push({ sql: strings.join("?"), values });
        return [];
      },
      { begin, on: vi.fn(), end: vi.fn() }
    );

    vi.doMock("@/db", () => ({ default: poolFn }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue(null),
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn().mockResolvedValue(1),
        del: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(3600),
        expire: vi.fn().mockResolvedValue(1),
        ping: vi.fn().mockResolvedValue("PONG"),
      },
    }));
    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("$2b$12$hashedpassword"),
    }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("saltsalt"),
      hashOtp: vi.fn().mockReturnValue("otp-hash-value"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
    }));
    vi.resetModules();

    return { poolCalls, txCalls, begin, getInsertAttempts: () => insertAttempts };
  }

  it("allocates a spec-compliant U#### user_id via in-transaction max-scan", async () => {
    const mocks = makeIdAllocationMocks({ maxSeqQueue: [1005], conflictCount: 0 });

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(200);

    // The allocation (max-scan) and the INSERT must both run inside the
    // transaction begun by the route (DB.md:243 — "inside the transaction").
    expect(mocks.begin).toHaveBeenCalledTimes(1);
    const maxScanIdx = mocks.txCalls.findIndex((c) => c.sql.includes("max_seq"));
    const insertIdx = mocks.txCalls.findIndex((c) =>
      c.sql.includes("INSERT INTO users")
    );
    expect(maxScanIdx).toBeGreaterThanOrEqual(0);
    expect(insertIdx).toBeGreaterThanOrEqual(0);
    expect(maxScanIdx).toBeLessThan(insertIdx);

    const userInsert = mocks.txCalls[insertIdx];

    // The INSERT must name the user_id column ...
    expect(userInsert.sql).toContain("user_id");

    // ... and bind exactly one U####-family value (FR-036: U1001+, seeded
    // max U1005 → next U1006). Not the retired random-hex "U-<16hex>" shape.
    const matches = userInsert.values.filter(
      (v): v is string => typeof v === "string" && /^U[0-9]{4,}$/.test(v)
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]).toBe("U1006");
    expect(matches[0].length).toBeLessThanOrEqual(20); // VARCHAR(20)
  });

  it("retries once on PK conflict and re-allocates the next id", async () => {
    // First attempt allocates U1005+1 = U1006 and hits a 23505; the retry
    // re-scans (max now 1006 — the racing row committed) and inserts U1007.
    const mocks = makeIdAllocationMocks({
      maxSeqQueue: [1005, 1006],
      conflictCount: 1,
    });

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(200);
    expect(mocks.begin).toHaveBeenCalledTimes(2); // original + ONE retry
    expect(mocks.getInsertAttempts()).toBe(2);

    const inserts = mocks.txCalls.filter((c) =>
      c.sql.includes("INSERT INTO users")
    );
    expect(inserts).toHaveLength(2);
    // Never silently reuse: the retry must re-allocate, not replay U1006.
    expect(inserts[0].values[0]).toBe("U1006");
    expect(inserts[1].values[0]).toBe("U1007");
  });

  it("surfaces the error after a second PK conflict (retry exactly once)", async () => {
    const mocks = makeIdAllocationMocks({
      maxSeqQueue: [1005, 1006],
      conflictCount: 2, // both attempts conflict
    });

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    // DB.md:243 — "on conflict: retry once, else surface the error".
    expect(res.status).toBe(500);
    expect(mocks.begin).toHaveBeenCalledTimes(2); // no third attempt
    expect(mocks.getInsertAttempts()).toBe(2);
  });

  it("does not retry on a non-PK unique violation (username race)", async () => {
    // Bundle (a): uq_users_username (migration 0001_baseline.sql:19) is a
    // plain UNIQUE INDEX — a concurrent same-username race also raises
    // 23505, but re-allocating a U#### cannot fix it. The retry must be
    // scoped to users_pkey: this violation surfaces immediately (same 500
    // outcome as before, minus a wasted transaction + skipped id number).
    const mocks = makeIdAllocationMocks({
      maxSeqQueue: [1005],
      conflictCount: 2,
      conflictConstraint: "uq_users_username",
    });

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(500);
    expect(mocks.begin).toHaveBeenCalledTimes(1); // NO retry for non-PK
    expect(mocks.getInsertAttempts()).toBe(1); // no wasted insert/id-skip
  });

  // ── Rate Limit ───────────────────────────────────────────────────────

  it("returns 429 when rate limit exceeded (3 sends/hour)", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    // Redis returns existing counter at max (3), so rate limited
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      default: {
        connect: vi.fn().mockResolvedValue(undefined),
        get: vi.fn().mockResolvedValue("3"), // already 3 sends
        setex: vi.fn().mockResolvedValue("OK"),
        incr: vi.fn().mockResolvedValue(4),
        del: vi.fn().mockResolvedValue(1),
        ttl: vi.fn().mockResolvedValue(3600),
        expire: vi.fn().mockResolvedValue(1),
        ping: vi.fn().mockResolvedValue("PONG"),
      },
    }));

    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("$2b$12$hashedpassword"),
    }));

    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("saltsalt"),
      hashOtp: vi.fn().mockReturnValue("otp-hash-value"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));

    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.message).toContain("OTP send limit exceeded");
  });

  // ── Redis Error ──────────────────────────────────────────────────────

  it("returns 503 when Redis is unavailable", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
          if (strings[0]?.includes("SELECT")) {
            return [];
          }
          return [];
        },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));

    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      default: {
        connect: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        get: vi.fn(),
        setex: vi.fn(),
        incr: vi.fn(),
        del: vi.fn(),
        ttl: vi.fn(),
        expire: vi.fn(),
        ping: vi.fn(),
      },
    }));

    vi.doMock("@/lib/auth", () => ({
      hashPassword: vi.fn().mockResolvedValue("$2b$12$hashedpassword"),
    }));

    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("saltsalt"),
      hashOtp: vi.fn().mockReturnValue("otp-hash-value"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));

    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();

    const { POST: Route } = await import("@/app/api/auth/register/route");
    const req = makeRequest(makeRegisterBody());
    const res = await Route(req);

    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.message).toBe("Service temporarily unavailable");
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    vi.doMock("@/db", () => ({
      default: Object.assign(
        async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) { return []; },
        { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
      ),
    }));
    vi.doMock("@/lib/redis", () => ({
      ensureConnected: vi.fn(),
      default: { connect: vi.fn(), get: vi.fn(), setex: vi.fn(), incr: vi.fn(), del: vi.fn(), ttl: vi.fn(), expire: vi.fn(), ping: vi.fn() },
    }));
    vi.doMock("@/lib/auth", () => ({ verifyPassword: vi.fn().mockResolvedValue(true) }));
    vi.doMock("@/lib/otp", () => ({
      generateOtp: vi.fn().mockReturnValue("123456"),
      generateSalt: vi.fn().mockReturnValue("salt"),
      hashOtp: vi.fn().mockReturnValue("hash"),
      getOtpExpiry: vi.fn().mockReturnValue(new Date(Date.now() + 600000)),
    }));
    vi.doMock("@/lib/auth/otp-email", () => ({
      sendOtpRegisterEmail: vi.fn().mockResolvedValue({ success: true }),
    }));

    vi.resetModules();
    const { POST: Route } = await import("@/app/api/auth/register/route");

    // FU1: a malformed body makes req.json() reject with SyntaxError (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
      cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
      nextUrl: { pathname: "/api/auth/register" },
    } as unknown as NextRequest;
    const res = await Route(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});




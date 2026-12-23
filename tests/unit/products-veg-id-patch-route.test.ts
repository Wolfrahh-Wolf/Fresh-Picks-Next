/**
 * Unit tests for PATCH /api/products/[veg_id]
 *
 * Covers:
 * - No session → 401
 * - Non-admin session → 403
 * - Invalid / missing values → 400
 * - Success → 200 with the dynamic UPDATE executed via pool.unsafe and
 *   $n-bound parameters. Regression guard (RES R1): the handler previously
 *   built the SET clause ("col" = $1, ...) as a string and interpolated it
 *   into a postgres.js tagged template — tagged templates bind interpolated
 *   strings as $n VALUES (node_modules/postgres/src/build.js part()→value()),
 *   producing "UPDATE products SET $1 WHERE veg_id = $2" → syntax error →
 *   500 for EVERY valid body. The pool mock below fails loudly if a SQL
 *   fragment is ever passed as a tagged-template parameter value.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

const sessionState = vi.hoisted(() => ({
  result: null as {
    valid: boolean;
    payload?: { subject_id: string; role: string };
  } | null,
}));

vi.mock("@/lib/session", () => ({
  getSessionFromRequest: vi.fn(async () => sessionState.result),
}));

vi.mock("@/lib/cache", () => ({
  cache: {
    invalidate: vi.fn(async () => undefined),
  },
}));

// FU3 commit 2b: the route calls isSessionPayloadCurrent(payload) after the
// admin role gate; a false verdict (stale session_version) must 401 before
// any body parse / UPDATE.
const versionState = vi.hoisted(() => ({ current: true }));

vi.mock("@/lib/session-version", () => ({
  isSessionPayloadCurrent: vi.fn(async () => versionState.current),
}));

interface PoolOptions {
  updateResult?: Array<Record<string, unknown>>;
}

function makePool(options: PoolOptions = {}) {
  const { updateResult = [] } = options;
  const taggedCalls: Array<{ query: string; params: unknown[] }> = [];
  const unsafeCalls: Array<{ query: string; params: unknown[] }> = [];

  const poolFn = Object.assign(
    async function pool(strings: TemplateStringsArray, ...vals: unknown[]) {
      // Regression guard: a SQL fragment (e.g. the SET clause) passed as a
      // tagged-template value is exactly the RES R1 bug.
      for (const v of vals) {
        if (typeof v === "string" && (v.includes("=") || v.includes('"'))) {
          throw new Error(
            "SQL fragment passed as query parameter value (tagged-template misuse)"
          );
        }
      }
      taggedCalls.push({ query: strings.join("?"), params: vals });
      return updateResult;
    },
    {
      unsafe: vi.fn(async (query: string, params?: unknown[]) => {
        unsafeCalls.push({ query, params: Array.isArray(params) ? params : [] });
        return updateResult;
      }),
      begin: vi.fn(),
      on: vi.fn(),
      end: vi.fn(),
    }
  );

  return { pool: poolFn, taggedCalls, unsafeCalls };
}

function makePatchRequest(body: Record<string, unknown>) {
  return {
    json: vi.fn().mockResolvedValue(body),
  } as unknown as NextRequest;
}

async function loadPatch(pool: ReturnType<typeof makePool>["pool"]) {
  vi.doMock("@/db", () => ({ default: pool }));
  vi.resetModules();
  const mod = await import("@/app/api/products/[veg_id]/route");
  return mod.PATCH;
}

function adminSession() {
  sessionState.result = { valid: true, payload: { subject_id: "A1001", role: "admin" } };
}

const UPDATED_ROW = {
  veg_id: "V1001",
  category: "vegetables",
  name: "Tomato",
  stock_g: 500,
  price_per_1000g: 120,
  tag: null,
  validity_days: 3,
};

describe("PATCH /api/products/[veg_id]", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionState.result = null;
    versionState.current = true;
  });

  // ── Auth ───────────────────────────────────────────────────────────────

  it("returns 401 when there is no session", async () => {
    sessionState.result = null;
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: 100 }), {
      params: Promise.resolve({ veg_id: "V1001" }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 403 for a non-admin session", async () => {
    sessionState.result = { valid: true, payload: { subject_id: "U1001", role: "user" } };
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: 100 }), {
      params: Promise.resolve({ veg_id: "V1001" }),
    });

    expect(res.status).toBe(403);
  });

  it("returns 401 when the admin session_version is stale (FU3 commit 2b)", async () => {
    // Admin role passes the role gate, but the cookie's session_version is
    // stale — rejected before any body parse / UPDATE.
    adminSession();
    versionState.current = false;
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: 100 }), {
      params: Promise.resolve({ veg_id: "V1001" }),
    });

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Session expired. Please log in again.");
  });

  // ── Validation ─────────────────────────────────────────────────────────

  it("returns 400 when no valid fields are provided", async () => {
    adminSession();
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ name: "not updatable" }), {
      params: Promise.resolve({ veg_id: "V1001" }),
    });

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("No valid fields to update");
  });

  it("returns 400 for negative stock", async () => {
    adminSession();
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: -5 }), {
      params: Promise.resolve({ veg_id: "V1001" }),
    });

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("Stock cannot be negative");
  });

  // ── Success + parameter binding regression ─────────────────────────────

  it("updates the product with parameterized SQL and returns 200", async () => {
    adminSession();
    const { pool, taggedCalls, unsafeCalls } = makePool({
      updateResult: [UPDATED_ROW],
    });
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: 500, price_per_1000g: 120 }), {
      params: Promise.resolve({ veg_id: "V1001" }),
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.product).toEqual({
      veg_id: "V1001",
      category: "vegetables",
      name: "Tomato",
      stock_g: 500,
      price_per_1000g: 120,
      tag: null,
      validity_days: 3,
    });

    // The dynamic UPDATE must go through pool.unsafe with $n bindings:
    // whitelisted column names interpolated, all values parameterized.
    expect(unsafeCalls).toHaveLength(1);
    const { query, params } = unsafeCalls[0];
    expect(query).toMatch(/^UPDATE products SET /);
    expect(query).toContain('"stock_g" = $1');
    expect(query).toContain('"price_per_1000g" = $2');
    expect(query).toContain("WHERE veg_id = $3");
    expect(query).toContain("RETURNING veg_id, category, name, stock_g, price_per_1000g, tag, validity_days");
    // Regression guard: no "$n hiding inside a bound value" — the SET
    // clause must not be passed as a tagged-template parameter.
    expect(taggedCalls).toHaveLength(0);
    expect(params).toEqual([500, 120, "V1001"]);
    // No parameter value may contain SQL structure.
    for (const p of params) {
      expect(typeof p === "string" ? p.includes("=") : false).toBe(false);
    }
  });

  it("returns 404 when the product does not exist", async () => {
    adminSession();
    const { pool } = makePool({ updateResult: [] }); // UPDATE ... RETURNING → 0 rows
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ validity_days: 5 }), {
      params: Promise.resolve({ veg_id: "V9999" }),
    });

    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.message).toBe("Product not found");
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    adminSession();
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    // FU1: admin session passes so the handler reaches the body parse;
    // req.json() then rejects with SyntaxError for a malformed body (as
    // NextRequest does for "{invalid"). The handler must answer 400 with the
    // generic envelope instead of letting the SyntaxError fall through to 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
    } as unknown as NextRequest;
    const res = await PATCH(req, {
      params: Promise.resolve({ veg_id: "V1001" }),
    });

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});

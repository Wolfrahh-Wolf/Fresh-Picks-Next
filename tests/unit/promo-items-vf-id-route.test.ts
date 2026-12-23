/**
 * Unit tests for PATCH /api/promo-items/[vf_id]
 *
 * FU3 commit 2b coverage:
 * - No session → 401 "Not authenticated"
 * - Non-admin session → 403 "Admin only"
 * - Stale admin session_version → 401 "Session expired. Please log in
 *   again." (after the role gate, before body parse / UPDATE)
 * - Current admin session_version → 200 with the updated promo_item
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

// Cache stub — the route invalidates inventory + promo keys after UPDATE.
const cacheState = vi.hoisted(() => ({
  invalidate: vi.fn(async () => undefined),
}));

vi.mock("@/lib/cache", () => ({
  cache: cacheState,
}));

const UPDATED_ROW = { vf_id: "F1001", name: "Papad", stock_g: 300, free_qty_g: 50 };

function makePool(updateResult: Array<Record<string, unknown>> = []) {
  const taggedCalls: Array<{ query: string; params: unknown[] }> = [];

  const poolFn = Object.assign(
    async function pool(strings: TemplateStringsArray, ...vals: unknown[]) {
      taggedCalls.push({ query: strings.join("?"), params: vals });
      return updateResult;
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );

  return { pool: poolFn, taggedCalls };
}

function makePatchRequest(body: Record<string, unknown>) {
  return {
    json: vi.fn().mockResolvedValue(body),
  } as unknown as NextRequest;
}

async function loadPatch(pool: ReturnType<typeof makePool>["pool"]) {
  vi.doMock("@/db", () => ({ default: pool }));
  vi.resetModules();
  const mod = await import("@/app/api/promo-items/[vf_id]/route");
  return mod.PATCH;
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

describe("PATCH /api/promo-items/[vf_id]", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionState.result = null;
    versionState.current = true;
    cacheState.invalidate.mockClear();
  });

  // ── Auth ───────────────────────────────────────────────────────────────

  it("returns 401 when there is no session", async () => {
    sessionState.result = null;
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: 100 }), {
      params: Promise.resolve({ vf_id: "F1001" }),
    });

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
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: 100 }), {
      params: Promise.resolve({ vf_id: "F1001" }),
    });

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.message).toBe("Admin only");
  });

  // ── FU3 commit 2b: stale session_version ──────────────────────────────

  it("returns 401 when the admin session_version is stale (FU3 commit 2b)", async () => {
    // Admin role passes the role gate, but the cookie's session_version is
    // stale — rejected before body parse / UPDATE.
    adminSession();
    versionState.current = false;
    const { pool, taggedCalls } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: 100 }), {
      params: Promise.resolve({ vf_id: "F1001" }),
    });

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Session expired. Please log in again.");
    expect(taggedCalls).toHaveLength(0);
    expect(cacheState.invalidate).not.toHaveBeenCalled();
  });

  // ── Success ────────────────────────────────────────────────────────────

  it("updates the promo item and returns 200 when the session is current", async () => {
    adminSession();
    versionState.current = true;
    const { pool, taggedCalls } = makePool([UPDATED_ROW]);
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ stock_g: 300 }), {
      params: Promise.resolve({ vf_id: "F1001" }),
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.promo_item).toEqual({
      vf_id: "F1001",
      name: "Papad",
      stock_g: 300,
      free_qty_g: 50,
    });

    // Parameterized UPDATE against free_items.
    expect(taggedCalls).toHaveLength(1);
    expect(taggedCalls[0].query).toContain("UPDATE free_items");
    expect(taggedCalls[0].query).toContain("WHERE vf_id = ?");
    expect(taggedCalls[0].params).toEqual([300, "F1001"]);

    // Inventory + promo cache invalidation fired.
    expect(cacheState.invalidate).toHaveBeenCalledWith("cat:inventory:*");
    expect(cacheState.invalidate).toHaveBeenCalledWith("cat:promo_items:*");
  });
});
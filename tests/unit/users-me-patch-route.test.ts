/**
 * Unit tests for PATCH /api/users/me/patch
 *
 * Covers:
 * - No session → 401
 * - Session version mismatch → 401
 * - Invalid email → 400
 * - Email already in use → 409
 * - No updatable fields → 400
 * - Success → 200, with the dynamic UPDATE executed via pool.unsafe and
 *   $n-bound parameters. Regression guard: the handler previously built
 *   the SET clause as a string and interpolated it into a postgres.js
 *   tagged template — tagged templates bind interpolated strings as $n
 *   VALUES, producing "syntax error at or near $1". The pool mock below
 *   fails loudly if a SQL fragment is ever passed as a parameter value.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

const sessionState = vi.hoisted(() => ({
  result: null as {
    valid: boolean;
    payload?: { subject_id: string; session_version: number };
  } | null,
}));

vi.mock("@/lib/session", () => ({
  getSessionFromRequest: vi.fn(async () => sessionState.result),
}));

interface PoolOptions {
  dbSessionVersion?: number;
  emailTaken?: boolean;
}

function makePool(options: PoolOptions = {}) {
  const { dbSessionVersion = 0, emailTaken = false } = options;
  const unsafeCalls: Array<{ query: string; params: unknown[] }> = [];

  const poolFn = Object.assign(
    async function pool(strings: TemplateStringsArray, ...vals: unknown[]) {
      // Regression guard: a SQL fragment (e.g. the SET clause) passed as a
      // tagged-template value is exactly the Class C bug.
      for (const v of vals) {
        if (typeof v === "string" && (v.includes("=") || v.includes('"'))) {
          throw new Error(
            "SQL fragment passed as query parameter value (tagged-template misuse)"
          );
        }
      }
      const sqlText = strings.join("?");
      if (sqlText.includes("SELECT session_version")) {
        return [{ session_version: dbSessionVersion }];
      }
      if (sqlText.includes("FROM users WHERE email")) {
        return emailTaken ? [{ user_id: "other-user-id" }] : [];
      }
      return [];
    },
    {
      unsafe: vi.fn(async (query: string, params?: unknown[]) => {
        unsafeCalls.push({ query, params: Array.isArray(params) ? params : [] });
        return [];
      }),
      begin: vi.fn(),
      on: vi.fn(),
      end: vi.fn(),
    }
  );

  return { pool: poolFn, unsafeCalls };
}

function makePatchRequest(body: Record<string, unknown>) {
  return {
    json: vi.fn().mockResolvedValue(body),
  } as unknown as NextRequest;
}

async function loadPatch(pool: ReturnType<typeof makePool>["pool"]) {
  vi.doMock("@/db", () => ({ default: pool }));
  vi.resetModules();
  const mod = await import("@/app/api/users/me/patch/route");
  return mod.PATCH;
}

describe("PATCH /api/users/me/patch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionState.result = null;
  });

  // ── Session validation ──────────────────────────────────────────────

  it("returns 401 when there is no session", async () => {
    sessionState.result = null;
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ full_name: "X" }));

    expect(res.status).toBe(401);
  });

  it("returns 401 when the session version no longer matches the DB", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "user-123", session_version: 0 },
    };
    const { pool } = makePool({ dbSessionVersion: 3 });
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ full_name: "X" }));

    expect(res.status).toBe(401);
  });

  // ── Validation ──────────────────────────────────────────────────────

  it("returns 400 for an invalid email", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "user-123", session_version: 0 },
    };
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ email: "not-an-email" }));

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.message).toBe("A valid email is required");
  });

  it("returns 409 when the email is already in use", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "user-123", session_version: 0 },
    };
    const { pool } = makePool({ emailTaken: true });
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({ email: "taken@freshpicks.test" }));

    expect(res.status).toBe(409);
  });

  it("returns 400 when no updatable fields are provided", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "user-123", session_version: 0 },
    };
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(makePatchRequest({}));

    expect(res.status).toBe(400);
  });

  // ── Success + parameter binding regression ──────────────────────────

  it("updates the profile with parameterized SQL and returns 200", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "user-123", session_version: 0 },
    };
    const { pool, unsafeCalls } = makePool();
    const PATCH = await loadPatch(pool);

    const res = await PATCH(
      makePatchRequest({
        full_name: "Updated E2E Test User",
        email: "Updated.Test@FreshPicks.test",
        phone: "9999999999",
        address: "Updated Address",
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.message).toBe("Profile updated");

    // The dynamic UPDATE must go through pool.unsafe with $n bindings:
    // whitelisted column names interpolated, all values parameterized.
    expect(unsafeCalls).toHaveLength(1);
    const { query, params } = unsafeCalls[0];
    expect(query).toMatch(/^UPDATE users SET /);
    expect(query).toContain('"full_name" = $1');
    expect(query).toContain('"email" = $2');
    expect(query).toContain('"phone" = $3');
    expect(query).toContain('"address" = $4');
    expect(query).toContain("WHERE user_id = $5");
    // Regression guard: a profile update must NOT bump session_version.
    // SECURITY.md / API-CONTRACTS.md limit the bump to login, password
    // change, and password reset; bumping here invalidated the caller's
    // own cookie (post-save refresh of /api/users/me would 401).
    expect(query).not.toContain("session_version = session_version + 1");
    expect(params).toEqual([
      "Updated E2E Test User",
      "updated.test@freshpicks.test",
      "9999999999",
      "Updated Address",
      "user-123",
    ]);
  });

  // ── FU1: malformed JSON body ───────────────────────────────────────────

  it("returns 400 with the generic envelope when the body is malformed JSON", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "user-123", session_version: 0 },
    };
    const { pool } = makePool();
    const PATCH = await loadPatch(pool);

    // FU1: session passes (and matches the DB session_version) so the handler
    // reaches the body parse; req.json() then rejects with SyntaxError for a
    // malformed body (as NextRequest does for "{invalid"). The handler must
    // answer 400 with the generic envelope instead of 500.
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token i in JSON at position 1")),
    } as unknown as NextRequest;
    const res = await PATCH(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Invalid request body");
  });
});
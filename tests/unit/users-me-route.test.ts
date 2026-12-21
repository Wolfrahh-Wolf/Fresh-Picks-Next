/**
 * Unit tests for GET /api/users/me
 *
 * Covers:
 * - No/invalid session → 401
 * - Admin session → 403 "Admins must use /api/admin/me" (R3 alignment:
 *   API-CONTRACTS.md GET /api/users/me — "403 `Admins must use
 *   /api/admin/me` for admin sessions"; compat note: legacy performed no
 *   role check, the new app rejects admin sessions explicitly. The route
 *   previously lacked the check, so admin sessions fell through to the
 *   users lookup and got 404 — the code side was aligned to the docs.)
 *   The 403 must fire BEFORE the DB lookup.
 * - User session, row found, session_version matches → 200
 * - User session, row missing → 404
 * - session_version mismatch → 401
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

const sessionState = vi.hoisted(() => ({
  result: null as {
    valid: boolean;
    payload?: {
      subject_id: string;
      role: "user" | "admin";
      session_version: number;
    };
  } | null,
}));

vi.mock("@/lib/session", () => ({
  getSessionFromRequest: vi.fn(async () => sessionState.result),
}));

const poolState = vi.hoisted(() => ({
  calls: [] as Array<{ sql: string; values: unknown[] }>,
  rows: [] as Array<Record<string, unknown>>,
}));

function makePool() {
  poolState.calls = [];
  return Object.assign(
    async function pool(strings: TemplateStringsArray, ...vals: unknown[]) {
      poolState.calls.push({ sql: strings.join("?"), values: vals });
      return poolState.rows;
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  );
}

function makeGetRequest() {
  return {} as NextRequest;
}

async function loadGet() {
  vi.doMock("@/db", () => ({ default: makePool() }));
  vi.resetModules();
  const mod = await import("@/app/api/users/me/route");
  return mod.GET;
}

describe("GET /api/users/me", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionState.result = null;
    poolState.rows = [];
  });

  // ── Session validation ──────────────────────────────────────────────

  it("returns 401 when there is no session", async () => {
    sessionState.result = null;
    const GET = await loadGet();

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Not authenticated");
  });

  it("returns 401 when the session is invalid", async () => {
    sessionState.result = { valid: false };
    const GET = await loadGet();

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(401);
  });

  // ── Admin session (R3: docs-vs-code alignment) ──────────────────────

  it("returns 403 'Admins must use /api/admin/me' for admin sessions", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "A1001", role: "admin", session_version: 0 },
    };
    const GET = await loadGet();

    const res = await GET(makeGetRequest());

    // API-CONTRACTS.md GET /api/users/me: exact message.
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.status).toBe("ERROR");
    expect(json.message).toBe("Admins must use /api/admin/me");
  });

  it("rejects admin sessions before touching the users table", async () => {
    // Legacy behaviour (no role check) let an admin session hit the users
    // table with admin_id and get "User not found" (404). The aligned
    // contract rejects with 403 first — no DB query may run.
    sessionState.result = {
      valid: true,
      payload: { subject_id: "A1001", role: "admin", session_version: 0 },
    };
    poolState.rows = [{ user_id: "A1001", username: "admin" }];
    const GET = await loadGet();

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(403);
    expect(poolState.calls).toHaveLength(0);
  });

  // ── User session happy path ─────────────────────────────────────────

  it("returns 200 with the profile for a valid user session", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "U1001", role: "user", session_version: 0 },
    };
    poolState.rows = [
      {
        user_id: "U1001",
        username: "alice",
        full_name: "Alice",
        email: "alice@example.com",
        phone: "9999999999",
        address: "Hyderabad",
        session_version: 0,
      },
    ];
    const GET = await loadGet();

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.data.user_id).toBe("U1001");
    expect(json.data.full_name).toBe("Alice");
  });

  it("returns 404 when the user row is missing", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "U9999", role: "user", session_version: 0 },
    };
    poolState.rows = [];
    const GET = await loadGet();

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.message).toBe("User not found");
  });

  it("returns 401 when the session version no longer matches the DB", async () => {
    sessionState.result = {
      valid: true,
      payload: { subject_id: "U1001", role: "user", session_version: 0 },
    };
    poolState.rows = [
      {
        user_id: "U1001",
        username: "alice",
        full_name: "Alice",
        email: "alice@example.com",
        phone: "9999999999",
        address: "Hyderabad",
        session_version: 1, // bumped after login — cookie is stale
      },
    ];
    const GET = await loadGet();

    const res = await GET(makeGetRequest());

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.message).toBe("Session expired. Please log in again.");
  });
});

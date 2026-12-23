/**
 * Unit tests for the proxy (src/proxy.ts) — F5 response-shape fix.
 *
 * Covers (task .agents/tasks/proxy-api-401-json.md, 15-case strategy):
 * - Unauthenticated user-protected /api/* → 401 JSON
 *   {"status":"ERROR","message":"Not logged in"} (D1/D2; was 307 → /login/user,
 *   which fetch-following API clients rendered as 200 HTML)
 * - Unauthenticated /api/admin/* → same 401 JSON; authenticated non-admin on
 *   /api/admin/* → 403 JSON {"status":"ERROR","message":"Admin only"}
 *   (D5-revised/D6); admin sessions pass through unchanged
 * - Page routes keep the 307 redirect family: /login/user, /login/admin,
 *   /dashboard (AC3)
 * - CSRF origin check keeps precedence on both gate families — 403 JSON
 *   "Forbidden: invalid origin" (AC5)
 * - Valid sessions pass the proxy (NextResponse.next() → x-middleware-next: 1)
 * - Leak guard (AC6): 401/403 bodies are exact static envelopes — no session
 *   reason, no cookie/token value, no user id, no caller role
 *
 * Conventions: vi.hoisted sessionState + vi.mock("@/lib/session") per
 * tests/unit/users-me-route.test.ts:21-34. Requests are real NextRequest
 * instances from "next/server" (Next 16: extends the global Request and is
 * constructible in the vitest node env); the mocked getSessionFromRequest is
 * the session oracle, so sessionState.result drives every session scenario.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { getSessionFromRequest } from "@/lib/session";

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

// Matches the proxy's default allowed origin (process.env.APP_URL fallback),
// pinned by vi.stubEnv in beforeEach so "matching Origin" cases are
// deterministic regardless of the developer shell environment.
const ORIGIN = "http://localhost:3000";

const USER_SESSION = {
  valid: true,
  payload: {
    subject_id: "U1001",
    role: "user" as const,
    session_version: 1,
  },
};

const ADMIN_SESSION = {
  valid: true,
  payload: {
    subject_id: "A1001",
    role: "admin" as const,
    session_version: 1,
  },
};

const NOT_LOGGED_IN = { status: "ERROR", message: "Not logged in" } as const;
const ADMIN_ONLY = { status: "ERROR", message: "Admin only" } as const;
const FORBIDDEN_ORIGIN = {
  status: "ERROR",
  message: "Forbidden: invalid origin",
} as const;

function makeRequest(
  path: string,
  init?: { method?: string; headers?: Record<string, string> }
): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, init);
}

async function expectAuthJson(
  res: Response,
  status: number,
  body: { status: "ERROR"; message: string }
) {
  expect(res.status).toBe(status);
  expect(res.headers.get("content-type")).toContain("application/json");
  expect(res.headers.get("location")).toBeNull();
  expect(await res.json()).toStrictEqual(body);
}

function expectRedirect(res: Response, pathname: string) {
  expect(res.status).toBe(307);
  const location = res.headers.get("location");
  expect(location).not.toBeNull();
  expect(new URL(location!).pathname).toBe(pathname);
}

function expectPassThrough(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get("x-middleware-next")).toBe("1");
  expect(res.headers.get("location")).toBeNull();
}

describe("proxy session gate", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", ORIGIN);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    sessionState.result = null;
  });

  // ── Case 1–6, 12–14: user-protected API paths (D1) ────────────────────

  describe("user-protected /api/* paths", () => {
    it("case 1: no session, GET /api/users/me → 401 JSON (primary F5)", async () => {
      sessionState.result = null;
      const res = await proxy(makeRequest("/api/users/me"));
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });

    it("case 2: invalid session, GET /api/users/me → 401 JSON", async () => {
      sessionState.result = { valid: false };
      const res = await proxy(makeRequest("/api/users/me"));
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });

    it("case 3: no session, POST /api/cart/items with matching Origin → 401 JSON", async () => {
      sessionState.result = null;
      const res = await proxy(
        makeRequest("/api/cart/items", {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });

    it("case 3b: no session, POST /api/cart/items with absent Origin → 401 JSON", async () => {
      sessionState.result = null;
      const res = await proxy(makeRequest("/api/cart/items", { method: "POST" }));
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });

    it("case 5: valid user session, GET /api/users/me → proxy passes through", async () => {
      sessionState.result = USER_SESSION;
      const res = await proxy(makeRequest("/api/users/me"));
      expectPassThrough(res);
    });

    it("case 6: valid admin session, GET /api/users/me → proxy passes through (R3: route owns the 403)", async () => {
      sessionState.result = ADMIN_SESSION;
      const res = await proxy(makeRequest("/api/users/me"));
      expectPassThrough(res);
    });

    it.each([
      "/api/checkout/razorpay-order",
      "/api/checkout/",
      "/api/orders/123/cancel/send-otp",
      "/api/users/me/password/send-otp",
    ])("case 12: no session, %s → 401 JSON (subpath/trailing slash)", async (path) => {
      sessionState.result = null;
      const res = await proxy(makeRequest(path));
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });

    it("case 13: no session, GET /api/users/me?x=1 → 401 JSON (query string)", async () => {
      sessionState.result = null;
      const res = await proxy(makeRequest("/api/users/me?x=1"));
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });

    it.each([
      ["DELETE", "/api/cart/items/x"],
      ["PATCH", "/api/users/me/patch"],
    ])(
      "case 14: no session, %s %s with valid Origin → 401 JSON (methods)",
      async (method, path) => {
        sessionState.result = null;
        const res = await proxy(
          makeRequest(path, {
            method,
            headers: { origin: ORIGIN },
          })
        );
        await expectAuthJson(res, 401, NOT_LOGGED_IN);
      }
    );
  });

  // ── Case 4, 10e: CSRF precedence on both gate families (AC5) ──────────

  describe("CSRF origin check precedence", () => {
    it("case 4: disallowed Origin, POST /api/cart/items, no session → 403 Forbidden (CSRF precedes the session gate)", async () => {
      sessionState.result = null;
      const res = await proxy(
        makeRequest("/api/cart/items", {
          method: "POST",
          headers: { origin: "http://evil.example" },
        })
      );
      await expectAuthJson(res, 403, FORBIDDEN_ORIGIN);
    });

    it("case 10e: disallowed Origin, POST /api/admin/cache/clear, no session → 403 Forbidden (CSRF precedence on admin API paths)", async () => {
      sessionState.result = null;
      const res = await proxy(
        makeRequest("/api/admin/cache/clear", {
          method: "POST",
          headers: { origin: "http://evil.example" },
        })
      );
      await expectAuthJson(res, 403, FORBIDDEN_ORIGIN);
    });
  });

  // ── Case 7–9: page routes keep the 307 redirect family (AC3) ──────────

  describe("page routes keep 307 redirects", () => {
    it("case 7: no session, GET /dashboard → 307 /login/user", async () => {
      sessionState.result = null;
      const res = await proxy(makeRequest("/dashboard"));
      expectRedirect(res, "/login/user");
    });

    it("case 8: no session, GET /shop → 307 /login/user", async () => {
      sessionState.result = null;
      const res = await proxy(makeRequest("/shop"));
      expectRedirect(res, "/login/user");
    });

    it("case 9a: no session, GET /admin/dashboard → 307 /login/admin", async () => {
      sessionState.result = null;
      const res = await proxy(makeRequest("/admin/dashboard"));
      expectRedirect(res, "/login/admin");
    });

    it("case 9b: non-admin session, GET /admin/dashboard → 307 /dashboard", async () => {
      sessionState.result = USER_SESSION;
      const res = await proxy(makeRequest("/admin/dashboard"));
      expectRedirect(res, "/dashboard");
    });
  });

  // ── Case 10a–10g: admin API paths (D5-revised/D6) ─────────────────────

  describe("/api/admin/* API paths", () => {
    it("case 10a: no session, GET /api/admin/inventory → 401 JSON (primary admin-API assertion)", async () => {
      sessionState.result = null;
      const res = await proxy(makeRequest("/api/admin/inventory"));
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });

    it("case 10b: invalid session, GET /api/admin/inventory → 401 JSON", async () => {
      sessionState.result = { valid: false };
      const res = await proxy(makeRequest("/api/admin/inventory"));
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });

    it("case 10c: non-admin session, GET /api/admin/inventory → 403 JSON 'Admin only'", async () => {
      sessionState.result = USER_SESSION;
      const res = await proxy(makeRequest("/api/admin/inventory"));
      await expectAuthJson(res, 403, ADMIN_ONLY);
    });

    it("case 10d: admin session, GET /api/admin/inventory → proxy passes through (admin reaches the route)", async () => {
      sessionState.result = ADMIN_SESSION;
      const res = await proxy(makeRequest("/api/admin/inventory"));
      expectPassThrough(res);
    });

    it.each(["/api/admin/", "/api/admin/inventory/x"])(
      "case 10f: no session, %s → 401 JSON (trailing slash / subpath)",
      async (path) => {
        sessionState.result = null;
        const res = await proxy(makeRequest(path));
        await expectAuthJson(res, 401, NOT_LOGGED_IN);
      }
    );

    it("case 10g: no session, GET /api/admin/inventory?x=1 → 401 JSON (query string)", async () => {
      sessionState.result = null;
      const res = await proxy(makeRequest("/api/admin/inventory?x=1"));
      await expectAuthJson(res, 401, NOT_LOGGED_IN);
    });
  });

  // ── Case 11: public bypass ─────────────────────────────────────────────

  describe("public paths bypass the session check", () => {
    it.each(["/api/health", "/api/auth/login"])(
      "case 11: %s → next() without calling getSessionFromRequest",
      async (path) => {
        sessionState.result = null;
        const res = await proxy(makeRequest(path));
        expectPassThrough(res);
        expect(vi.mocked(getSessionFromRequest)).not.toHaveBeenCalled();
      }
    );
  });

  // ── Case 15: leak guard (AC6 — 401 AND 403) ────────────────────────────

  describe("leak guard: static envelope bodies only", () => {
    it("case 15: exact deep-equal across the 401 scenarios (cases 1–3) and the 403 scenario (10c) — no reason, cookie value, user id, or role leaks", async () => {
      // 401 family — cases 1, 2, 3 (and their bodies must carry no extra fields)
      const noSession = await proxy(makeRequest("/api/users/me"));
      const noSessionBody = await noSession.json();
      expect(noSessionBody).toStrictEqual(NOT_LOGGED_IN);
      expect(Object.keys(noSessionBody).sort()).toEqual(["message", "status"]);

      sessionState.result = { valid: false };
      const invalidSession = await proxy(makeRequest("/api/users/me"));
      expect(await invalidSession.json()).toStrictEqual(NOT_LOGGED_IN);

      sessionState.result = null;
      const mutating = await proxy(
        makeRequest("/api/cart/items", {
          method: "POST",
          headers: { origin: ORIGIN },
        })
      );
      expect(await mutating.json()).toStrictEqual(NOT_LOGGED_IN);

      // 403 family — case 10c (non-admin on an admin API path)
      sessionState.result = USER_SESSION;
      const nonAdmin = await proxy(makeRequest("/api/admin/inventory"));
      const nonAdminBody = await nonAdmin.json();
      expect(nonAdminBody).toStrictEqual(ADMIN_ONLY);
      expect(Object.keys(nonAdminBody).sort()).toEqual(["message", "status"]);
    });
  });
});
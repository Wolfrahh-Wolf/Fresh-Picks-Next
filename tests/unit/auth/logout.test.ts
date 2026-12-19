/**
 * Unit tests for POST /api/auth/logout
 *
 * Covers:
 * - Success: always clears cookie (200)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { NextRequest } from "next/server";

function makeRequest() {
  return {
    json: vi.fn(),
    headers: new Map(),
    cookies: vi.fn().mockReturnValue({ get: vi.fn().mockReturnValue(undefined) }),
    nextUrl: { pathname: "/api/auth/logout" },
  } as unknown as NextRequest;
}

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  process.env = originalEnv;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /api/auth/logout", () => {
  it("returns 200 and clears session cookie", async () => {
    vi.doMock("@/lib/session", () => ({
      clearSessionCookie: vi.fn().mockReturnValue("fp_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/logout/route");

    const req = makeRequest();
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
    expect(json.redirect).toBe("/");

    // Cookie is cleared
    const setCookie = res.headers.get("Set-Cookie");
    expect(setCookie).toContain("fp_session=");
    expect(setCookie).toContain("Max-Age=0");
  });

  it("returns 200 even when no session cookie present", async () => {
    vi.doMock("@/lib/session", () => ({
      clearSessionCookie: vi.fn().mockReturnValue("fp_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/logout/route");

    const req = makeRequest();
    const res = await POST(req);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SUCCESS");
  });

  it("returns 200 when session cookie is present (clears it)", async () => {
    vi.doMock("@/lib/session", () => ({
      clearSessionCookie: vi.fn().mockReturnValue("fp_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"),
    }));

    vi.resetModules();
    const { POST } = await import("@/app/api/auth/logout/route");

    const req = {
      json: vi.fn(),
      headers: new Map(),
      cookies: vi.fn().mockReturnValue({
        get: vi.fn().mockReturnValue({ value: "fp_session=old.valid.signature" }),
      }),
      nextUrl: { pathname: "/api/auth/logout" },
    } as unknown as NextRequest;

    const res = await POST(req);
    expect(res.status).toBe(200);
  });
});

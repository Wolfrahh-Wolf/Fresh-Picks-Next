/**
 * Unit tests for src/instrumentation.ts — validateEnv() boot wiring
 * (FU-backlog task T5, commit C4).
 *
 * Policy pins:
 * 1. nodejs runtime + production + valid env → register() resolves.
 * 2. nodejs runtime + production + missing var → register() throws,
 *    naming the variable (fail-fast, NFR-004/N10).
 * 3. nodejs runtime + dev + missing var → register() resolves +
 *    console.warn (warn-and-continue; dev .env is partial by design).
 * 4. non-nodejs runtime (edge) → validateEnv is NOT called.
 *
 * Pattern: repo convention — env save/restore + vi.stubEnv for the readonly
 * NODE_ENV (cf. webhook-razorpay.test.ts) + vi.doMock (pin 4 only — pins
 * 1-3 run the REAL validateEnv to prove the fail-fast wiring names the
 * missing variable end-to-end).
 */

import { describe, it, expect, afterEach, vi } from "vitest";

const originalEnv = { ...process.env };

// Pin 4 needs a spy-able validateEnv to assert "not called".
const validateEnvMock = vi.hoisted(() => vi.fn());

afterEach(() => {
  vi.unstubAllEnvs();
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/config");
  vi.resetModules();
});

/** All required validateEnv() vars present and valid (resend mailer path). */
function setValidEnv(): void {
  process.env.POSTGRES_HOST = "localhost";
  process.env.POSTGRES_PORT = "5432";
  process.env.POSTGRES_USER = "test";
  process.env.POSTGRES_DB = "test";
  process.env.POSTGRES_PASSWORD = "test";
  process.env.REDIS_URL = "redis://localhost:6379";
  process.env.SESSION_HMAC_SECRET = "test-secret-value-for-unit-tests-only";
  process.env.SESSION_TTL_HOURS = "4";
  process.env.APP_URL = "http://localhost:3000";
  process.env.MAILER_PROVIDER = "resend";
  process.env.RESEND_API_KEY = "test-key";
  // Checkout amounts — also on validateEnv's required list (config.ts).
  process.env.MINIMUM_ORDER_AMOUNT = "100";
  process.env.FREEBIE_TRIGGER_AMOUNT = "500";
}

async function loadRegister() {
  vi.resetModules();
  const mod = await import("@/instrumentation");
  return mod.register;
}

describe("src/instrumentation.ts register()", () => {
  it("resolves on nodejs runtime in production with a valid env", async () => {
    setValidEnv();
    process.env.NEXT_RUNTIME = "nodejs";
    vi.stubEnv("NODE_ENV", "production");

    const register = await loadRegister();
    await expect(register()).resolves.toBeUndefined();
  });

  it("throws naming the missing variable on nodejs runtime in production (fail-fast)", async () => {
    setValidEnv();
    delete process.env.REDIS_URL;
    process.env.NEXT_RUNTIME = "nodejs";
    vi.stubEnv("NODE_ENV", "production");

    const register = await loadRegister();
    await expect(register()).rejects.toThrow(/REDIS_URL/);
  });

  it("warns and continues on nodejs runtime in dev with a missing variable", async () => {
    setValidEnv();
    delete process.env.REDIS_URL;
    process.env.NEXT_RUNTIME = "nodejs";
    vi.stubEnv("NODE_ENV", "development");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => {});

    const register = await loadRegister();
    await expect(register()).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
    // The warning carries validateEnv's message (names the variable).
    expect(warnSpy.mock.calls[0].join(" ")).toContain("REDIS_URL");
  });

  it("does not call validateEnv on a non-nodejs runtime (edge)", async () => {
    validateEnvMock.mockClear(); // vi.restoreAllMocks() does not reset vi.fn()
    vi.doMock("@/lib/config", () => ({
      validateEnv: validateEnvMock,
    }));
    process.env.NEXT_RUNTIME = "edge";
    vi.stubEnv("NODE_ENV", "production");

    const register = await loadRegister();
    await expect(register()).resolves.toBeUndefined();
    expect(validateEnvMock).not.toHaveBeenCalled();
  });
});

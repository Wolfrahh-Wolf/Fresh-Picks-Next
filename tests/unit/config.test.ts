/**
 * Unit tests for Config Validation (src/lib/config.ts)
 *
 * Covers:
 * - validateEnv: all present, missing vars, SMTP/Resend missing
 * - getMailerConfig: SMTP mode, Resend mode
 * - getFreebieTriggerAmount: valid/missing/invalid
 * - getSessionTtlHours: valid/missing/invalid
 */

import { describe, it, expect, afterEach, vi } from "vitest";

// We need to import after setting env vars, so we re-import per test.

function setupEnv(overrides: Record<string, string>) {
  // Start from a clean base
  process.env = {
    NODE_ENV: "test",
    POSTGRES_HOST: "localhost",
    POSTGRES_PORT: "5432",
    POSTGRES_USER: "test",
    POSTGRES_DB: "test",
    POSTGRES_PASSWORD: "testpass",
    REDIS_URL: "redis://localhost:6379",
    SESSION_HMAC_SECRET: "a".repeat(64),
    SESSION_TTL_HOURS: "1",
    APP_URL: "http://localhost:3000",
    MAILER_PROVIDER: "smtp",
    SMTP_HOST: "smtp.test.com",
    SMTP_FROM: "test@test.com",
    SMTP_PASS: "testpass",
    SMTP_USER: "testuser",
    MINIMUM_ORDER_AMOUNT: "100",
    FREEBIE_TRIGGER_AMOUNT: "500",
    ...overrides,
  } as NodeJS.ProcessEnv;
}

describe("Config Validation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  // ── validateEnv ──────────────────────────────────────────────────────

  it("passes when all required vars are present (SMTP mode)", async () => {
    setupEnv({ MAILER_PROVIDER: "smtp" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).not.toThrow();
  });

  it("passes when all required vars are present (Resend mode)", async () => {
    setupEnv({
      MAILER_PROVIDER: "resend",
      RESEND_API_KEY: "re_live_abc123",
    });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).not.toThrow();
  });

  it("throws when POSTGRES_HOST is missing", async () => {
    setupEnv({ POSTGRES_HOST: "" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing required environment variables/);
  });

  it("throws when SESSION_HMAC_SECRET is missing", async () => {
    setupEnv({ SESSION_HMAC_SECRET: "" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing required environment variables/);
  });

  it("throws when REDIS_URL is missing", async () => {
    setupEnv({ REDIS_URL: "" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing required environment variables/);
  });

  it("throws when MAILER_PROVIDER is missing", async () => {
    setupEnv({ MAILER_PROVIDER: "" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing required environment variables/);
  });

  it("throws for invalid MAILER_PROVIDER value", async () => {
    setupEnv({ MAILER_PROVIDER: "sendgrid" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Invalid MAILER_PROVIDER/);
  });

  it("throws when SMTP_PASS is missing in SMTP mode", async () => {
    setupEnv({ MAILER_PROVIDER: "smtp", SMTP_PASS: "" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing required environment variables for mailer/);
  });

  it("throws when SMTP_HOST is missing in SMTP mode", async () => {
    setupEnv({ MAILER_PROVIDER: "smtp", SMTP_HOST: "" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing required environment variables for mailer/);
  });

  it("throws when SMTP_FROM is missing in SMTP mode", async () => {
    setupEnv({ MAILER_PROVIDER: "smtp", SMTP_FROM: "" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing required environment variables for mailer/);
  });

  it("throws when RESEND_API_KEY is missing in Resend mode", async () => {
    setupEnv({ MAILER_PROVIDER: "resend", RESEND_API_KEY: "" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing required environment variables for mailer/);
  });

  it("throws when SESSION_TTL_HOURS is not a positive integer", async () => {
    setupEnv({ SESSION_TTL_HOURS: "0" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/SESSION_TTL_HOURS must be a positive integer/);
  });

  it("throws when SESSION_TTL_HOURS is NaN", async () => {
    setupEnv({ SESSION_TTL_HOURS: "abc" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/SESSION_TTL_HOURS must be a positive integer/);
  });

  it("throws when SESSION_TTL_HOURS is negative", async () => {
    setupEnv({ SESSION_TTL_HOURS: "-1" });
    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/SESSION_TTL_HOURS must be a positive integer/);
  });

  // ── getMailerConfig ──────────────────────────────────────────────────

  it("returns SMTP config when provider is smtp", async () => {
    setupEnv({ MAILER_PROVIDER: "smtp" });
    const { getMailerConfig } = await import("@/lib/config");
    const config = getMailerConfig();

    expect(config.provider).toBe("smtp");
    expect(config.smtp).toBeTruthy();
    expect(config.smtp?.host).toBe("smtp.test.com");
    expect(config.smtp?.port).toBe(587);
    expect(config.smtp?.user).toBe("testuser");
    expect(config.smtp?.pass).toBe("testpass");
    expect(config.smtp?.from).toBe("test@test.com");
    expect(config.smtp?.secure).toBe(false);
    expect(config.resend).toBeNull();
  });

  it("returns SMTP config with secure=true for port 465", async () => {
    setupEnv({
      MAILER_PROVIDER: "smtp",
      SMTP_PORT: "465",
    });
    const { getMailerConfig } = await import("@/lib/config");
    const config = getMailerConfig();

    expect(config.smtp?.secure).toBe(true);
  });

  it("returns Resend config when provider is resend", async () => {
    setupEnv({
      MAILER_PROVIDER: "resend",
      RESEND_API_KEY: "re_live_abc123",
    });
    const { getMailerConfig } = await import("@/lib/config");
    const config = getMailerConfig();

    expect(config.provider).toBe("resend");
    expect(config.resend).toBeTruthy();
    expect(config.resend?.apiKey).toBe("re_live_abc123");
    expect(config.smtp).toBeNull();
  });

  // ── getFreebieTriggerAmount ──────────────────────────────────────────

  it("returns valid FREEBIE_TRIGGER_AMOUNT from env", async () => {
    setupEnv({ FREEBIE_TRIGGER_AMOUNT: "750" });
    const { getFreebieTriggerAmount } = await import("@/lib/config");
    expect(getFreebieTriggerAmount()).toBe(750);
  });

  it("returns default 5000 when FREEBIE_TRIGGER_AMOUNT is missing", async () => {
    setupEnv({ FREEBIE_TRIGGER_AMOUNT: "" });
    const { getFreebieTriggerAmount } = await import("@/lib/config");
    expect(getFreebieTriggerAmount()).toBe(5000);
  });

  it("returns default 5000 when FREEBIE_TRIGGER_AMOUNT is invalid", async () => {
    setupEnv({ FREEBIE_TRIGGER_AMOUNT: "abc" });
    const { getFreebieTriggerAmount } = await import("@/lib/config");
    expect(getFreebieTriggerAmount()).toBe(5000);
  });

  it("returns default 5000 when FREEBIE_TRIGGER_AMOUNT is negative", async () => {
    setupEnv({ FREEBIE_TRIGGER_AMOUNT: "-100" });
    const { getFreebieTriggerAmount } = await import("@/lib/config");
    expect(getFreebieTriggerAmount()).toBe(5000);
  });

  // ── getSessionTtlHours ───────────────────────────────────────────────

  it("returns valid SESSION_TTL_HOURS from env", async () => {
    setupEnv({ SESSION_TTL_HOURS: "24" });
    const { getSessionTtlHours } = await import("@/lib/config");
    expect(getSessionTtlHours()).toBe(24);
  });

  it("returns default 4 when SESSION_TTL_HOURS is missing", async () => {
    setupEnv({ SESSION_TTL_HOURS: "" });
    const { getSessionTtlHours } = await import("@/lib/config");
    expect(getSessionTtlHours()).toBe(4);
  });

  it("returns default 4 when SESSION_TTL_HOURS is invalid", async () => {
    setupEnv({ SESSION_TTL_HOURS: "abc" });
    const { getSessionTtlHours } = await import("@/lib/config");
    expect(getSessionTtlHours()).toBe(4);
  });

  it("returns default 4 when SESSION_TTL_HOURS is zero", async () => {
    setupEnv({ SESSION_TTL_HOURS: "0" });
    const { getSessionTtlHours } = await import("@/lib/config");
    expect(getSessionTtlHours()).toBe(4);
  });
});

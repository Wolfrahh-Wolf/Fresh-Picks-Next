/**
 * Unit tests for the mailer abstraction.
 *
 * Tests:
 * - Config validation: provider selection, stub rejection, required vars
 * - sendEmail result envelope shape
 * - Stub transport behavior (logs, returns SUCCESS)
 * - Health check
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";

function setEnv(env: Record<string, string>): void {
  // Clear all mailer-related keys first
  for (const key of Object.keys(process.env)) {
    if (
      key.startsWith("MAILER_") ||
      key.startsWith("SMTP_") ||
      key === "RESEND_API_KEY" ||
      key === "NODE_ENV" ||
      key === "POSTGRES_HOST" ||
      key === "POSTGRES_PORT" ||
      key === "POSTGRES_USER" ||
      key === "POSTGRES_DB" ||
      key === "POSTGRES_PASSWORD" ||
      key === "REDIS_URL" ||
      key === "SESSION_HMAC_SECRET" ||
      key === "SESSION_TTL_HOURS" ||
      key === "APP_URL" ||
      key === "FREEBIE_TRIGGER_AMOUNT" ||
      key === "MINIMUM_ORDER_AMOUNT"
    ) {
      delete process.env[key];
    }
  }
  // Set new values
  for (const [k, v] of Object.entries(env)) {
    process.env[k] = v;
  }
}

beforeEach(() => {
  vi.resetModules();
  // Set minimal required env so that imports succeed
  setEnv({
    NODE_ENV: "test",
    POSTGRES_HOST: "localhost",
    POSTGRES_PORT: "5432",
    POSTGRES_USER: "freshpicks",
    POSTGRES_DB: "freshpicks",
    POSTGRES_PASSWORD: "test",
    REDIS_URL: "redis://localhost:6379",
    SESSION_HMAC_SECRET: "a".repeat(64),
    SESSION_TTL_HOURS: "4",
    APP_URL: "http://localhost:3000",
    FREEBIE_TRIGGER_AMOUNT: "500",
    MINIMUM_ORDER_AMOUNT: "100",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("config validation", () => {
  it("should throw when MAILER_PROVIDER is missing", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
    });

    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(
      /Missing required environment variables: MAILER_PROVIDER/
    );
  });

  it("should throw when MAILER_PROVIDER has an invalid value", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "invalid-provider",
    });

    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(
      /Invalid MAILER_PROVIDER.*Must be one of/
    );
  });

  it("should accept smtp as a valid provider", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "smtp",
      SMTP_HOST: "smtp.example.com",
      SMTP_PORT: "587",
      SMTP_USER: "user@example.com",
      SMTP_PASS: "secret",
      SMTP_FROM: "noreply@example.com",
    });

    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).not.toThrow();
  });

  it("should accept resend as a valid provider", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "resend",
      RESEND_API_KEY: "re_live_fake_key",
    });

    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).not.toThrow();
  });

  it("should reject stub provider at validation time", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "stub",
    });

    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(
      /Invalid MAILER_PROVIDER.*Must be one of: smtp, resend/
    );
  });

  it("should validate smtp-specific required vars", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "smtp",
      SMTP_HOST: "smtp.example.com",
      SMTP_PORT: "587",
      SMTP_USER: "user@example.com",
      SMTP_FROM: "noreply@example.com",
    });
    delete process.env.SMTP_PASS;

    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing.*SMTP_PASS/);
  });

  it("should validate resend-specific required vars", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "resend",
    });
    delete process.env.RESEND_API_KEY;

    const { validateEnv } = await import("@/lib/config");
    expect(() => validateEnv()).toThrow(/Missing.*RESEND_API_KEY/);
  });
});

describe("mailer config", () => {
  it("should return smtp config with secure=false for port 587", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "smtp",
      SMTP_HOST: "smtp.example.com",
      SMTP_PORT: "587",
      SMTP_USER: "user@example.com",
      SMTP_PASS: "secret",
      SMTP_FROM: "noreply@example.com",
    });

    const { getMailerConfig } = await import("@/lib/config");
    const cfg = getMailerConfig();

    expect(cfg.provider).toBe("smtp");
    expect(cfg.smtp).not.toBeNull();
    expect(cfg.smtp!.host).toBe("smtp.example.com");
    expect(cfg.smtp!.port).toBe(587);
    expect(cfg.smtp!.secure).toBe(false);
  });

  it("should return smtp config with secure=true for port 465", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "smtp",
      SMTP_HOST: "smtp.example.com",
      SMTP_PORT: "465",
      SMTP_USER: "user@example.com",
      SMTP_PASS: "secret",
      SMTP_FROM: "noreply@example.com",
    });

    const { getMailerConfig } = await import("@/lib/config");
    const cfg = getMailerConfig();

    expect(cfg.smtp!.secure).toBe(true);
  });

  it("should return resend config when provider is resend", async () => {
    setEnv({
      NODE_ENV: "test",
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "freshpicks",
      POSTGRES_DB: "freshpicks",
      POSTGRES_PASSWORD: "test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_HMAC_SECRET: "a".repeat(64),
      SESSION_TTL_HOURS: "4",
      APP_URL: "http://localhost:3000",
      FREEBIE_TRIGGER_AMOUNT: "500",
      MINIMUM_ORDER_AMOUNT: "100",
      MAILER_PROVIDER: "resend",
      RESEND_API_KEY: "re_live_test_key",
    });

    const { getMailerConfig } = await import("@/lib/config");
    const cfg = getMailerConfig();

    expect(cfg.provider).toBe("resend");
    expect(cfg.resend).not.toBeNull();
    expect(cfg.resend!.apiKey).toBe("re_live_test_key");
  });
});

describe("mailer-stub behavior", () => {
  it("should log to console and return SUCCESS", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const { sendEmailViaStub } = await import("@/lib/mailer-stub");

    const result = await sendEmailViaStub({
      to: "test@example.com",
      subject: "Stub test",
      html: "<p>Stub body</p>",
    });

    expect(result.status).toBe("SUCCESS");
    expect(result.message).toContain("stub");
    expect(consoleSpy).toHaveBeenCalledWith(
      "[Mailer Stub]",
      expect.objectContaining({
        to: "test@example.com",
        subject: "Stub test",
      })
    );

    consoleSpy.mockRestore();
  });

  it("should handle multi-recipient to array", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const { sendEmailViaStub } = await import("@/lib/mailer-stub");

    await sendEmailViaStub({
      to: ["user1@example.com", "user2@example.com"],
      subject: "Multi-recipient test",
      text: "Plain text body",
    });

    expect(consoleSpy).toHaveBeenCalledWith(
      "[Mailer Stub]",
      expect.objectContaining({
        to: ["user1@example.com", "user2@example.com"],
      })
    );

    consoleSpy.mockRestore();
  });
});

describe("error envelope shape", () => {
  it("should return { status, message } — always", async () => {
    const { sendEmailViaStub } = await import("@/lib/mailer-stub");

    const result = await sendEmailViaStub({
      to: "test@example.com",
      subject: "Envelope test",
      html: "<p>Body</p>",
    });

    expect(result.status).toBe("SUCCESS");
    expect(result.message).toBeDefined();
    expect(typeof result.message).toBe("string");
    expect(result.message.length).toBeGreaterThan(0);
  });
});

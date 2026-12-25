/**
 * Unit tests for the mailer abstraction.
 *
 * Tests:
 * - Config validation: provider selection, stub rejection, required vars
 * - sendEmail result envelope shape
 * - Stub transport behavior (logs, returns SUCCESS)
 * - sendEmail stub-guard routing (D9 pins P1–P5 — first direct coverage)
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

// ── sendEmail stub-guard routing (D9 pins P1–P5) ──────────────────────────
//
// First direct coverage of sendEmail (the suites above exercise
// validateEnv / getMailerConfig / sendEmailViaStub directly). Pattern per the
// existing suites: setEnv + vi.resetModules() + dynamic import("@/lib/mailer")
// per pin (module-level config cache) + console spy on "[Mailer Stub]".
// Pins P4/P5 normalize a possible rejection via .catch().
//
// These pins prove the RUNTIME routing semantics (under vitest NODE_ENV is a
// plain runtime read). The compile-time DCE of the guard in built artifacts
// is proven separately by the V1/V3/V4 artifact checkpoints — mirroring the
// razorpay-side D5 (pins) / D6 (artifacts) split.

describe("sendEmail stub-guard routing", () => {
  const GUARD_PROBE_OPTIONS = {
    to: "guard-probe@example.com",
    subject: "Stub guard pin",
    html: "<p>Guard pin body</p>",
  };

  // P1: THE FIXED BUG — development + stub provider must route to the stub.
  // Pre-fix, the inner comparison NODE_ENV !== "test" was compile-time baked
  // (Turbopack): under next dev NODE_ENV bakes "development" → the FATAL
  // throw fired unconditionally → the stub return was unreachable → the
  // documented MAILER_PROVIDER=stub dev recipe was broken (V1/V2 evidence).
  it("routes to the stub under NODE_ENV=development (the fixed dev-recipe bug)", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    setEnv({
      NODE_ENV: "development",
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
    vi.resetModules();

    const { sendEmail } = await import("@/lib/mailer");
    const result = await sendEmail(GUARD_PROBE_OPTIONS);

    expect(result.status).toBe("SUCCESS");
    expect(consoleSpy).toHaveBeenCalledWith(
      "[Mailer Stub]",
      expect.objectContaining({
        to: "guard-probe@example.com",
        subject: "Stub guard pin",
      })
    );

    consoleSpy.mockRestore();
  });

  // P2: fixture-env sanity — NODE_ENV=test (the vitest default) + stub also
  // routes to the stub.
  it("routes to the stub under NODE_ENV=test", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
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
    vi.resetModules();

    const { sendEmail } = await import("@/lib/mailer");
    const result = await sendEmail(GUARD_PROBE_OPTIONS);

    expect(result.status).toBe("SUCCESS");
    expect(consoleSpy).toHaveBeenCalledWith(
      "[Mailer Stub]",
      expect.objectContaining({
        to: "guard-probe@example.com",
        subject: "Stub guard pin",
      })
    );

    consoleSpy.mockRestore();
  });

  // P3: production blocked — NODE_ENV bakes "production" → the guard throws
  // the FATAL error (message byte-identical to pre-fix; the flip only changed
  // WHEN it fires). In the compiled app the throw is statically KEPT and the
  // stub return DCE'd (V4 checkpoint); this pin proves the runtime semantics.
  it("throws the FATAL error under NODE_ENV=production", async () => {
    setEnv({
      NODE_ENV: "production",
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
    vi.resetModules();

    const { sendEmail } = await import("@/lib/mailer");
    await expect(sendEmail(GUARD_PROBE_OPTIONS)).rejects.toThrow(
      /FATAL: Stub mailer/
    );
  });

  // P4: MAILER_PROVIDER unset → getRawProvider defaults to "smtp" → the stub
  // is NEVER selected. The downstream failure mode (getMailerConfig does no
  // validation: an undefined provider falls through to the resend branch with
  // an undefined API key → the Resend SDK throws synchronously → caught →
  // ERROR result) is PRE-EXISTING and out of scope; the pin proves
  // stub-unreachability + non-success only. Normalized via .catch().
  it("never selects the stub when MAILER_PROVIDER is unset", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    setEnv({
      NODE_ENV: "development",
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
      // MAILER_PROVIDER deliberately absent — setEnv clears it.
    });
    vi.resetModules();

    const { sendEmail } = await import("@/lib/mailer");
    const result = await sendEmail(GUARD_PROBE_OPTIONS).catch(
      (err: unknown) => ({ status: "ERROR" as const, message: String(err) })
    );

    expect(result.status).not.toBe("SUCCESS");
    const stubCalls = consoleSpy.mock.calls.filter(
      (args) => args[0] === "[Mailer Stub]"
    );
    expect(stubCalls).toHaveLength(0);

    consoleSpy.mockRestore();
  });

  // P5: strict-value fail-closed — "Stub" (wrong case) is NOT the stub
  // provider: the outer condition requires EXACTLY "stub" (D1-consistent).
  // Downstream behavior is the same pre-existing resend-quirk path as P4.
  it('never selects the stub for MAILER_PROVIDER="Stub" (wrong case)', async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    setEnv({
      NODE_ENV: "development",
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
      MAILER_PROVIDER: "Stub",
    });
    vi.resetModules();

    const { sendEmail } = await import("@/lib/mailer");
    const result = await sendEmail(GUARD_PROBE_OPTIONS).catch(
      (err: unknown) => ({ status: "ERROR" as const, message: String(err) })
    );

    expect(result.status).not.toBe("SUCCESS");
    const stubCalls = consoleSpy.mock.calls.filter(
      (args) => args[0] === "[Mailer Stub]"
    );
    expect(stubCalls).toHaveLength(0);

    consoleSpy.mockRestore();
  });
});

// ── Attachment support (PD-7, Module 9 Step 4) ─────────────────────────────
//
// Receipt emails attach the generated PDF (Step 5).  The stub must capture
// attachment metadata (filename + byte size) WITHOUT logging the payload;
// real transports receive { filename, content } verbatim (nodemailer and
// Resend both accept that shape — pass-through proven by typecheck).

describe("attachment support (PD-7)", () => {
  const PDF_CONTENT = Buffer.from("%PDF-1.4 test bytes");
  const SECOND_CONTENT = Buffer.from("second attachment");
  const ATTACHMENTS = [
    { filename: "O1001_U1001.pdf", content: PDF_CONTENT },
    { filename: "U1002_O1002.pdf", content: SECOND_CONTENT },
  ];

  it("stub logs attachment filename + byte size (never the payload)", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const { sendEmailViaStub } = await import("@/lib/mailer-stub");
    const result = await sendEmailViaStub({
      to: "receipt@example.com",
      subject: "Your Fresh Picks receipt",
      attachments: ATTACHMENTS,
    });

    expect(result.status).toBe("SUCCESS");
    expect(consoleSpy).toHaveBeenCalledWith(
      "[Mailer Stub]",
      expect.objectContaining({
        to: "receipt@example.com",
        attachments: [
          { filename: "O1001_U1001.pdf", bytes: PDF_CONTENT.length },
          { filename: "U1002_O1002.pdf", bytes: SECOND_CONTENT.length },
        ],
      })
    );
    // The payload itself must never be logged.
    const logged = consoleSpy.mock.calls.find(
      (args) => args[0] === "[Mailer Stub]"
    )?.[1] as { attachments?: unknown[] } | undefined;
    expect(JSON.stringify(logged)).not.toContain(PDF_CONTENT.toString("latin1"));

    consoleSpy.mockRestore();
  });

  it("stub logs undefined attachments when none supplied", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const { sendEmailViaStub } = await import("@/lib/mailer-stub");
    await sendEmailViaStub({
      to: "receipt@example.com",
      subject: "No attachments",
    });

    const logged = consoleSpy.mock.calls.find(
      (args) => args[0] === "[Mailer Stub]"
    )?.[1] as { attachments?: unknown } | undefined;
    expect(logged?.attachments).toBeUndefined();

    consoleSpy.mockRestore();
  });

  it("sendEmail routes attachments through to the stub transport", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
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
    vi.resetModules();

    const { sendEmail } = await import("@/lib/mailer");
    const result = await sendEmail({
      to: "receipt@example.com",
      subject: "Receipt attachment routing pin",
      attachments: ATTACHMENTS,
    });

    expect(result.status).toBe("SUCCESS");
    expect(consoleSpy).toHaveBeenCalledWith(
      "[Mailer Stub]",
      expect.objectContaining({
        subject: "Receipt attachment routing pin",
        attachments: [
          { filename: "O1001_U1001.pdf", bytes: PDF_CONTENT.length },
          { filename: "U1002_O1002.pdf", bytes: SECOND_CONTENT.length },
        ],
      })
    );

    consoleSpy.mockRestore();
  });
});

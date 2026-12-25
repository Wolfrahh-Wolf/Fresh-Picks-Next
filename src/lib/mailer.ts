/**
 * Mailer abstraction — provider-agnostic email sending.
 *
 * Provider is selected via `MAILER_PROVIDER` env var:
 *   - `smtp`  → SMTP transport (nodemailer)
 *   - `resend` → Resend transport (Resend SDK)
 *
 * The `stub` provider exists ONLY for testing.  It runs when NODE_ENV is
 * not production (the dev recipe); a production build bakes
 * NODE_ENV="production", keeping the fatal throw and making the stub
 * unreachable (SECURITY.md, DEPLOYMENT.md).
 *
 * Returns { status: "SUCCESS" | "ERROR", message: string } on every call.
 */

import { getMailerConfig, type MailerConfig } from "./config";

// Lazy imports — provider modules are only loaded when selected
import * as mailerSmtp from "./mailer-smtp";
import * as mailerResend from "./mailer-resend";
import * as mailerStub from "./mailer-stub";

/** Shape of a sendEmail call. */
export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  from?: string;
  cc?: string | string[];
  bcc?: string | string[];
  /** File attachments (PD-7 — receipt emails attach the generated PDF). */
  attachments?: { filename: string; content: Buffer }[];
}

/** Shape of a sendEmail result. */
export interface SendEmailResult {
  status: "SUCCESS" | "ERROR";
  message: string;
}

/** The mailer config, validated once at startup. */
let config: MailerConfig | null = null;

/**
 * Get the raw mailer provider string (before validation).
 * Used for the production guard.
 */
function getRawProvider(): string {
  return process.env.MAILER_PROVIDER ?? "smtp";
}

/**
 * Get the current mailer config (validates on first access).
 */
function getConfig(): MailerConfig {
  if (config) return config;
  config = getMailerConfig();
  return config;
}

/**
 * Send an email via the configured provider.
 *
 * The `stub` provider runs outside production and is hard-blocked when
 * NODE_ENV bakes "production" (fatal throw; the stub is unreachable).
 *
 * @returns { status: "SUCCESS" | "ERROR", message: string }
 */
export async function sendEmail(
  options: SendEmailOptions
): Promise<SendEmailResult> {
  // Production guard: check raw env value before validation
  const rawProvider = getRawProvider();
  if (rawProvider === "stub") {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "FATAL: Stub mailer is not permitted in production. " +
          "Set MAILER_PROVIDER to 'smtp' or 'resend' in your environment."
      );
    }
    return mailerStub.sendEmailViaStub(options);
  }

  const cfg = getConfig();

  if (cfg.provider === "smtp") {
    if (!cfg.smtp) {
      return {
        status: "ERROR",
        message: "SMTP mailer configured but SMTP config is missing",
      };
    }
    return mailerSmtp.sendEmailViaSmtp(options, cfg.smtp);
  }

  // resend
  if (!cfg.resend) {
    return {
      status: "ERROR",
      message: "Resend mailer configured but API key is missing",
    };
  }
  return mailerResend.sendEmailViaResend(options, cfg.resend.apiKey);
}

/**
 * Check the health of the configured mailer transport.
 *
 * For SMTP: verifies the SMTP connection.
 * For Resend: pings the API via listing emails (limit 1).
 *
 * @returns { healthy: boolean, message: string }
 */
export async function checkMailerHealth(): Promise<{
  healthy: boolean;
  message: string;
}> {
  const rawProvider = getRawProvider();

  if (rawProvider === "stub") {
    return { healthy: true, message: "Stub mailer (test-only)" };
  }

  const cfg = getConfig();

  if (cfg.provider === "smtp") {
    if (!cfg.smtp) {
      return { healthy: false, message: "SMTP config missing" };
    }
    const ok = await mailerSmtp.verifySmtpConnection(cfg.smtp);
    return ok
      ? { healthy: true, message: "SMTP connection OK" }
      : { healthy: false, message: "SMTP connection failed" };
  }

  // resend
  if (!cfg.resend) {
    return { healthy: false, message: "Resend API key missing" };
  }
  const ok = await mailerResend.verifyResendApiKey(cfg.resend.apiKey);
  return ok
    ? { healthy: true, message: "Resend API OK" }
    : { healthy: false, message: "Resend API failed" };
}

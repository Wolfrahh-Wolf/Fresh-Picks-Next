/**
 * Configuration validation — single source of truth for environment variables.
 *
 * Every required variable is checked at startup; missing values fail fast,
 * naming the exact variable (NFR-004).  Optional variables with defaults are
 * documented but not required.
 *
 * SECURITY.md § Secrets: all secrets are env-only; no secret value appears here.
 */

export function validateEnv(): void {
  const required: { key: string; label: string }[] = [
    { key: "POSTGRES_HOST", label: "POSTGRES_HOST" },
    { key: "POSTGRES_PORT", label: "POSTGRES_PORT" },
    { key: "POSTGRES_USER", label: "POSTGRES_USER" },
    { key: "POSTGRES_DB", label: "POSTGRES_DB" },
    { key: "POSTGRES_PASSWORD", label: "POSTGRES_PASSWORD" },
    { key: "REDIS_URL", label: "REDIS_URL" },
    { key: "SESSION_HMAC_SECRET", label: "SESSION_HMAC_SECRET" },
    { key: "SESSION_TTL_HOURS", label: "SESSION_TTL_HOURS" },
    { key: "APP_URL", label: "APP_URL" },
    // Mailer — at least one provider must be configured
    { key: "MAILER_PROVIDER", label: "MAILER_PROVIDER" },
    // Checkout — minimum order amount (rupees, default 100)
    { key: "MINIMUM_ORDER_AMOUNT", label: "MINIMUM_ORDER_AMOUNT" },
    // Checkout — freebie trigger amount (rupees, default 500)
    { key: "FREEBIE_TRIGGER_AMOUNT", label: "FREEBIE_TRIGGER_AMOUNT" },
  ];

  const missing: string[] = [];

  for (const { key, label } of required) {
    const value = process.env[key];
    if (!value || value.trim() === "") {
      missing.push(label);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}`
    );
  }

  // Validate MAILER_PROVIDER value
  const provider = process.env.MAILER_PROVIDER!;
  const validProviders = ["smtp", "resend"];
  if (!validProviders.includes(provider)) {
    throw new Error(
      `Invalid MAILER_PROVIDER: "${provider}". Must be one of: ${validProviders.join(", ")}.`
    );
  }

  // Validate SESSION_TTL_HOURS
  const ttl = parseInt(process.env.SESSION_TTL_HOURS!, 10);
  if (isNaN(ttl) || ttl <= 0) {
    throw new Error(
      "SESSION_TTL_HOURS must be a positive integer"
    );
  }

  // Validate provider-specific required vars
  if (provider === "smtp") {
    const smtpRequired = [
      { key: "SMTP_HOST", label: "SMTP_HOST" },
      { key: "SMTP_FROM", label: "SMTP_FROM" },
    ];
    for (const { key, label } of smtpRequired) {
      if (!process.env[key] || process.env[key]!.trim() === "") {
        missing.push(label);
      }
    }
    const smtpPass = process.env.SMTP_PASS;
    if (!smtpPass || smtpPass.trim() === "") {
      missing.push("SMTP_PASS");
    }
  }

  if (provider === "resend") {
    if (!process.env.RESEND_API_KEY || process.env.RESEND_API_KEY!.trim() === "") {
      missing.push("RESEND_API_KEY");
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables for mailer (${provider}): ${missing.join(", ")}`
    );
  }
}

/** Mailer config object — validated at startup, read-only after. */
export interface MailerConfig {
  provider: "smtp" | "resend";
  smtp: {
    host: string;
    port: number;
    user: string;
    pass: string;
    from: string;
    secure: boolean;
  } | null;
  resend: {
    apiKey: string;
  } | null;
}

export function getMailerConfig(): MailerConfig {
  const provider = process.env.MAILER_PROVIDER as "smtp" | "resend";

  if (provider === "smtp") {
    return {
      provider: "smtp",
      smtp: {
        host: process.env.SMTP_HOST!,
        port: parseInt(process.env.SMTP_PORT ?? "587", 10) || 587,
        user: process.env.SMTP_USER ?? "",
        pass: process.env.SMTP_PASS ?? "",
        from: process.env.SMTP_FROM!,
        secure: parseInt(process.env.SMTP_PORT ?? "587", 10) === 465,
      },
      resend: null,
    };
  }

  // resend
  return {
    provider: "resend",
    smtp: null,
    resend: {
      apiKey: process.env.RESEND_API_KEY!,
    },
  };
}

/**
 * Get SESSION_TTL_HOURS from environment.
 * Required variable — validated in validateEnv().
 */
export function getSessionTtlHours(): number {
  const ttl = parseInt(process.env.SESSION_TTL_HOURS!, 10);
  return isNaN(ttl) || ttl <= 0 ? 4 : ttl;
}

/**
 * Get FREEBIE_TRIGGER_AMOUNT from environment.
 * Defaults to 5000 if not set.
 */
export function getFreebieTriggerAmount(): number {
  const val = process.env.FREEBIE_TRIGGER_AMOUNT;
  if (val) {
    const n = parseInt(val, 10);
    if (!isNaN(n) && n > 0) return n;
  }
  return 5000; // default
}

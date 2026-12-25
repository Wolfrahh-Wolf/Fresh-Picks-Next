/**
 * SMTP transport using nodemailer.
 *
 * Creates a nodemailer transporter from the validated SMTP configuration and
 * sends email via the `sendMail` interface.  Returns { status, message } on
 * every call (never throws — errors are caught and returned).
 */

import nodemailer from "nodemailer";
import type { MailerConfig } from "./config";
import type { SendEmailOptions, SendEmailResult } from "./mailer";

// Transporter type — cast to unknown to work around type version mismatch
// between @types/nodemailer and nodemailer 10.x
type Transporter = ReturnType<typeof nodemailer.createTransport>;

let transporter: Transporter | null = null;

/**
 * Get or create the nodemailer SMTP transporter (singleton).
 */
function getTransporter(config: NonNullable<MailerConfig["smtp"]>): Transporter {
  if (transporter) return transporter;

  transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure, // true for 465, false for 587
    auth: config.user
      ? {
          user: config.user,
          pass: config.pass,
        }
      : undefined,
    tls: {
      rejectUnauthorized: true,
    },
    connectionTimeout: 10_000, // 10s connect timeout
    socketTimeout: 30_000, // 30s socket timeout
  });

  return transporter;
}

/**
 * Verify the SMTP connection (used by health check).
 *
 * @returns true if the transport can connect and authenticate
 */
export async function verifySmtpConnection(config: NonNullable<MailerConfig["smtp"]>): Promise<boolean> {
  try {
    const transport = getTransporter(config);
    await transport.verify();
    return true;
  } catch {
    return false;
  }
}

/**
 * Send an email via SMTP.
 *
 * @returns { status: "SUCCESS" | "ERROR", message: string }
 */
export async function sendEmailViaSmtp(
  options: SendEmailOptions,
  config: NonNullable<MailerConfig["smtp"]>
): Promise<SendEmailResult> {
  try {
    const transport = getTransporter(config);

    const mailOptions: Record<string, unknown> = {
      from: config.from,
      to: options.to,
      subject: options.subject,
    };

    if (options.html) mailOptions.html = options.html;
    if (options.text) mailOptions.text = options.text;
    if (options.cc) mailOptions.cc = options.cc;
    if (options.bcc) mailOptions.bcc = options.bcc;
    // Nodemailer accepts { filename, content: Buffer } attachment shapes.
    if (options.attachments) mailOptions.attachments = options.attachments;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const info = await (transport.sendMail as (opts: any) => Promise<{ messageId: string }>) (mailOptions);

    return {
      status: "SUCCESS",
      message: `Email sent via SMTP (messageId: ${info.messageId})`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: "ERROR",
      message: `SMTP send failed: ${message}`,
    };
  }
}

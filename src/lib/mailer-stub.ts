/**
 * Stub transport — logs emails to console instead of sending.
 *
 * CRITICAL: This transport MUST NEVER be used in production.
 *
 * Production guard is enforced in `mailer.ts` — the stub runs only when
 * `MAILER_PROVIDER=stub` outside production.  A production build bakes
 * NODE_ENV="production", compile-time-blocking the stub AND keeping the
 * sendEmail guard's fatal throw as a runtime second line of defense.  This
 * file exists only to support unit tests that verify mailer behavior without
 * sending real emails.
 *
 * @module mailer-stub
 * @hidden
 */

import type { SendEmailOptions, SendEmailResult } from "./mailer";

/**
 * Send via stub — logs the email payload to console.
 *
 * @returns { status: "SUCCESS", message: string } — always succeeds
 */
export async function sendEmailViaStub(
  options: SendEmailOptions
): Promise<SendEmailResult> {
  console.log("[Mailer Stub]", {
    timestamp: new Date().toISOString(),
    to: options.to,
    subject: options.subject,
    html: options.html?.slice(0, 200),
    text: options.text?.slice(0, 200),
    // Log attachment metadata only (names + byte sizes), never the payload.
    attachments: options.attachments?.map((a) => ({
      filename: a.filename,
      bytes: a.content.length,
    })),
  });

  return {
    status: "SUCCESS",
    message: "Email logged (stub — not sent)",
  };
}

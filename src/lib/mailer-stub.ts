/**
 * Stub transport — logs emails to console instead of sending.
 *
 * CRITICAL: This transport MUST NEVER be used in production.
 *
 * Production guard is enforced in `mailer.ts` — the main mailer module throws
 * a fatal error if `MAILER_PROVIDER=stub` when `NODE_ENV !== "test"`.  This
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
  // eslint-disable-next-line no-console
  console.log("[Mailer Stub]", {
    timestamp: new Date().toISOString(),
    to: options.to,
    subject: options.subject,
    html: options.html?.slice(0, 200),
    text: options.text?.slice(0, 200),
  });

  return {
    status: "SUCCESS",
    message: "Email logged (stub — not sent)",
  };
}

/**
 * Resend transport using the Resend Node SDK.
 *
 * Sends email via the Resend API.  Returns { status, message } on every call
 * (never throws — errors are caught and returned).
 */

import { Resend } from "resend";
import type { SendEmailOptions, SendEmailResult } from "./mailer";

let resendClient: Resend | null = null;

/**
 * Get or create the Resend client (singleton).
 */
function getClient(apiKey: string): Resend {
  if (!resendClient) {
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

/**
 * Verify the Resend API key (used by health check).
 *
 * @returns true if the API key is valid
 */
export async function verifyResendApiKey(apiKey: string): Promise<boolean> {
  try {
    const client = getClient(apiKey);
    await client.emails.list({ limit: 1 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Send an email via Resend.
 *
 * @returns { status: "SUCCESS" | "ERROR", message: string }
 */
export async function sendEmailViaResend(
  options: SendEmailOptions,
  apiKey: string
): Promise<SendEmailResult> {
  try {
    const client = getClient(apiKey);

    const fromEmail = options.from || "Fresh Picks <noreply@freshpicks.app>";

    const toAddress = Array.isArray(options.to) ? options.to : [options.to];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sendOpts: Record<string, any> = {
      from: fromEmail,
      to: toAddress,
      subject: options.subject,
    };

    if (options.html) sendOpts.html = options.html;
    if (options.text) sendOpts.text = options.text;
    if (options.cc) sendOpts.cc = Array.isArray(options.cc) ? options.cc : [options.cc];
    if (options.bcc) sendOpts.bcc = Array.isArray(options.bcc) ? options.bcc : [options.bcc];
    // Resend accepts { content: Buffer, filename } attachment shapes.
    if (options.attachments) sendOpts.attachments = options.attachments;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await (client.emails.send as any)(sendOpts);
    const data = result.data;
    const error = result.error;

    if (error) {
      return {
        status: "ERROR",
        message: `Resend send failed: ${error.message}`,
      };
    }

    return {
      status: "SUCCESS",
      message: `Email sent via Resend (id: ${data?.id})`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: "ERROR",
      message: `Resend send failed: ${message}`,
    };
  }
}

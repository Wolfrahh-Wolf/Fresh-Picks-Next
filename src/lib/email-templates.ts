/**
 * Email template strings — imported from .html files at build time.
 *
 * These templates are copied verbatim from the legacy Flask app
 * (legacy-fresh-picks/templates/emails/).
 *
 * Template variables (filled by the mailer layer):
 *   {{ full_name or 'Customer' }}  — user's full name or fallback
 *   {{ otp_code }}                 — 6-digit OTP code
 *   {{ ttl_minutes }}              — OTP validity window
 *   {{ reference }}                — order reference (cancellation flow)
 *   {{ reset_url }}                — full reset-link URL
 */

import { readFileSync } from "fs";
import { join } from "path";

function loadTemplate(filename: string): string {
  const dir = join(process.cwd(), "src", "templates", "emails");
  return readFileSync(join(dir, filename), "utf-8");
}

export const otpRegisterTemplate = loadTemplate("otp_register.html");
export const otpPasswordChangeTemplate = loadTemplate("otp_password_change.html");
export const otpCancelOrderTemplate = loadTemplate("otp_cancel_order.html");
export const passwordResetTemplate = loadTemplate("password_reset.html");

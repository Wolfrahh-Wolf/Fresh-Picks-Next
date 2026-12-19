/**
 * OTP Email Sending Service — sends OTP emails via the configured mailer.
 *
 * Template functions match DESIGN.md legacy copy patterns:
 * - Registration OTP: "Verify your Fresh Picks account"
 * - Login OTP: "Your Fresh Picks login code"
 * - Password Reset: "Reset your Fresh Picks password"
 * - Password Change: "Change your Fresh Picks password"
 * - Cancel Order: "Verify order cancellation"
 *
 * SECURITY: OTP codes are NEVER logged or printed. They only appear
 * inside email templates sent to the recipient.
 */

import { sendEmail } from "@/lib/mailer";

// ── Email templates (inline CSS, email-client compatible) ─────────────────

const BRAND_COLOR = "#007acc";
const BRAND_NAME = "FreshPicks";
const FOOTER_TEXT = "FreshPicks &copy; 2026 &middot; Fresh. Local. Delivered.";

function buildOtpEmailTemplate(
  fullName: string,
  otp: string,
  subject: string,
  heading: string,
  description: string,
  color: string
): { subject: string; html: string; text: string } {
  const safeName = fullName || "Customer";

  return {
    subject,
    html: `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin:0;padding:20px;font-family:Arial,sans-serif;background-color:#f4f4f4;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;padding:30px;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.1);">
    <h1 style="margin:0 0 16px 0;color:${BRAND_COLOR};font-family:Arial,sans-serif;">${BRAND_NAME}</h1>
    <p style="margin:0 0 16px 0;font-family:Arial,sans-serif;color:#333;">Dear ${safeName},</p>
    <p style="margin:0 0 16px 0;font-family:Arial,sans-serif;color:#333;">${description}</p>
    <div style="display:inline-block;padding:12px 18px;border-radius:8px;background:#f4f8fb;border:1px solid #d4e4f2;font-size:28px;letter-spacing:0.25em;font-weight:700;color:${color};font-family:monospace;">${otp}</div>
    <p style="margin:16px 0 0;font-family:Arial,sans-serif;color:#333;">This OTP is valid for <strong>10 minutes</strong>.</p>
    <p style="margin:16px 0 0;font-family:Arial,sans-serif;color:#333;">Regards,<br><strong>${BRAND_NAME}</strong></p>
  </div>
</body>
</html>
`.trim(),
    text: `${BRAND_NAME}\n\nDear ${safeName},\n\n${description}\n\nYour code: ${otp}\n\nThis OTP is valid for 10 minutes.\n\nRegards,\n${BRAND_NAME}`,
  };
}

function buildPasswordResetEmailTemplate(
  fullName: string,
  resetUrl: string
): { subject: string; html: string; text: string } {
  const safeName = fullName || "Customer";

  return {
    subject: "Reset your Fresh Picks password",
    html: `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${BRAND_NAME} - Password Reset</title>
</head>
<body style="margin:0;padding:20px;font-family:Arial,sans-serif;background-color:#f4f4f4;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td align="center" style="padding: 20px 0;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.1);overflow:hidden;">
          <tr>
            <td style="background-color:#2ecc71;padding:24px 30px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:28px;font-family:Arial,sans-serif;">${BRAND_NAME}</h1>
              <p style="margin:4px 0 0;color:#e8f8ef;font-size:14px;">Fresh. Local. Delivered.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:30px;">
              <p style="margin:0 0 16px;font-size:16px;color:#333;">Dear <strong>${safeName}</strong>,</p>
              <p style="margin:0 0 16px;font-size:15px;color:#333;">We received a request to reset the password for your ${BRAND_NAME} account.</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 20px 0;">
                <tr>
                  <td align="center" style="border-radius:6px;background:#2ecc71;">
                    <a href="${resetUrl}" target="_blank" style="display:inline-block;padding:14px 32px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:6px;">Reset My Password</a>
                  </td>
                </tr>
              </table>
              <p style="margin:16px 0 0;font-size:14px;color:#555;">If the button above doesn't work, copy and paste this link into your browser:<br><a href="${resetUrl}" style="color:#2ecc71;word-break:break-all;">${resetUrl}</a></p>
              <div style="margin:24px 0;padding:14px 16px;background-color:#fff9e6;border-radius:6px;border-left:4px solid #f39c12;">
                <p style="margin:0;font-size:13px;color:#8a6d00;"><strong>&#9888; Expiry Notice:</strong> This password reset link will expire in <strong>15 minutes</strong>. If you need a new link, please request another password reset.</p>
              </div>
              <p style="margin:16px 0 0;font-size:13px;color:#888;"><strong>If you didn't request this password reset,</strong> you can safely ignore this email. Your password will remain unchanged.</p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8f8f8;padding:20px 30px;text-align:center;border-top:1px solid #e5e5e5;">
              <p style="margin:0 0 4px;font-size:12px;color:#999;">Thank you for choosing ${BRAND_NAME}</p>
              <p style="margin:0;font-size:11px;color:#aaa;">${FOOTER_TEXT}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`.trim(),
    text: `${BRAND_NAME}\n\nDear ${safeName},\n\nWe received a request to reset the password for your ${BRAND_NAME} account.\n\nReset link: ${resetUrl}\n\nThis link expires in 15 minutes.\n\nIf you didn't request this, you can safely ignore this email.\n\nRegards,\n${BRAND_NAME}`,
  };
}

// ── Public functions (never log OTP plaintext) ─────────────────────────────

/**
 * Send registration OTP email.
 */
export async function sendOtpRegisterEmail(
  email: string,
  otp: string,
  fullName?: string
): Promise<{ success: boolean; error?: string }> {
  const { subject, html, text } = buildOtpEmailTemplate(
    fullName || "",
    otp,
    "Verify your Fresh Picks account",
    "Welcome! Verify your Fresh Picks account.",
    "Your verification OTP is:",
    BRAND_COLOR
  );

  try {
    await sendEmail({ to: email, subject, html, text });
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Email send failed" };
  }
}

/**
 * Send login OTP email.
 */
export async function sendOtpLoginEmail(
  email: string,
  otp: string
): Promise<{ success: boolean; error?: string }> {
  const { subject, html, text } = buildOtpEmailTemplate(
    "",
    otp,
    "Your Fresh Picks login code",
    "Use the code below to log in to your Fresh Picks account.",
    "Your login OTP is:",
    BRAND_COLOR
  );

  try {
    await sendEmail({ to: email, subject, html, text });
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Email send failed" };
  }
}

/**
 * Send password reset email with reset URL.
 */
export async function sendOtpPasswordResetEmail(
  email: string,
  fullName: string,
  resetUrl: string
): Promise<{ success: boolean; error?: string }> {
  const { subject, html, text } = buildPasswordResetEmailTemplate(
    fullName,
    resetUrl
  );

  try {
    await sendEmail({ to: email, subject, html, text });
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Email send failed" };
  }
}

/**
 * Send password change OTP email.
 */
export async function sendOtpPasswordChangeEmail(
  email: string,
  otp: string,
  fullName?: string
): Promise<{ success: boolean; error?: string }> {
  const { subject, html, text } = buildOtpEmailTemplate(
    fullName || "",
    otp,
    "Change your Fresh Picks password",
    "We received a request to change your Fresh Picks account password.",
    "Your password-change OTP is:",
    "#7b4dff"
  );

  try {
    await sendEmail({ to: email, subject, html, text });
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Email send failed" };
  }
}

/**
 * Send order cancellation OTP email.
 */
export async function sendOtpCancelOrderEmail(
  email: string,
  otp: string,
  reference: string,
  fullName?: string
): Promise<{ success: boolean; error?: string }> {
  const { subject, html, text } = buildOtpEmailTemplate(
    fullName || "",
    otp,
    "Verify order cancellation",
    `We received a request to cancel ${reference}.`,
    "Your cancellation OTP is:",
    "#dc3545"
  );

  try {
    await sendEmail({ to: email, subject, html, text });
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Email send failed" };
  }
}

/**
 * POST /api/auth/password-reset/request
 *
 * Request a password reset token.
 *
 * SECURITY: anti-enumeration — same 200 response for known and unknown email.
 * Rate limit: 3 requests per hour per email (Redis-backed).
 * Token: SHA-256 hash of random bytes, stored in users.reset_token_hash.
 * TTL: 15 minutes.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import crypto from "crypto";
import { passwordResetRateLimit } from "@/lib/rate-limit";
import { sendOtpPasswordResetEmail } from "@/lib/auth/otp-email";

export async function POST(req: NextRequest) {
  try {
    let body: { email?: string };
    try {
      body = (await req.json()) as { email?: string };
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }
    const { email } = body;

    if (!email) {
      return NextResponse.json(
        { status: "ERROR", message: "Email is required" },
        { status: 400 }
      );
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Rate limit: 3 per hour per email
    const rateResult = await passwordResetRateLimit(normalizedEmail);
    if (rateResult.temporary) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Service temporarily unavailable. Please try again later.",
        },
        { status: 503 }
      );
    }
    if (!rateResult.allowed) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Too many password reset requests. Try again later.",
          retry_after: rateResult.retryAfter,
        },
        { status: 429 }
      );
    }

    // Look up user by email (always, even if not found, for anti-enumeration)
    const rows = await pool`SELECT user_id, full_name, reset_token_hash FROM users WHERE email = ${normalizedEmail}`;
    const typedRows = rows as unknown as Array<{
      user_id: string;
      full_name: string;
      reset_token_hash: string | null;
    }>;

    // Generate a new one-time token
    const randomBytes = crypto.randomBytes(32);
    const plainToken = randomBytes.toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(plainToken)
      .digest("hex");
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    // Always respond with success (anti-enumeration)
    if (typedRows.length > 0) {
      const user = typedRows[0];

      // Store hashed token + expiry
      await pool`
        UPDATE users SET
          reset_token_hash = ${tokenHash},
          reset_token_expires = ${expiresAt}
        WHERE user_id = ${user.user_id}
      `;

      // Build reset URL (frontend handles the actual reset page)
      const appUrl = process.env.APP_URL || "http://localhost:3000";
      const resetUrl = `${appUrl}/reset-password?token=${plainToken}&email=${encodeURIComponent(normalizedEmail)}`;

      // Send email
      await sendOtpPasswordResetEmail(
        normalizedEmail,
        user.full_name,
        resetUrl
      );
    }
    // For unknown emails: we still return success (anti-enumeration)

    return NextResponse.json(
      {
        status: "SUCCESS",
        message: "If the email exists, a password reset link has been sent.",
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "Password reset request error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

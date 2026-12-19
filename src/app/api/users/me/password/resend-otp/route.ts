/**
 * POST /api/users/me/password/resend-otp
 *
 * Resend the password-change OTP for the logged-in user.
 * Invalidates the old OTP, generates a new one, and sends email.
 * Rate limit: 3 per hour.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/session";
import pool from "@/db";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import crypto from "crypto";
import { otpSendRateLimit } from "@/lib/rate-limit";
import { sendOtpPasswordChangeEmail } from "@/lib/auth/otp-email";

export async function POST(req: NextRequest) {
  try {
    const sessionResult = await getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid || !sessionResult.payload) {
      return NextResponse.json(
        { status: "ERROR", message: "Not authenticated" },
        { status: 401 }
      );
    }

    const { subject_id, session_version } = sessionResult.payload;

    // Verify user exists
    const userRows = await pool`SELECT full_name, email, session_version FROM users WHERE user_id = ${subject_id}`;
    const typedRows = userRows as unknown as Array<{
      full_name: string;
      email: string;
      session_version: number;
    }>;

    if (typedRows.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "User not found" },
        { status: 404 }
      );
    }

    if (typedRows[0].session_version !== session_version) {
      return NextResponse.json(
        { status: "ERROR", message: "Session expired. Please log in again." },
        { status: 401 }
      );
    }

    const user = typedRows[0];

    // Rate limit
    const rateResult = await otpSendRateLimit(user.email, "password-change-resend");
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
          message: "Too many OTP requests. Try again in 1 hour.",
        },
        { status: 429 }
      );
    }

    // Invalidate old password-change OTPs for this user
    await pool`DELETE FROM otp_verifications WHERE flow_key = 'password-change:${subject_id}'`;

    // Generate new OTP
    const otp = generateOtp();
    const salt = generateSalt();
    const otpHash = hashOtp(otp, salt);
    const expiresAt = getOtpExpiry();

    const clientToken = crypto.randomUUID().slice(0, 48);
    const flowKey = `password-change:${subject_id}`;
    const fullKey = `${clientToken}:${flowKey}`;

    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, expires_at, attempts)
      VALUES (${clientToken}, ${flowKey}, ${fullKey}, ${otpHash}, ${salt}, ${user.email}, 'password-change', ${expiresAt}, 0)
    `;

    // Send new OTP email
    await sendOtpPasswordChangeEmail(user.email, otp, user.full_name);

    return NextResponse.json(
      {
        status: "SUCCESS",
        message: "A new code has been sent to your email.",
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "Password change resend-otp error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

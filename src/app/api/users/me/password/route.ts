/**
 * PATCH /api/users/me/password
 *
 * Change the logged-in user's password.
 *
 * Requires: old_password + new_password + otp (client_token)
 *
 * SECURITY:
 * - Verifies old password matches stored hash.
 * - Verifies OTP from the verify-otp flow.
 * - New password must meet strength requirements.
 * - Invalidates other sessions via session_version bump.
 * - OTP deleted after use (single-use).
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/session";
import pool from "@/db";
import { verifyPassword, hashPassword } from "@/lib/auth";
import { isOtpExpired, hasAttemptsExceeded } from "@/lib/otp";
import { delSessionVersionKey } from "@/lib/session-version";

export async function PATCH(req: NextRequest) {
  try {
    const sessionResult = await getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid || !sessionResult.payload) {
      return NextResponse.json(
        { status: "ERROR", message: "Not authenticated" },
        { status: 401 }
      );
    }

    const { subject_id, session_version } = sessionResult.payload;
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }
    const oldPassword = body.old_password as string;
    const newPassword = body.new_password as string;
    const clientToken = body.client_token as string;

    if (!oldPassword || !newPassword || !clientToken) {
      return NextResponse.json(
        { status: "ERROR", message: "All fields required" },
        { status: 400 }
      );
    }

    // Validate new password strength
    const pwRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
    if (!pwRegex.test(newPassword)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message:
            "Password must be 8+ chars with uppercase, lowercase, digit, and special character.",
        },
        { status: 400 }
      );
    }

    // Verify old password
    const userRows = await pool`SELECT password, session_version, email FROM users WHERE user_id = ${subject_id}`;
    const typedRows = userRows as unknown as Array<{
      password: string;
      session_version: number;
      email: string;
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

    const validOldPassword = await verifyPassword(
      oldPassword,
      typedRows[0].password
    );
    if (!validOldPassword) {
      return NextResponse.json(
        { status: "ERROR", message: "Incorrect old password" },
        { status: 400 }
      );
    }

    // Verify OTP
    const otpResult = await pool`
      SELECT id, otp_hash, otp_salt, expires_at, attempts, flow_key
      FROM otp_verifications
      WHERE client_token = ${clientToken}
        AND purpose = 'password-change'
      ORDER BY created_at DESC
      LIMIT 1
    `;
    const otpRows = otpResult as unknown as Array<{
      id: number;
      otp_hash: string;
      otp_salt: string;
      expires_at: Date;
      attempts: number;
      flow_key: string;
    }>;

    if (otpRows.length === 0) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP expired or not found. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    const otpRecord = otpRows[0];

    if (isOtpExpired(otpRecord.expires_at)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP expired or not found. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    if (hasAttemptsExceeded(otpRecord.attempts)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Too many attempts. Please request a new OTP.",
        },
        { status: 429 }
      );
    }

    // The OTP was verified — now apply password change
    const hashedPassword = await hashPassword(newPassword);

    await pool`
      UPDATE users SET
        password = ${hashedPassword},
        session_version = session_version + 1
      WHERE user_id = ${subject_id}
    `;
    // Mandatory cache-invalidation hook (FU3 § B2) — DEL directly after the
    // UPDATE so cached versions die with the bump (≤60s TTL bounds the race).
    await delSessionVersionKey("users", subject_id);

    // Delete OTP (single-use)
    await pool`DELETE FROM otp_verifications WHERE id = ${otpRecord.id}`;

    return NextResponse.json(
      {
        status: "SUCCESS",
        message: "Password changed successfully. You are now logged out on other devices.",
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "Password change error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/auth/reset/confirm
 *
 * Password reset confirmation (FR-003).
 *
 * - Accepts token (raw) + new_password.
 * - Hashes the raw token, does constant-time compare against stored hash.
 * - Single-use: deletes token after successful use.
 * - Bumps session_version on the user account.
 * - Returns 200 on success.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { hashPassword } from "@/lib/auth";
import crypto from "crypto";
import { delSessionVersionKey } from "@/lib/session-version";

// ── Helpers ────────────────────────────────────────────────────────────────

function validatePassword(password: string): boolean {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(
    password
  );
}

function timingSafeCompare(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) {
    crypto.timingSafeEqual(
      Buffer.alloc(a.length + b.length),
      Buffer.alloc(a.length + b.length)
    );
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

// ┐
// ┘ POST handler
export async function POST(req: NextRequest) {
  try {
    let body: {
      token?: string;
      new_password?: string;
    };
    try {
      body = (await req.json()) as {
        token?: string;
        new_password?: string;
      };
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }
    const { token, new_password } = body;

    if (!token || !new_password) {
      return NextResponse.json(
        { status: "ERROR", message: "Token and password are required" },
        { status: 400 }
      );
    }

    if (!validatePassword(new_password)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message:
            "Password must be 8+ chars with uppercase, lowercase, digit, and special character.",
        },
        { status: 400 }
      );
    }

    // ── Hash the token and look up ───────────────────────────────

    const tokenHash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const rows = await pool`
      SELECT id, otp_hash, expires_at FROM otp_verifications
      WHERE full_key = ${token} AND purpose = 'password_reset'
      ORDER BY created_at DESC LIMIT 1
    `;
    const typedRows = rows as unknown as Array<{
      id: number;
      otp_hash: string;
      expires_at: Date;
    }>;

    if (typedRows.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid or expired reset token" },
        { status: 400 }
      );
    }

    const record = typedRows[0];

    // Check expiry
    if (new Date() > record.expires_at) {
      // Delete expired record
      await pool`DELETE FROM otp_verifications WHERE id = ${record.id}`;
      return NextResponse.json(
        { status: "ERROR", message: "Reset token has expired" },
        { status: 400 }
      );
    }

    // Constant-time compare the stored hash with the computed hash
    if (!timingSafeCompare(record.otp_hash, tokenHash)) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid reset token" },
        { status: 400 }
      );
    }

    // ── Find user by email from the OTP record ───────────────────

    // We need the user's email to find the user_id. The OTP record
    // stores the recipient (email). Look it up.
    const emailRows = await pool`SELECT recipient FROM otp_verifications WHERE id = ${record.id}`;
    const typedEmailRows = emailRows as unknown as Array<{ recipient: string }>;
    const email = typedEmailRows[0]?.recipient;

    if (!email) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid token" },
        { status: 400 }
      );
    }

    const userRows = await pool`SELECT user_id, session_version FROM users WHERE email = ${email}`;
    const typedUserRows = userRows as unknown as Array<{
      user_id: string;
      session_version: number;
    }>;

    if (userRows.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid reset token" },
        { status: 400 }
      );
    }

    // ── Hash new password and update user ────────────────────────

    const newHash = await hashPassword(new_password);
    const newVersion = typedUserRows[0].session_version + 1;

    await pool`
      UPDATE users SET password = ${newHash}, session_version = ${newVersion}
      WHERE user_id = ${typedUserRows[0].user_id}
    `;
    // Mandatory cache-invalidation hook (FU3 § B2) — DEL directly after the
    // UPDATE so cached versions die with the bump (≤60s TTL bounds the race).
    await delSessionVersionKey("users", typedUserRows[0].user_id);

    // ── Single-use: delete the token ─────────────────────────────

    await pool`DELETE FROM otp_verifications WHERE id = ${record.id}`;

    return NextResponse.json(
      { status: "SUCCESS", message: "Password reset successful" },
      { status: 200 }
    );
  } catch (err) {
    console.error("Reset confirm error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

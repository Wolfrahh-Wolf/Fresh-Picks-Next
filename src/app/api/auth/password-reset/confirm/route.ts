/**
 * POST /api/auth/password-reset/confirm
 *
 * Confirm a password reset with email + token + new password.
 *
 * SECURITY:
 * - Token is a SHA-256 hash, compared against DB hash.
 * - Single-use: token deleted after successful use.
 * - 15-minute TTL.
 * - Bumps session_version (invalidates other sessions).
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { hashPassword } from "@/lib/auth";
import crypto from "crypto";
import { delSessionVersionKey } from "@/lib/session-version";

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }
    const email = (body.email as string)?.toLowerCase().trim();
    const token = body.token as string;
    const newPassword = body.new_password as string;

    if (!email || !token || !newPassword) {
      return NextResponse.json(
        { status: "ERROR", message: "Email, token, and new password are required" },
        { status: 400 }
      );
    }

    // Validate password strength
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

    // Look up user with non-null reset_token_hash
    const rows = await pool`
      SELECT user_id, reset_token_hash, reset_token_expires, session_version
      FROM users
      WHERE email = ${email}
        AND reset_token_hash IS NOT NULL
      LIMIT 1
    `;
    const typedRows = rows as unknown as Array<{
      user_id: string;
      reset_token_hash: string;
      reset_token_expires: Date;
      session_version: number;
    }>;

    if (typedRows.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid or expired reset token" },
        { status: 400 }
      );
    }

    const user = typedRows[0];

    // Check expiry
    if (new Date() > user.reset_token_expires) {
      // Clean up expired token
      await pool`
        UPDATE users SET reset_token_hash = NULL, reset_token_expires = NULL
        WHERE user_id = ${user.user_id}
      `;
      return NextResponse.json(
        { status: "ERROR", message: "Reset token has expired" },
        { status: 400 }
      );
    }

    // Verify hashed token (constant-time comparison)
    const computedHash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    // Constant-time compare to prevent timing attacks
    const isMatch =
      computedHash.length === user.reset_token_hash.length &&
      crypto.timingSafeEqual(
        Buffer.from(computedHash),
        Buffer.from(user.reset_token_hash)
      );

    if (!isMatch) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid or expired reset token" },
        { status: 400 }
      );
    }

    // Hash new password and update
    const hashedPassword = await hashPassword(newPassword);

    await pool`
      UPDATE users SET
        password = ${hashedPassword},
        reset_token_hash = NULL,
        reset_token_expires = NULL,
        session_version = session_version + 1
      WHERE user_id = ${user.user_id}
    `;
    // Mandatory cache-invalidation hook (FU3 § B2) — DEL directly after the
    // UPDATE so cached versions die with the bump (≤60s TTL bounds the race).
    await delSessionVersionKey("users", user.user_id);

    return NextResponse.json(
      {
        status: "SUCCESS",
        message: "Password reset successful. You can now log in.",
        redirect: "/login/user",
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "Password reset confirm error:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

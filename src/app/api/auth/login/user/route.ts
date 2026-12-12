/**
 * POST /api/auth/login/user
 *
 * Authenticate a customer by username + password.
 * On success: generate OTP, store salted hash, send email.
 *
 * Rate limit: 5 attempts per 15 min per account+IP (Redis-backed).
 * SECURITY: anti-enumeration — same message for unknown user vs wrong password.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { verifyPassword } from "@/lib/auth";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import crypto from "crypto";
import { loginRateLimit } from "@/lib/rate-limit";
import { sendOtpLoginEmail } from "@/lib/auth/otp-email";

export async function POST(req: NextRequest) {
  try {
    const { username, password } = (await req.json()) as {
      username?: string;
      password?: string;
    };

    if (!username || !password) {
      return NextResponse.json(
        { status: "ERROR", message: "Required fields missing" },
        { status: 400 }
      );
    }

    const ip = req.headers.get("x-forwarded-for") ?? "unknown";
    const rateResult = await loginRateLimit("user", username, ip);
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
      const response = NextResponse.json(
        {
          status: "ERROR",
          message: "Too many login attempts. Try again later.",
          retry_after: rateResult.retryAfter,
        },
        { status: 429 }
      );
      response.headers.set("Retry-After", String(rateResult.retryAfter));
      return response;
    }

    // Look up user by username (password column present for seeded data)
    const rows = await pool`SELECT user_id, password, session_version, email FROM users WHERE username = ${username}`;
    const typedRows = rows as unknown as Array<{
      user_id: string;
      password: string;
      session_version: number;
      email: string;
    }>;

    // Anti-enumeration: always do the bcrypt.compare call (even for unknown users)
    // We use a dummy hash for unknown users to keep timing consistent.
    let foundUserId: string | null = null;
    let foundEmail = "";
    let storedHash = "$2b$12$WApznUPhDubN0oe0RgEgHuEkUBwqEDQfdd4LqvA.wVFMjfoQC6f3a";

    if (typedRows.length > 0) {
      const row = typedRows[0];
      foundUserId = row.user_id;
      foundEmail = row.email;
      storedHash = row.password;
    }

    // Always call verifyPassword to prevent timing-based enumeration
    const valid = await verifyPassword(password, storedHash);
    if (!valid || !foundUserId) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid username or password" },
        { status: 401 }
      );
    }

    const otp = generateOtp();
    const salt = generateSalt();
    const otpHash = hashOtp(otp, salt);
    const expiresAt = getOtpExpiry();

    const clientToken = crypto.randomUUID().slice(0, 48);
    const flowKey = `login:user:${foundUserId}`;
    const fullKey = `${clientToken}:${flowKey}`;

    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, expires_at, attempts)
      VALUES (${clientToken}, ${flowKey}, ${fullKey}, ${otpHash}, ${salt}, ${foundEmail}, 'login', ${expiresAt}, 0)
      ON CONFLICT (full_key) DO UPDATE
        SET otp_hash = EXCLUDED.otp_hash,
            otp_salt = EXCLUDED.otp_salt,
            expires_at = EXCLUDED.expires_at,
            attempts = 0
    `;

    // Bump session_version to invalidate other sessions
    await pool`UPDATE users SET session_version = session_version + 1 WHERE user_id = ${foundUserId}`;

    // Send OTP email (never logs plaintext OTP)
    const emailResult = await sendOtpLoginEmail(foundEmail, otp);
    if (!emailResult.success) {
      // Still allow login flow to proceed; mailer failure is non-fatal
      // The frontend will show "Check your email" regardless
    }

    return NextResponse.json(
      {
        status: "SUCCESS",
        message: "OTP sent. Check your email.",
        role: "user",
        redirect: "/login/user",
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Login user error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

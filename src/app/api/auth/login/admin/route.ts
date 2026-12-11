/**
 * POST /api/auth/login/admin
 *
 * Authenticate an admin by username + password.
 * On success: generate OTP, store salted hash, send email.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { verifyPassword } from "@/lib/auth";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import crypto from "node:crypto";

// In-memory rate limiter — development stub only.
// TODO: Replace with Redis-backed rate limiter (M4 mailer/rate limiting)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000; // 15 minutes
  const maxAttempts = 5;

  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }

  entry.count++;
  if (entry.count > maxAttempts) {
    return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  }

  return { allowed: true, retryAfter: 0 };
}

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
    const rateKey = `login:admin:${username}:${ip}`;
    const rateResult = checkRateLimit(rateKey);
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

    const rows = await pool`SELECT admin_id, password, session_version FROM admins WHERE username = ${username}`;
    const typedRows = rows as unknown as Array<{
      admin_id: string;
      password: string;
      session_version: number;
    }>;

    if (typedRows.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid username or password" },
        { status: 401 }
      );
    }

    const { admin_id, password: storedHash } = typedRows[0];

    const valid = await verifyPassword(password, storedHash);
    if (!valid) {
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
    const flowKey = `login:admin:${admin_id}`;
    const fullKey = `${clientToken}:${flowKey}`;

    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, expires_at, attempts)
      VALUES (${clientToken}, ${flowKey}, ${fullKey}, ${otpHash}, ${salt}, '', 'login', ${expiresAt}, 0)
      ON CONFLICT (full_key) DO UPDATE
        SET otp_hash = EXCLUDED.otp_hash,
            otp_salt = EXCLUDED.otp_salt,
            expires_at = EXCLUDED.expires_at,
            attempts = 0
    `;

    await pool`UPDATE admins SET session_version = session_version + 1 WHERE admin_id = ${admin_id}`;

    return NextResponse.json(
      {
        status: "SUCCESS",
        message: "OTP sent. Check your email.",
        role: "admin",
        redirect: "/login/admin",
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Login admin error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

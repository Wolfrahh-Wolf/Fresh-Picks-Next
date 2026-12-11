/**
 * POST /api/auth/login/user
 *
 * Authenticate a customer by username + password.
 * On success: generate OTP, store salted hash, send email.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { verifyPassword } from "@/lib/auth";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import crypto from "node:crypto";

const loginAttempts = new Map<string, number>();

async function checkRateLimit(key: string): Promise<boolean> {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 5;

  const existing = loginAttempts.get(key);
  if (!existing) {
    loginAttempts.set(key, now);
    return true;
  }

  if (now - (existing as number) > windowMs) {
    loginAttempts.set(key, now);
    return true;
  }

  const count = existing as number;
  if (count >= maxAttempts) {
    return false;
  }

  loginAttempts.set(key, count + 1);
  return true;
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
    const rateKey = `login:user:${username}:${ip}`;
    if (!(await checkRateLimit(rateKey))) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Too many login attempts. Try again in 15 minutes.",
        },
        { status: 429 }
      );
    }

    const rows = await pool`SELECT user_id, password, session_version FROM users WHERE username = ${username}`;
    const typedRows = rows as unknown as Array<{
      user_id: string;
      password: string;
      session_version: number;
    }>;

    if (typedRows.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid username or password" },
        { status: 401 }
      );
    }

    const { user_id, password: storedHash } = typedRows[0];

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
    const fullKey = `${clientToken}:login:user:${user_id}`;

    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, expires_at, attempts)
      VALUES (${clientToken}, 'login:user', ${fullKey}, ${otpHash}, ${salt}, '', 'login', ${expiresAt}, 0)
      ON CONFLICT (full_key) DO UPDATE
        SET otp_hash = EXCLUDED.otp_hash,
            otp_salt = EXCLUDED.otp_salt,
            expires_at = EXCLUDED.expires_at,
            attempts = 0
    `;

    await pool`UPDATE users SET session_version = session_version + 1 WHERE user_id = ${user_id}`;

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
    console.error("Login user error:", err);
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

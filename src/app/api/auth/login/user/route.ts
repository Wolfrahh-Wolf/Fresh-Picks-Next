/**
 * POST /api/auth/login/user
 *
 * Authenticate a customer by username + password.
 * On success: generate OTP, store salted hash, send email.
 *
 * Rate limit: 5 per 15 min per account (Redis-backed).
 * Redis error → 503 fail-closed.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { verifyPassword } from "@/lib/auth";
import redis, { ensureConnected } from "@/lib/redis";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import crypto from "crypto";
import { sendOtpLoginEmail } from "@/lib/auth/otp-email";
import { delSessionVersionKey } from "@/lib/session-version";
import { signFlowCookie } from "@/lib/flow-cookie";

// ── Rate limiter (Redis-backed) ────────────────────────────────────────

/**
 * Redis-backed rate limiter for login attempts.
 * 5 attempts per 15 minutes per account.
 * Redis error → throws "redis_unavailable" → caller returns 503.
 */
async function checkRateLimit(key: string): Promise<{ allowed: boolean }> {
  const windowSeconds = 15 * 60; // 15 minutes
  const maxAttempts = 5;

  try {
    await ensureConnected();

    // Check if key exists
    const existing = await redis.get(key);
    if (existing) {
      // Count attempts for this key (stored as a simple counter)
      const count = parseInt(existing as string, 10);
      if (count >= maxAttempts) {
        return { allowed: false };
      }
      // Increment counter
      await redis.incr(key);
      return { allowed: true };
    }

    // First attempt — set key with counter and TTL
    await redis.setex(key, windowSeconds, "1");
    return { allowed: true };
  } catch {
    throw new Error("redis_unavailable");
  }
}

// ┐
// ┘ POST handler
export async function POST(req: NextRequest) {
  try {
    let body: {
      username?: string;
      password?: string;
    };
    try {
      body = (await req.json()) as {
        username?: string;
        password?: string;
      };
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }
    const { username, password } = body;

    if (!username || !password) {
      return NextResponse.json(
        { status: "ERROR", message: "Required fields missing" },
        { status: 400 }
      );
    }

    // FU3 commit 3 (D4): username-only limiter key. Next 16 removed
    // NextRequest.ip and this deployment has no trusted-proxy hop parsing,
    // so a raw client-supplied X-Forwarded-For component would let an
    // attacker rotate the key (and reset the 5/15-min budget) per request.
    const rateKey = `rl:login:user:${username}`;

    let rateAllowed = false;

    try {
      const result = await checkRateLimit(rateKey);
      rateAllowed = result.allowed;
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Service temporarily unavailable" },
        { status: 503 }
      );
    }

    if (!rateAllowed) {
      const response = NextResponse.json(
        {
          status: "ERROR",
          message: "Too many login attempts. Try again later.",
          retry_after: 900, // 15 minutes
        },
        { status: 429 }
      );
      response.headers.set("Retry-After", "900");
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
    // Mandatory cache-invalidation hook (FU3 § B2) — DEL directly after the
    // UPDATE so cached versions die with the bump (≤60s TTL bounds the race).
    await delSessionVersionKey("users", foundUserId);

    // Send OTP email (never logs plaintext OTP)
    const emailResult = await sendOtpLoginEmail(foundEmail, otp);
    if (!emailResult.success) {
      // Still allow login flow to proceed; mailer failure is non-fatal
      // The frontend will show "Check your email" regardless
    }

    const flowExpire = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    // FU3 commit 5 (D8): signed flow cookie (HMAC, domain-separated label).
    const flowCookie = await signFlowCookie(clientToken, new Date(flowExpire));

    const response = NextResponse.json(
      {
        status: "SUCCESS",
        message: "OTP sent. Check your email.",
        role: "user",
        redirect: "/login/user",
      },
      { status: 200 }
    );

    // Issue the flow cookie so /api/auth/verify-otp can resolve the OTP
    // record (client_token → flow_key "login:user:<id>"). Previously this
    // response set NO cookie, so the login OTP flow could never complete
    // in a real browser. Path=/api/auth covers verify-otp (RFC 6265).
    response.headers.set(
      "Set-Cookie",
      `fp_flow=${flowCookie}; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Expires=${new Date(flowExpire).toUTCString()}`
    );

    return response;
  } catch (err) {
    console.error("Login user error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

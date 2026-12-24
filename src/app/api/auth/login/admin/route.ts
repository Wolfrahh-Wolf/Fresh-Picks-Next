/**
 * POST /api/auth/login/admin
 *
 * Authenticate an admin by username + password.
 * On success: generate OTP, store salted hash, send email.
 *
 * Rate limit: 5 attempts per 15 min per account (username-only key; Redis-backed).
 * SECURITY: anti-enumeration — same message for unknown user vs wrong password.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { verifyPassword } from "@/lib/auth";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import crypto from "crypto";
import redis, { ensureConnected } from "@/lib/redis";
import { sendOtpLoginEmail } from "@/lib/auth/otp-email";
import { delSessionVersionKey } from "@/lib/session-version";
import { signFlowCookie } from "@/lib/flow-cookie";

// ── Rate limiter (Redis-backed) ────────────────────────────────────────

/**
 * Username-only windowed counter. Mirrors the window semantics of the
 * previous shared loginRateLimit call (5 attempts per 15 min, EXPIRE on
 * first hit, TTL-based retry-after, fail closed with temporary=true when
 * Redis is down) so the response contract stays byte-identical.
 */
async function checkRateLimit(
  key: string
): Promise<{ allowed: boolean; retryAfter: number; temporary?: boolean }> {
  const maxAttempts = 5;
  const windowMs = 15 * 60 * 1000; // 15 minutes

  try {
    await ensureConnected();

    const current = await redis.incr(key);
    if (current === 1) {
      // First request in this window — set TTL
      await redis.expire(key, Math.ceil(windowMs / 1000));
      return { allowed: true, retryAfter: 0 };
    }

    // Get remaining TTL to calculate retry-after
    const ttl = await redis.ttl(key);
    if (ttl <= 0) {
      // Window expired between incr and ttl — allow
      await redis.del(key);
      return { allowed: true, retryAfter: 0 };
    }

    if (current > maxAttempts) {
      return { allowed: false, retryAfter: ttl };
    }

    return { allowed: true, retryAfter: 0 };
  } catch {
    // Redis down → fail closed with temporary flag
    return { allowed: false, retryAfter: 300, temporary: true };
  }
}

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

    // FU3 auditor F1 (mirrors D4 in login/user): username-only limiter key.
    // A raw client-supplied X-Forwarded-For segment let an attacker rotate
    // the key per request, resetting the 5/15-min budget per username
    // (unlimited online password guesses + bcrypt CPU load).
    const rateKey = `rl:login:admin:${username}`;
    const rateResult = await checkRateLimit(rateKey);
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

    // Look up admin by username
    const rows = await pool`SELECT admin_id, password, session_version, email FROM admins WHERE username = ${username}`;
    const typedRows = rows as unknown as Array<{
      admin_id: string;
      password: string;
      session_version: number;
      email: string;
    }>;

    // Anti-enumeration: always do the bcrypt.compare call
    let foundAdminId: string | null = null;
    let foundEmail = "";
    let storedHash = "$2b$12$WApznUPhDubN0oe0RgEgHuEkUBwqEDQfdd4LqvA.wVFMjfoQC6f3a";

    if (typedRows.length > 0) {
      const row = typedRows[0];
      foundAdminId = row.admin_id;
      foundEmail = row.email;
      storedHash = row.password;
    }

    // Always call verifyPassword to prevent timing-based enumeration
    const valid = await verifyPassword(password, storedHash);
    if (!valid || !foundAdminId) {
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
    const flowKey = `login:admin:${foundAdminId}`;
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

    // Bump session_version
    await pool`UPDATE admins SET session_version = session_version + 1 WHERE admin_id = ${foundAdminId}`;
    // Mandatory cache-invalidation hook (FU3 § B2) — DEL directly after the
    // UPDATE so cached versions die with the bump (≤60s TTL bounds the race).
    await delSessionVersionKey("admins", foundAdminId);

    // Send OTP email (never logs plaintext OTP)
    await sendOtpLoginEmail(foundEmail, otp);

    const flowExpire = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    // FU3 commit 5 (D8): signed flow cookie (HMAC, domain-separated label).
    const flowCookie = await signFlowCookie(clientToken, new Date(flowExpire));

    const response = NextResponse.json(
      {
        status: "SUCCESS",
        message: "OTP sent. Check your email.",
        role: "admin",
        redirect: "/login/admin",
      },
      { status: 200 }
    );

    // Issue the flow cookie so /api/auth/verify-otp can resolve the OTP
    // record (client_token → flow_key "login:admin:<id>"). Previously this
    // response set NO cookie, so the admin login OTP flow could never
    // complete in a real browser. Path=/api/auth covers verify-otp (RFC 6265).
    response.headers.set(
      "Set-Cookie",
      `fp_flow=${flowCookie}; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Expires=${new Date(flowExpire).toUTCString()}`
    );

    return response;
  } catch (err) {
    console.error("Login admin error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

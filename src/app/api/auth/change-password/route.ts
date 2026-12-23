/**
 * POST /api/auth/change-password
 *
 * Password change via OTP (FR-004).
 *
 * - Requires: old_password, new_password, otp_code
 * - Verifies old password via bcrypt
 * - Verifies OTP via salted hash (flow_key: "password_change:{role}:{user_id}")
 * - If both valid: bcrypt new password, bump session_version → all sessions invalidate
 * - Returns 200
 *
 * Rate limit: 1 request / hour / user (Redis). Redis error → 503 fail-closed.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import pool from "@/db";
import { verifyPassword } from "@/lib/auth";
import { verifyOtpCode, isOtpExpired, hasAttemptsExceeded } from "@/lib/otp";
import redis, { ensureConnected } from "@/lib/redis";
import { parseSession } from "@/lib/session";
import { delSessionVersionKey } from "@/lib/session-version";

// ── Helpers ────────────────────────────────────────────────────────────────

function validatePassword(password: string): boolean {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(
    password
  );
}

/**
 * Rate-limit wrapper — Redis-backed, fail-closed on error.
 */
async function checkRateLimit(
  identifier: string
): Promise<{ allowed: boolean }> {
  const key = `rl:change-password:${identifier}`;
  const ttlSeconds = 60 * 60; // 1 hour

  try {
    await ensureConnected();
    const existing = await redis.get(key);
    if (existing) {
      return { allowed: false };
    }
    await redis.setex(key, ttlSeconds, "1");
    return { allowed: true };
  } catch {
    throw new Error("redis_unavailable");
  }
}

// ┐
// ┘ POST handler
export async function POST(req: NextRequest) {
  try {
    // ── Session validation ────────────────────────────────────────

    const cookieStore = await cookies();
    const sessionToken = cookieStore.get("fp_session")?.value;

    if (!sessionToken) {
      return NextResponse.json(
        { status: "ERROR", message: "Unauthorized" },
        { status: 401 }
      );
    }

    const parsed = await parseSession(sessionToken);
    if (!parsed.valid || !parsed.payload?.subject_id) {
      return NextResponse.json(
        { status: "ERROR", message: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = parsed.payload.subject_id;
    const role = parsed.payload.role; // "user" only for this endpoint

    // ── Parse body ────────────────────────────────────────────────

    let body: {
      old_password?: string;
      new_password?: string;
      otp_code?: string;
    };
    try {
      body = (await req.json()) as {
        old_password?: string;
        new_password?: string;
        otp_code?: string;
      };
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }
    const { old_password, new_password, otp_code } = body;

    if (!old_password || !new_password || !otp_code) {
      return NextResponse.json(
        { status: "ERROR", message: "old_password, new_password, and otp_code are required" },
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

    if (new_password === old_password) {
      return NextResponse.json(
        { status: "ERROR", message: "New password must differ from old password" },
        { status: 400 }
      );
    }

    // ── Rate limit ────────────────────────────────────────────────

    let rateOk = false;
    try {
      const limitResult = await checkRateLimit(userId);
      rateOk = limitResult.allowed;
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Service temporarily unavailable" },
        { status: 503 }
      );
    }

    if (!rateOk) {
      return NextResponse.json(
        { status: "ERROR", message: "Too many requests. Try again in 1 hour." },
        { status: 429 }
      );
    }

    // ── Verify old password ───────────────────────────────────────

    const accountRows = await pool`
      SELECT password, session_version FROM users WHERE user_id = ${userId}
    `;
    const typedAccount = accountRows as unknown as Array<{
      password: string;
      session_version: number;
    }>;

    if (typedAccount.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "User not found" },
        { status: 404 }
      );
    }

    const validOld = await verifyPassword(old_password, typedAccount[0].password);
    if (!validOld) {
      return NextResponse.json(
        { status: "ERROR", message: "Old password is incorrect" },
        { status: 400 }
      );
    }

    // ── Verify OTP ────────────────────────────────────────────────

    const flowKeyPattern = `password_change:${role}:${userId}`;
    const otpRows = await pool`
      SELECT id, otp_hash, otp_salt, expires_at, attempts
      FROM otp_verifications
      WHERE flow_key = ${flowKeyPattern}
      ORDER BY created_at DESC LIMIT 1
    `;
    const typedOtp = otpRows as unknown as Array<{
      id: number;
      otp_hash: string;
      otp_salt: string;
      expires_at: Date;
      attempts: number;
    }>;

    if (typedOtp.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "OTP not found. Please request a new one." },
        { status: 400 }
      );
    }

    const otpRecord = typedOtp[0];

    if (isOtpExpired(otpRecord.expires_at)) {
      return NextResponse.json(
        { status: "ERROR", message: "OTP expired. Please request a new one." },
        { status: 400 }
      );
    }

    // FU3 commit 3: attempts cap (S2 — 5 verify attempts per flow; reference
    // pattern verify-otp:121–134). The DB counter IS the flow invalidation:
    // once attempts >= MAX_VERIFY_ATTEMPTS every subsequent attempt 429s
    // until the user requests a new OTP.
    if (hasAttemptsExceeded(otpRecord.attempts)) {
      return NextResponse.json(
        { status: "ERROR", message: "Too many attempts. Please request a new OTP." },
        { status: 429 }
      );
    }

    const validOtp = verifyOtpCode(otp_code, otpRecord.otp_hash, otpRecord.otp_salt);
    if (!validOtp) {
      // FU3 commit 3: count the failed attempt so the cap above can fire
      // (verify-otp:134 pattern).
      await pool`UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ${otpRecord.id}`;
      return NextResponse.json(
        { status: "ERROR", message: "Incorrect OTP. Please try again." },
        { status: 400 }
      );
    }

    // ── Change password ───────────────────────────────────────────

    // We need to hash the new password. Use bcrypt.
    const bcrypt = await import("bcrypt");
    const newHash = await bcrypt.hash(new_password, 12);
    const newVersion = typedAccount[0].session_version + 1;

    await pool`
      UPDATE users SET password = ${newHash}, session_version = ${newVersion}
      WHERE user_id = ${userId}
    `;
    // Mandatory cache-invalidation hook (FU3 § B2) — DEL directly after the
    // UPDATE so cached versions die with the bump (≤60s TTL bounds the race).
    await delSessionVersionKey("users", userId);

    // Delete the OTP record (single-use)
    await pool`DELETE FROM otp_verifications WHERE flow_key = ${flowKeyPattern}`;

    return NextResponse.json(
      { status: "SUCCESS", message: "Password changed successfully" },
      { status: 200 }
    );
  } catch (err) {
    console.error("Change password error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

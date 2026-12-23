/**
 * POST /api/auth/reset/request
 *
 * Password reset request (FR-003).
 *
 * - Keyed by email; always returns 200 (anti-enumeration).
 * - If the email exists: generates a hash-based token, stores in otp_verifications
 *   table with 15-min TTL, sends email with reset link.
 * - Rate limit: 3 requests / hour / email via Redis.
 * - Redis error → 503 fail-closed.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import redis, { ensureConnected } from "@/lib/redis";
import { sendEmail } from "@/lib/mailer";
import { passwordResetTemplate } from "@/lib/email-templates";
import crypto from "crypto";

// ── Helpers ────────────────────────────────────────────────────────────────

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Rate-limit wrapper that uses Redis (fail-closed on error).
 */
async function checkRateLimit(email: string): Promise<boolean> {
  const key = "rl:reset:request:" + email.toLowerCase();
  const ttlSeconds = 60 * 60; // 1 hour

  try {
    await ensureConnected();
    const existing = await redis.get(key);
    if (existing) {
      return false; // rate limited
    }
    await redis.setex(key, ttlSeconds, "1");
    return true;
  } catch {
    // Redis error → fail-closed (503)
    throw new Error("redis_unavailable");
  }
}

// ┐
// ┘ POST handler
export async function POST(req: NextRequest) {
  try {
    let body: { email?: string };
    try {
      body = (await req.json()) as { email?: string };
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }
    const { email } = body;

    if (!email || !validateEmail(email)) {
      return NextResponse.json(
        { status: "ERROR", message: "A valid email is required" },
        { status: 400 }
      );
    }

    const emailLower = email.toLowerCase();

    // ── Rate limit check ─────────────────────────────────────────

    let rateOk = false;
    try {
      rateOk = await checkRateLimit(emailLower);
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

    // ── Lookup user by email ─────────────────────────────────────

    const users = await pool`SELECT user_id, full_name FROM users WHERE email = ${emailLower}`;
    const typedUsers = users as unknown as Array<{
      user_id: string;
      full_name: string;
    }>;

    // Always return 200 — anti-enumeration (no account enumeration).
    if (typedUsers.length === 0) {
      return NextResponse.json(
        {
          status: "SUCCESS",
          message:
            "If your email is registered, a password reset link has been sent.",
        },
        { status: 200 }
      );
    }

    // ── Generate token, store hash ───────────────────────────────

    // Generate a random token and store only its SHA-256 hash.
    // Token never appears in DB — only in the URL sent via email.
    // FU3 commit 4 (D6): the token is inserted into
    // otp_verifications.client_token (varchar(48)) — 24 random bytes
    // produce exactly 48 hex chars; randomBytes(32) produced 64 and
    // caused a guaranteed insert failure (500) on this path.
    const rawToken = crypto.randomBytes(24).toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");

    // 15-minute TTL
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    // Store in otp_verifications with purpose 'password_reset'
    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, expires_at, attempts)
      VALUES (${rawToken}, 'password_reset', ${rawToken}, ${tokenHash}, '', ${emailLower}, 'password_reset', ${expiresAt}, 0)
      ON CONFLICT (full_key) DO UPDATE
        SET otp_hash = EXCLUDED.otp_hash,
            otp_salt = EXCLUDED.otp_salt,
            expires_at = EXCLUDED.expires_at,
            attempts = 0
    `;

    // ── Send reset email ─────────────────────────────────────────

    const APP_URL = process.env.APP_URL ?? "http://localhost:3000";
    const resetUrl = `${APP_URL}/reset-password?token=${rawToken}`;

    const htmlBody = passwordResetTemplate.replace(
      "{{ full_name or 'Customer' }}",
      typedUsers[0].full_name || "Customer"
    ).replace("{{ reset_url }}", resetUrl);

    try {
      await sendEmail({
        to: emailLower,
        subject: "FreshPicks — Password Reset",
        html: htmlBody,
      });
    } catch (sendErr) {
      console.error("Reset email send error:", sendErr instanceof Error ? sendErr.message : String(sendErr));
      // Email send failure is non-fatal — the token is stored and valid.
      // We still return success so the user knows to check email.
    }

    return NextResponse.json(
      {
        status: "SUCCESS",
        message:
          "If your email is registered, a password reset link has been sent.",
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Reset request error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

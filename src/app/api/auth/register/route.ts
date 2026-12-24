/**
 * POST /api/auth/register
 *
 * Start user registration — validate form, check username uniqueness,
 * send registration OTP, issue signed flow cookie (10-min TTL).
 *
 * Rate limit: 3 sends / hour / email (Redis-backed).
 * Redis error → 503 fail-closed.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { hashPassword } from "@/lib/auth";
import redis, { ensureConnected } from "@/lib/redis";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import { nextUserId, isUserPkViolation } from "@/lib/ids";
import crypto from "crypto";
import { sendOtpRegisterEmail } from "@/lib/auth/otp-email";
import { signFlowCookie } from "@/lib/flow-cookie";

// ── Helpers ────────────────────────────────────────────────────────────────

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePassword(password: string): boolean {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(
    password
  );
}

/**
 * Redis-backed rate limiter for OTP sends.
 * 3 sends per hour per email.
 * Redis error → throws "redis_unavailable" → caller returns 503.
 */
async function checkSendLimit(email: string): Promise<boolean> {
  const key = `rl:register:send:${email.toLowerCase()}`;
  const ttlSeconds = 60 * 60; // 1 hour
  const maxSends = 3;

  try {
    await ensureConnected();

    const existing = await redis.get(key);
    if (existing) {
      // Count sends (stored as a counter)
      const count = parseInt(existing as string, 10);
      if (count >= maxSends) {
        return false;
      }
      // Increment counter
      await redis.incr(key);
      return true;
    }

    // First send — set key with counter and TTL
    await redis.setex(key, ttlSeconds, "1");
    return true;
  } catch {
    throw new Error("redis_unavailable");
  }
}

// ┐
// ┘ POST handler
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

    const username = body.username as string;
    const password = body.password as string;
    const fullName = body.full_name as string;
    const email = body.email as string;
    const phone = body.phone as string;
    const door = body.door as string;
    const street = body.street as string;
    const area = body.area as string;
    const pincode = body.pincode as string;

    if (
      !username ||
      !password ||
      !fullName ||
      !email ||
      !phone ||
      !door ||
      !street ||
      !area ||
      !pincode
    ) {
      return NextResponse.json(
        { status: "ERROR", message: "All fields required" },
        { status: 400 }
      );
    }

    if (!validateEmail(email)) {
      return NextResponse.json(
        { status: "ERROR", message: "A valid email is required" },
        { status: 400 }
      );
    }

    if (!validatePassword(password)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message:
            "Password must be 8+ chars with uppercase, lowercase, digit, and special character.",
        },
        { status: 400 }
      );
    }

    const checkResult = await pool`SELECT true AS exists FROM users WHERE username = ${username}`;
    const typedCheck = checkResult as unknown as Array<{ exists: boolean }>;

    if (typedCheck.length > 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Username already exists" },
        { status: 409 }
      );
    }

    // Rate limit check
    let rateOk = false;
    try {
      rateOk = await checkSendLimit(email.toLowerCase());
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Service temporarily unavailable" },
        { status: 503 }
      );
    }

    if (!rateOk) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP send limit exceeded. Try again in 1 hour.",
        },
        { status: 429 }
      );
    }

    // Hash password BEFORE storing
    const hashedPassword = await hashPassword(password);

    // Build address from components
    const address = `${door}, ${street}, ${area}, ${pincode}`;

    // Insert user into DB with hashed password.
    // user_id (FU2-d, spec-aligned): "U####" family allocated by max-scan
    // INSIDE this transaction (DB.md:58/:243, PRD FR-036 — no count+1, no
    // random ids). PK uniqueness is the race guard: on a users_pkey
    // conflict retry ONCE, re-allocating (never silently reuse); a second
    // conflict surfaces via the handler's error path. The retry is scoped
    // to the PK (bundle (a)): other UNIQUE violations — e.g. the
    // uq_users_username index (0001_baseline.sql:19), where a concurrent
    // same-username race cannot be fixed by re-allocation — surface
    // immediately instead of wasting a transaction + skipping an id.
    // Account-creation timing (FU3 D9 — DECIDED): the pre-verify insert IS
    // the design — the users row + bcrypt hash are created here at register;
    // verify-otp gates flow completion. FU3 D7 made email UNIQUE
    // (uq_users_email, 0001_warm_xavin), so a concurrent same-email
    // register surfaces immediately too — same class as the username race.
    const createUser = async (): Promise<void> => {
      await pool.begin(async (tx) => {
        const userId = await nextUserId(tx);
        await tx`
          INSERT INTO users (user_id, username, password, full_name, email, phone, address, session_version)
          VALUES (${userId}, ${username}, ${hashedPassword}, ${fullName}, ${email.toLowerCase()}, ${phone}, ${address}, 0)
        `;
      });
    };

    try {
      await createUser();
    } catch (err) {
      if (isUserPkViolation(err)) {
        // PK race only (bundle (a)): retry once (DB.md:243), re-allocating;
        // a second conflict — or any non-PK unique violation — surfaces.
        await createUser();
      } else {
        throw err;
      }
    }

    // Generate and store OTP
    const otp = generateOtp();
    const salt = generateSalt();
    const otpHash = hashOtp(otp, salt);
    const expiresAt = getOtpExpiry();

    const clientToken = crypto.randomUUID().slice(0, 48);
    const flowKey = "register";
    const fullKey = `${clientToken}:${flowKey}`;

    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, expires_at, attempts)
      VALUES (${clientToken}, ${flowKey}, ${fullKey}, ${otpHash}, ${salt}, ${email.toLowerCase()}, 'register', ${expiresAt}, 0)
    `;

    // Send OTP email (never logs plaintext OTP)
    const emailResult = await sendOtpRegisterEmail(email.toLowerCase(), otp, fullName);
    if (!emailResult.success) {
      // Mailer failure is non-fatal; the response still indicates success
      // The frontend will show the OTP input screen regardless
    }

    const flowExpire = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    // FU3 commit 5 (D8): signed flow cookie (HMAC, domain-separated label).
    const flowCookie = await signFlowCookie(clientToken, new Date(flowExpire));

    const response = NextResponse.json(
      {
        status: "SUCCESS",
        message:
          "Registration OTP created. Complete verification to finish signup.",
        user_email: email.toLowerCase(),
        otp_sent: true,
        otp_message: emailResult.success
          ? "Verification OTP sent to your registered email."
          : "Could not send OTP email. Use resend OTP.",
      },
      { status: 200 }
    );

    response.headers.set(
      "Set-Cookie",
      // Path=/api/auth (not /api/auth/register): RFC 6265 path-match means
      // /api/auth/register would NOT match /api/auth/verify-otp, so the
      // browser would never return the cookie to the verify endpoint.
      `fp_flow=${flowCookie}; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Expires=${new Date(flowExpire).toUTCString()}`
    );

    return response;
  } catch (err) {
    console.error("Register error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

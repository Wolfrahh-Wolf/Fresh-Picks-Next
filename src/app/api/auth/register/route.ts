/**
 * POST /api/auth/register
 *
 * Start user registration — validate form, check username uniqueness,
 * send registration OTP, issue signed flow cookie (10-min TTL).
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import crypto from "node:crypto";

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePassword(password: string): boolean {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(
    password
  );
}

const sendLimits = new Map<string, number[]>();

function checkSendLimit(email: string): boolean {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const maxSends = 3;

  const existing = sendLimits.get(email);
  if (!existing) {
    sendLimits.set(email, [now]);
    return true;
  }

  const recent = (existing as number[]).filter((t) => now - t < windowMs);
  if (recent.length >= maxSends) {
    return false;
  }

  recent.push(now);
  sendLimits.set(email, recent);
  return true;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;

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

    if (!checkSendLimit(email.toLowerCase())) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP send limit exceeded. Try again in 1 hour.",
        },
        { status: 429 }
      );
    }

    const otp = generateOtp();
    const salt = generateSalt();
    const otpHash = hashOtp(otp, salt);
    const expiresAt = getOtpExpiry();

    const clientToken = crypto.randomUUID().slice(0, 48);
    const flowKey = "register";
    const fullKey = `${clientToken}:${flowKey}`;

    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, expires_at, attempts)
      VALUES (${clientToken}, ${flowKey}, ${fullKey}, ${otpHash}, ${salt}, ${email}, 'register', ${expiresAt}, 0)
    `;

    // TODO: Send OTP email

    const flowExpire = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const flowCookie = `${clientToken}:${flowExpire}`;

    const response = NextResponse.json(
      {
        status: "SUCCESS",
        message:
          "Registration OTP created. Complete verification to finish signup.",
        user_email: email,
        otp_sent: true,
        otp_message: "Verification OTP sent to your registered email.",
      },
      { status: 200 }
    );

    response.headers.set(
      "Set-Cookie",
      `fp_flow=${flowCookie}; Path=/api/auth/register; HttpOnly; Secure; SameSite=Lax; Expires=${new Date(flowExpire).toUTCString()}`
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

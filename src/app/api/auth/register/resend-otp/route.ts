/**
 * POST /api/auth/register/resend-otp
 *
 * Resend the registration OTP for the flow identified by client_token
 * (from the fp_flow cookie or body). Invalidates old OTP, generates new one,
 * sends email. Rate limit: 3 per hour per email.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { generateOtp, generateSalt, hashOtp, getOtpExpiry } from "@/lib/otp";
import crypto from "crypto";
import { otpSendRateLimit } from "@/lib/rate-limit";
import { sendOtpRegisterEmail } from "@/lib/auth/otp-email";
import { parseFlowCookie, signFlowCookie } from "@/lib/flow-cookie";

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
    const clientTokenInput = body.client_token as string | undefined;

    // Get client token from cookie or body
    // FU3 commit 5 (D8): the cookie is signature-verified; an unsigned or
    // tampered cookie yields no token and falls back to the body input (or
    // the 400 below).
    const flowCookie = req.cookies.get("fp_flow")?.value;
    const parsedFlow = flowCookie ? await parseFlowCookie(flowCookie) : null;
    const cookieToken = parsedFlow?.token;
    const clientToken = clientTokenInput || cookieToken;

    if (!clientToken) {
      return NextResponse.json(
        { status: "ERROR", message: "Missing flow cookie" },
        { status: 400 }
      );
    }

    // Look up the OTP record to get the email
    const rows = await pool`
      SELECT id, recipient, purpose
      FROM otp_verifications
      WHERE client_token = ${clientToken}
        AND purpose = 'register'
      ORDER BY created_at DESC
      LIMIT 1
    `;
    const typedRows = rows as unknown as Array<{
      id: number;
      recipient: string;
      purpose: string;
    }>;

    if (typedRows.length === 0) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "No pending registration found. Please register again.",
        },
        { status: 400 }
      );
    }

    const email = typedRows[0].recipient;

    // Rate limit
    const rateResult = await otpSendRateLimit(email.toLowerCase(), "register-resend");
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
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Too many OTP requests. Try again in 1 hour.",
        },
        { status: 429 }
      );
    }

    // Invalidate old OTP
    await pool`DELETE FROM otp_verifications WHERE id = ${typedRows[0].id}`;

    // Generate and store new OTP
    const otp = generateOtp();
    const salt = generateSalt();
    const otpHash = hashOtp(otp, salt);
    const expiresAt = getOtpExpiry();

    const newClientToken = crypto.randomUUID().slice(0, 48);
    const flowKey = "register";
    const fullKey = `${newClientToken}:${flowKey}`;

    await pool`
      INSERT INTO otp_verifications (client_token, flow_key, full_key, otp_hash, otp_salt, recipient, purpose, expires_at, attempts)
      VALUES (${newClientToken}, ${flowKey}, ${fullKey}, ${otpHash}, ${salt}, ${email.toLowerCase()}, 'register', ${expiresAt}, 0)
    `;

    // Update flow cookie with new token (FU3 commit 5, D8: signed)
    const flowExpire = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const newFlowCookie = await signFlowCookie(newClientToken, new Date(flowExpire));

    // Send new OTP email
    await sendOtpRegisterEmail(email.toLowerCase(), otp);

    const response = NextResponse.json(
      {
        status: "SUCCESS",
        message: "A new OTP has been sent to your email.",
      },
      { status: 200 }
    );

    response.headers.set(
      "Set-Cookie",
      // Path=/api/auth (not /api/auth/register): RFC 6265 path-match means
      // /api/auth/register would NOT match /api/auth/verify-otp, so the
      // browser would never return the cookie to the verify endpoint.
      `fp_flow=${newFlowCookie}; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Expires=${new Date(flowExpire).toUTCString()}`
    );

    return response;
  } catch (err) {
    console.error("Register resend-otp error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

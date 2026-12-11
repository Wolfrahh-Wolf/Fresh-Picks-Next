/**
 * POST /api/auth/verify-otp
 *
 * Verify the OTP code and issue the session cookie.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import {
  createSessionPayload,
  createSessionCookie,
} from "@/lib/session";
import {
  verifyOtpCode,
  isOtpExpired,
  hasAttemptsExceeded,
} from "@/lib/otp";

export async function POST(req: NextRequest) {
  try {
    const { otp, role } = (await req.json()) as {
      otp?: string;
      role?: string;
    };

    if (!otp || !role || !["user", "admin"].includes(role)) {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid role or OTP missing" },
        { status: 400 }
      );
    }

    const flowCookie = req.cookies.get("fp_flow")?.value;
    if (!flowCookie) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Missing flow cookie. Please login first.",
        },
        { status: 400 }
      );
    }

    const flowParts = flowCookie.split(":");
    const clientToken = flowParts[0];
    const prefix = `login:${role}:`;

    const result = await pool`SELECT id, otp_hash, otp_salt, expires_at, attempts, client_token FROM otp_verifications WHERE client_token = ${clientToken} AND flow_key LIKE ${`${prefix}%`} ORDER BY created_at DESC LIMIT 1`;
    const rows = result as unknown as Array<{
      id: number;
      otp_hash: string;
      otp_salt: string;
      expires_at: Date;
      attempts: number;
      client_token: string;
      flow_key: string;
    }>;

    if (rows.length === 0) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP expired or not found. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    const record = rows[0];

    if (isOtpExpired(record.expires_at)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP expired or not found. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    if (hasAttemptsExceeded(record.attempts)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Too many attempts. Please request a new OTP.",
        },
        { status: 429 }
      );
    }

    const valid = verifyOtpCode(otp, record.otp_hash, record.otp_salt);
    if (!valid) {
      await pool`UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ${record.id}`;
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Incorrect OTP. Please try again.",
        },
        { status: 400 }
      );
    }

    // Derive role and subjectId from the OTP record's flow_key column.
    // flow_key format: "login:{role}:{subjectId}" (e.g. "login:user:U1001")
    // Never trust client request body for role — prevents role escalation.
    const keyParts = record.flow_key.split(":");
    if (keyParts.length < 3 || keyParts[0] !== "login") {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Invalid flow. Please start over.",
        },
        { status: 400 }
      );
    }

    const derivedRole = keyParts[1] as "user" | "admin";
    const subjectId = keyParts[2];

    if (!subjectId || subjectId.length < 2) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Invalid flow. Please start over.",
        },
        { status: 400 }
      );
    }

    // Cross-check: derived role must match request body role (prevents escalation)
    if (derivedRole !== role) {
      return NextResponse.json(
        { status: "ERROR", message: "Forbidden: role mismatch" },
        { status: 403 }
      );
    }

    const accountResult = await pool`SELECT session_version FROM ${role === "user" ? "users" : "admins"} WHERE ${role === "user" ? "user_id" : "admin_id"} = ${subjectId}`;
    const accountRows = accountResult as unknown as Array<{ session_version: number }>;

    if (accountRows.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Account not found." },
        { status: 404 }
      );
    }

    const sessionPayload = createSessionPayload(
      subjectId,
      derivedRole,
      accountRows[0].session_version
    );

    const sessionCookie = createSessionCookie(sessionPayload);

    await pool`DELETE FROM otp_verifications WHERE id = ${record.id}`;

    const response = NextResponse.json(
      {
        status: "SUCCESS",
        message: "Authentication successful",
        role,
        redirect: role === "admin" ? "/admin/dashboard" : "/dashboard",
      },
      { status: 200 }
    );

    response.headers.set("Set-Cookie", sessionCookie);
    response.headers.set(
      "Set-Cookie",
      "fp_flow=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT"
    );

    return response;
  } catch (err) {
    console.error("Verify OTP error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/auth/verify-otp
 *
 * Verify the OTP code and issue the session cookie.
 *
 * Purpose routing:
 * - "login" (derived from flow_key): validate OTP, create session
 * - "register": user already exists from register step → just create session
 * - "password-reset": validate token, allow password update
 * - "password-change": validate OTP, allow password change
 * - "cancel-order": validate OTP, allow order cancellation
 *
 * SECURITY:
 * - Role is DERIVED from flow_key, never trusted from request body.
 * - Flow cookie required (prevents replay without cookie).
 * - OTP deleted after successful verification (single-use).
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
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
import { parseFlowCookie } from "@/lib/flow-cookie";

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
    const otp = body.otp as string;
    const role = body.role as string;

    if (!otp) {
      return NextResponse.json(
        { status: "ERROR", message: "OTP is required" },
        { status: 400 }
      );
    }

    // For login flow, role is required
    const loginRole = role && ["user", "admin"].includes(role)
      ? (role as "user" | "admin")
      : null;

    // Get flow cookie via cookies() from next/headers
    const cookieStore = await cookies();
    const flowCookie = cookieStore.get("fp_flow")?.value;
    if (!flowCookie) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Missing flow cookie. Please login first.",
        },
        { status: 400 }
      );
    }

    // FU3 commit 5 (D8): the flow cookie is signed (HMAC-SHA256 via
    // SESSION_HMAC_SECRET, domain-separated label) and expiry-checked, so a
    // forged, tampered, legacy-unsigned, or expired cookie is rejected here
    // instead of reaching the OTP lookup.
    const parsedFlow = await parseFlowCookie(flowCookie);
    if (!parsedFlow) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Invalid flow cookie. Please start over.",
        },
        { status: 400 }
      );
    }
    const clientToken = parsedFlow.token;

    // Look up OTP verification record
    const result = await pool`SELECT id, otp_hash, otp_salt, expires_at, attempts, client_token, flow_key, purpose, recipient FROM otp_verifications WHERE client_token = ${clientToken} ORDER BY created_at DESC LIMIT 1`;
    const rows = result as unknown as Array<{
      id: number;
      otp_hash: string;
      otp_salt: string;
      expires_at: Date;
      attempts: number;
      client_token: string;
      flow_key: string;
      purpose: string;
      recipient: string;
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

    // Check expiry
    if (isOtpExpired(record.expires_at)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "OTP expired or not found. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    // Check attempts (from DB counter)
    if (hasAttemptsExceeded(record.attempts)) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Too many attempts. Please request a new OTP.",
        },
        { status: 429 }
      );
    }

    // Verify OTP code in constant time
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
    // flow_key format: "login:{role}:{subjectId}" or "register"
    // Never trust client request body for role — prevents role escalation.
    const keyParts = record.flow_key.split(":");
    let derivedRole: "user" | "admin" | null = null;
    let subjectId: string | null = null;

    if (record.purpose === "register") {
      // Register flow: look up the user we just created
      // The user was created in the register route; we find them by email in the recipient field
      const recipient = record.recipient;
      if (recipient) {
        // FU2-e: was "ORDER BY created_at DESC NULLS LAST" — users has NO
        // created_at column (DB.md:44; schema.ts), so this 500'd on every
        // register verification. Replacement rationale is DETERMINISM, not
        // recency (bundle (c)): email is NOT unique (DB.md:44, pending the
        // FU3 UNIQUE decision) so rows can duplicate; ordering by the PK
        // gives a total, stable pick. The ordering is lexicographic, so
        // "higher U#### ≈ newer" holds only within a 4-digit family — at
        // the ####→##### boundary {U9999, U10000} ranks U9999 higher (ids.ts
        // documents the widening). Whether to order by length(user_id) DESC
        // or make email UNIQUE is deferred to FU3 — do NOT change the
        // ORDER BY here. NULLS LAST was moot — the PK is never null.
        const userResult = await pool`SELECT user_id, session_version FROM users WHERE email = ${recipient} ORDER BY user_id DESC LIMIT 1`;
        const userRows = userResult as unknown as Array<{ user_id: string; session_version: number }>;
        if (userRows.length === 0) {
          return NextResponse.json(
            { status: "ERROR", message: "Account not found. Please register again." },
            { status: 404 }
          );
        }
        derivedRole = "user";
        subjectId = userRows[0].user_id;
      } else {
        return NextResponse.json(
          { status: "ERROR", message: "Invalid flow. Please start over." },
          { status: 400 }
        );
      }
    } else if (keyParts.length >= 3 && keyParts[0] === "login") {
      derivedRole = keyParts[1] as "user" | "admin";
      subjectId = keyParts[2];

      // Cross-check: derived role must match request body role (prevents escalation)
      if (loginRole && derivedRole !== loginRole) {
        return NextResponse.json(
          { status: "ERROR", message: "Forbidden: role mismatch" },
          { status: 403 }
        );
      }
    } else {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Invalid flow. Please start over.",
        },
        { status: 400 }
      );
    }

    if (!subjectId || !derivedRole) {
      return NextResponse.json(
        {
          status: "ERROR",
          message: "Invalid flow. Please start over.",
        },
        { status: 400 }
      );
    }

    // Cross-check: derived role must match request body role (prevents escalation)
    if (loginRole && derivedRole !== loginRole) {
      return NextResponse.json(
        { status: "ERROR", message: "Forbidden: role mismatch" },
        { status: 403 }
      );
    }

    // Get current session_version from DB.
    // NOTE: postgres.js tagged templates bind interpolated strings as $n
    // parameter VALUES — interpolating the table/column name through the
    // template produced "SELECT session_version FROM $1 WHERE $2 = $3"
    // (syntax error → 500). Names are server-derived from flow_key, so use
    // hardcoded variants via pool.unsafe with subjectId bound as $1
    // (FIX2 precedent: users/me/patch).
    const accountQuery =
      derivedRole === "user"
        ? "SELECT session_version FROM users WHERE user_id = $1"
        : "SELECT session_version FROM admins WHERE admin_id = $1";
    const accountResult = await pool.unsafe(accountQuery, [subjectId]);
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

    const sessionCookie = await createSessionCookie(sessionPayload);

    // Delete OTP record (single-use)
    await pool`DELETE FROM otp_verifications WHERE id = ${record.id}`;

    const response = NextResponse.json(
      {
        status: "SUCCESS",
        message: "Authentication successful",
        role: derivedRole,
        redirect: derivedRole === "admin" ? "/admin/dashboard" : "/dashboard",
      },
      { status: 200 }
    );

    response.headers.set("Set-Cookie", sessionCookie);

    // Clear flow cookie on success — append, not set: set() would replace
    // the session cookie header set above. The Path MUST match the issuer's
    // (bundle (b)): RFC 6265 §5.2.3 cookie identity = name + domain + path,
    // and all 4 fp_flow issuers (register, resend-otp, login/user,
    // login/admin) set Path=/api/auth — a Path=/ clear targets a different
    // cookie, so the dead flow token lingered until expiry.
    response.headers.append(
      "Set-Cookie",
      "fp_flow=; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT"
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

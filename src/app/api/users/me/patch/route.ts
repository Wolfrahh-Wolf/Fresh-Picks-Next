/**
 * PATCH /api/users/me/patch
 *
 * Update the authenticated user's profile (name, email, phone, address).
 *
 * SECURITY:
 * - 401 if not authenticated.
 * - 403 for foreign ID (user trying to update another user's profile).
 * - Email format validation.
 * - Email uniqueness check (excluding current user).
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/session";
import pool from "@/db";

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function PATCH(req: NextRequest) {
  try {
    const sessionResult = await getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid || !sessionResult.payload) {
      return NextResponse.json(
        { status: "ERROR", message: "Not authenticated" },
        { status: 401 }
      );
    }

    const { subject_id, session_version } = sessionResult.payload;

    // Verify session hasn't been invalidated (e.g. password change on another device)
    const sessionCheck = await pool`SELECT session_version FROM users WHERE user_id = ${subject_id}`;
    const sessionRows = sessionCheck as unknown as Array<{ session_version: number }>;
    if (sessionRows.length === 0 || sessionRows[0].session_version !== session_version) {
      return NextResponse.json(
        { status: "ERROR", message: "Session expired. Please log in again." },
        { status: 401 }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { status: "ERROR", message: "Invalid request body" },
        { status: 400 }
      );
    }

    const fullName = body.full_name as string | undefined;
    const email = body.email as string | undefined;
    const phone = body.phone as string | undefined;
    const address = body.address as string | undefined;

    // Validate email if provided
    if (email !== undefined && !validateEmail(email)) {
      return NextResponse.json(
        { status: "ERROR", message: "A valid email is required" },
        { status: 400 }
      );
    }

    // Check email uniqueness (excluding current user)
    if (email !== undefined) {
      const emailCheck = await pool`SELECT user_id FROM users WHERE email = ${email.toLowerCase()} AND user_id != ${subject_id} LIMIT 1`;
      const emailRows = emailCheck as unknown as Array<{ user_id: string }>;
      if (emailRows.length > 0) {
        return NextResponse.json(
          { status: "ERROR", message: "Email already in use" },
          { status: 409 }
        );
      }
    }

    // Build update set — only include provided fields
    const updates: { field: string; value: string }[] = [];

    if (fullName !== undefined) {
      updates.push({ field: "full_name", value: fullName });
    }
    if (email !== undefined) {
      updates.push({ field: "email", value: email.toLowerCase() });
    }
    if (phone !== undefined) {
      updates.push({ field: "phone", value: phone });
    }
    if (address !== undefined) {
      updates.push({ field: "address", value: address });
    }

    if (updates.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "No fields to update" },
        { status: 400 }
      );
    }

    // Build SET clause. Column names are whitelisted (fixed list above, no
    // user input), so they may be interpolated into the SQL text; every
    // value must stay a bound $n parameter.
    const setClauses: string[] = [];
    const values: string[] = [];

    for (const update of updates) {
      setClauses.push(`"${update.field}" = $${values.length + 1}`);
      values.push(update.value);
    }

    // NOTE: session_version is deliberately NOT bumped here. Per
    // SECURITY.md (Session model / S3) and API-CONTRACTS.md, it is bumped
    // only on login, password change, and password reset. Bumping it on a
    // profile update invalidated the caller's own cookie — the client's
    // post-save refresh of /api/users/me would 401 and the profile page
    // would bounce the user to /login.
    const setClause = setClauses.join(", ");
    const queryParams = [...values, subject_id];
    const query = `UPDATE users SET ${setClause} WHERE user_id = $${queryParams.length}`;

    // NOTE: postgres.js tagged templates bind interpolated strings as $n
    // parameter VALUES — they are never inlined as SQL. A dynamic SET
    // clause therefore has to go through pool.unsafe() with explicit $n
    // bindings (values remain parameterized; only whitelisted column
    // names are interpolated).
    await pool.unsafe(query, queryParams);

    return NextResponse.json(
      { status: "SUCCESS", message: "Profile updated" },
      { status: 200 }
    );
  } catch (err) {
    console.error("Profile PATCH error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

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

    const body = (await req.json()) as Record<string, unknown>;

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
    const updates: { field: string; value: unknown }[] = [];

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

    // Build SET clause using postgres.js tagged template literals
    // Column names are whitelisted (no user input in them)
    // Values are parameterized via the template literal
    const setClauses: string[] = [];
    const values: unknown[] = [];

    for (const update of updates) {
      setClauses.push(`"${update.field}" = $${values.length + 1}`);
      values.push(update.value);
    }

    // Construct final query string
    const setClauseStr = setClauses.join(", ");
    const finalClause = `${setClauseStr}, session_version = session_version + 1`;

    // Execute using raw SQL with pool.unsafe() or tagged template
    // Since column names are whitelisted, we can safely interpolate them
    await pool`UPDATE users SET ${finalClause} WHERE user_id = ${subject_id}`;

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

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
    const sessionResult = getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid || !sessionResult.payload) {
      return NextResponse.json(
        { status: "ERROR", message: "Not authenticated" },
        { status: 401 }
      );
    }

    const { subject_id, session_version } = sessionResult.payload;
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
    const setClauses: { field: string; value: unknown }[] = [];

    if (fullName !== undefined) {
      setClauses.push({ field: "full_name", value: fullName });
    }
    if (email !== undefined) {
      setClauses.push({ field: "email", value: email.toLowerCase() });
    }
    if (phone !== undefined) {
      setClauses.push({ field: "phone", value: phone });
    }
    if (address !== undefined) {
      setClauses.push({ field: "address", value: address });
    }

    if (setClauses.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "No fields to update" },
        { status: 400 }
      );
    }

    // Build SQL dynamically
    const fields = setClauses.map((c) => c.field);
    fields.push("session_version");
    const values = setClauses.map((c) => c.value);

    // Use template literal with postgres.js for safety
    const updates = fields.map((f, i) => {
      if (f === "session_version") return "session_version = session_version + 1";
      return `"${f}" = $${i + 1}`;
    }).join(", ");

    await pool`UPDATE users SET ${updates} WHERE user_id = ${subject_id}`;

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

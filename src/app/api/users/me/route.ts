/**
 * GET /api/users/me
 *
 * Return the authenticated user's profile data (excluding password).
 * 401 if not authenticated.
 * 403 for admin sessions (API-CONTRACTS.md: "Admins must use
 * /api/admin/me"; legacy performed no role check — the new app rejects
 * admin sessions explicitly instead of falling through to 404).
 * 404 if user not found.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/session";
import pool from "@/db";

export async function GET(req: NextRequest) {
  try {
    const sessionResult = await getSessionFromRequest(req);
    if (!sessionResult || !sessionResult.valid || !sessionResult.payload) {
      return NextResponse.json(
        { status: "ERROR", message: "Not authenticated" },
        { status: 401 }
      );
    }

    const { subject_id, session_version, role } = sessionResult.payload;

    // Admin sessions are rejected explicitly (API-CONTRACTS.md GET
    // /api/users/me): legacy hit the users table with admin_id and got
    // "User not found"; the contract requires a 403 pointing to the admin
    // endpoint instead.
    if (role === "admin") {
      return NextResponse.json(
        { status: "ERROR", message: "Admins must use /api/admin/me" },
        { status: 403 }
      );
    }

    // Fetch user profile (exclude password)
    const rows = await pool`SELECT user_id, username, full_name, email, phone, address, session_version FROM users WHERE user_id = ${subject_id}`;
    const typedRows = rows as unknown as Array<{
      user_id: string;
      username: string;
      full_name: string;
      email: string;
      phone: string;
      address: string;
      session_version: number;
    }>;

    if (typedRows.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "User not found" },
        { status: 404 }
      );
    }

    // Check session_version matches
    if (typedRows[0].session_version !== session_version) {
      return NextResponse.json(
        { status: "ERROR", message: "Session expired. Please log in again." },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { status: "SUCCESS", data: typedRows[0] },
      { status: 200 }
    );
  } catch (err) {
    console.error("Profile GET error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

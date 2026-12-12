/**
 * GET /api/products
 *
 * Return all products for the shop page.
 *
 * Per API-CONTRACTS.md:
 * - Public product list for the shop page (60 s cache)
 * - Returns { status: "SUCCESS", products: Product[] }
 *
 * Auth boundary: session required (middleware gate + re-check here).
 * Returns 401 without a valid session.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { getSessionFromRequest } from "@/lib/session";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  // ── Session check (outside try/catch — clean 401 on failure) ───────────
  const sessionResult = getSessionFromRequest(req);
  if (!sessionResult || !sessionResult.valid) {
    return NextResponse.json(
      { status: "ERROR", message: "Not logged in" },
      { status: 401 }
    );
  }

  try {
    // Fetch all products (schema has no "valid" column — return everything)
    const rows = await pool`
      SELECT
        veg_id,
        category,
        name,
        stock_g,
        price_per_1000g,
        tag,
        validity_days
      FROM products
      ORDER BY name
    `;

    // Transform: ensure price is a number, tag is string or null
    const products = rows.map((row: Record<string, unknown>) => ({
      veg_id: String(row.veg_id),
      category: String(row.category),
      name: String(row.name),
      stock_g: Number(row.stock_g),
      price_per_1000g: Number(row.price_per_1000g),
      tag: row.tag != null ? String(row.tag) : null,
      validity_days: Number(row.validity_days),
    }));

    const response = NextResponse.json({
      status: "SUCCESS",
      products,
    });

    // 60 s cache per API-CONTRACTS.md (catalog caching N22)
    response.headers.set("Cache-Control", "public, max-age=60");

    return response;
  } catch (err) {
    console.error("GET /api/products error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

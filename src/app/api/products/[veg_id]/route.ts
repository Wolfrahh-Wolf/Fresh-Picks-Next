/**
 * PATCH /api/products/[veg_id]
 *
 * Admin-only route to update stock, price, or validity of a single product.
 *
 * Auth: session required (401) + admin role (403)
 *
 * Per API-CONTRACTS.md validation (line 219):
 * - stock_g >= 0  → 400 "Stock cannot be negative"
 * - price_per_1000g > 0  → 400 "Price must be greater than zero"
 * - validity_days >= 1  → 400 "Validity must be at least 1 day"
 *
 * DB schema (actual):
 *   veg_id (PK), category, name, stock_g, price_per_1000g, tag, validity_days
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { getSessionFromRequest } from "@/lib/session";
import { cache } from "@/lib/cache";

export const runtime = "nodejs";

// ── Handler ──────────────────────────────────────────────────

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ veg_id: string }> },
) {
  // ── Auth check ────────────────────────────────────────────

  const sessionResult = getSessionFromRequest(req);
  if (!sessionResult || !sessionResult.valid) {
    return NextResponse.json(
      { status: "ERROR", message: "Not authenticated" },
      { status: 401 },
    );
  }

  if (sessionResult.payload?.role !== "admin") {
    return NextResponse.json(
      { status: "ERROR", message: "Admin only" },
      { status: 403 },
    );
  }

  // ── Parse + validate body ─────────────────────────────────

  const body = await req.json();
  const updates: Record<string, number> = {};
  const allowedKeys = new Set(["stock_g", "price_per_1000g", "validity_days"]);

  for (const key of Object.keys(body)) {
    if (!allowedKeys.has(key)) continue;
    const value = Number(body[key]);
    if (Number.isNaN(value)) {
      return NextResponse.json(
        { status: "ERROR", message: `Invalid value for ${key}` },
        { status: 400 },
      );
    }
    updates[key] = value;
  }

  // If no valid fields, return 400
  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { status: "ERROR", message: "No valid fields to update" },
      { status: 400 },
    );
  }

  // ── Validation rules ──────────────────────────────────────

  if ("stock_g" in updates && updates.stock_g < 0) {
    return NextResponse.json(
      { status: "ERROR", message: "Stock cannot be negative" },
      { status: 400 },
    );
  }
  if ("price_per_1000g" in updates && updates.price_per_1000g <= 0) {
    return NextResponse.json(
      { status: "ERROR", message: "Price must be greater than zero" },
      { status: 400 },
    );
  }
  if ("validity_days" in updates && updates.validity_days < 1) {
    return NextResponse.json(
      { status: "ERROR", message: "Validity must be at least 1 day" },
      { status: 400 },
    );
  }

  // ── Get the veg_id param ──────────────────────────────────

  const { veg_id } = await params;

  // ── Build dynamic UPDATE ──────────────────────────────────

  const columns = Object.keys(updates);
  const values = Object.values(updates);
  const setClauses = columns.map(
    (col, i) => `"${col}" = $${i + 1}`,
  );
  const setSql = setClauses.join(", ");

  try {
    const result = await pool`
      UPDATE products
      SET ${setSql}
      WHERE veg_id = ${veg_id}
      RETURNING veg_id, category, name, stock_g, price_per_1000g, tag, validity_days
    `;

    if (!result || result.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Product not found" },
        { status: 404 },
      );
    }

    const row = result[0];

    // ── Invalidate products cache ───────────────────────────

    cache.invalidate("cat:products:*").catch((err) => {
      console.error("CacheService INVALIDATE products:", err instanceof Error ? err.message : String(err));
    });

    return NextResponse.json({
      status: "SUCCESS",
      product: {
        veg_id: String(row.veg_id),
        category: String(row.category),
        name: String(row.name),
        stock_g: Number(row.stock_g),
        price_per_1000g: Number(row.price_per_1000g),
        tag: row.tag != null ? String(row.tag) : null,
        validity_days: Number(row.validity_days),
      },
    });
  } catch (err) {
    console.error(
      "PATCH /api/products/[id] error:",
      err instanceof Error ? err.message : String(err),
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 },
    );
  }
}

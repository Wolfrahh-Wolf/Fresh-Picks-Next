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
import { isSessionPayloadCurrent } from "@/lib/session-version";
import { cache } from "@/lib/cache";

export const runtime = "nodejs";

// ── Handler ──────────────────────────────────────────────────

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ veg_id: string }> },
) {
  // ── Auth check ────────────────────────────────────────────

  const sessionResult = await getSessionFromRequest(req);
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

  // FU3 commit 2b: per-request session_version check (ADR-0004) — runs
  // AFTER the role gate, so only the admins table is consulted here.
  const adminPayload = sessionResult.payload;
  if (!adminPayload || !(await isSessionPayloadCurrent(adminPayload))) {
    return NextResponse.json(
      { status: "ERROR", message: "Session expired. Please log in again." },
      { status: 401 },
    );
  }

  // ── Parse + validate body ─────────────────────────────────

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { status: "ERROR", message: "Invalid request body" },
      { status: 400 },
    );
  }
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

  // Column names are whitelisted above (allowedKeys — fixed list, no user
  // input), so they may be interpolated into the SQL text; every value
  // must stay a bound $n parameter.
  const columns = Object.keys(updates);
  const setClauses: string[] = [];
  const values: number[] = [];

  for (const col of columns) {
    setClauses.push(`"${col}" = $${values.length + 1}`);
    values.push(updates[col]);
  }

  const queryParams = [...values, veg_id];
  const query = `UPDATE products SET ${setClauses.join(", ")} WHERE veg_id = $${queryParams.length} RETURNING veg_id, category, name, stock_g, price_per_1000g, tag, validity_days`;

  try {
    // NOTE: postgres.js tagged templates bind interpolated strings as $n
    // parameter VALUES — a dynamic SET clause passed through the template
    // produced "UPDATE products SET $1 WHERE veg_id = $2" (syntax error →
    // 500 for every valid body). It must go through pool.unsafe() with
    // explicit $n bindings (FIX2 precedent: users/me/patch).
    const result = await pool.unsafe(query, queryParams);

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

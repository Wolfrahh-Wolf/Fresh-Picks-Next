/**
 * PATCH /api/promo-items/[vf_id]
 *
 * Admin-only route to update stock of a free (promo) item.
 *
 * Auth: session required (401) + admin role (403)
 *
 * Per API-CONTRACTS.md validation:
 * - stock_g >= 0  → 400 "Promo stock cannot be negative"
 *
 * DB schema (actual):
 *   vf_id (PK), name, stock_g, free_qty_g
 *
 * Note: The task spec mentions `valid` and `img` columns on free_items —
 * these do not exist in the Drizzle schema or seed data. This route
 * returns only the columns that exist in the actual schema.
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
  { params }: { params: Promise<{ vf_id: string }> },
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

  // ── Parse body ────────────────────────────────────────────

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { status: "ERROR", message: "Invalid JSON body" },
      { status: 400 },
    );
  }

  const stockG = body.stock_g !== undefined ? Number(body.stock_g) : undefined;

  if (body.stock_g !== undefined && (stockG === undefined || Number.isNaN(stockG))) {
    return NextResponse.json(
      { status: "ERROR", message: "Invalid value for stock_g" },
      { status: 400 },
    );
  }

  if (stockG === undefined) {
    return NextResponse.json(
      { status: "ERROR", message: "No valid fields to update" },
      { status: 400 },
    );
  }

  // ── Validation ────────────────────────────────────────────

  if (stockG < 0) {
    return NextResponse.json(
      { status: "ERROR", message: "Promo stock cannot be negative" },
      { status: 400 },
    );
  }

  // ── Get the vf_id param ───────────────────────────────────

  const { vf_id } = await params;

  // ── Update ────────────────────────────────────────────────

  try {
    const result = await pool`
      UPDATE free_items
      SET stock_g = ${stockG}
      WHERE vf_id = ${vf_id}
      RETURNING vf_id, name, stock_g, free_qty_g
    `;

    if (!result || result.length === 0) {
      return NextResponse.json(
        { status: "ERROR", message: "Promo item not found" },
        { status: 404 },
      );
    }

    const row = result[0];

    // ── Invalidate inventory + promo cache ──────────────────

    cache.invalidate("cat:inventory:*").catch((err) => {
      console.error("CacheService INVALIDATE inventory:", err instanceof Error ? err.message : String(err));
    });

    cache.invalidate("cat:promo_items:*").catch((err) => {
      console.error("CacheService INVALIDATE promo_items:", err instanceof Error ? err.message : String(err));
    });

    return NextResponse.json({
      status: "SUCCESS",
      promo_item: {
        vf_id: String(row.vf_id),
        name: String(row.name),
        stock_g: Number(row.stock_g),
        free_qty_g: Number(row.free_qty_g),
      },
    });
  } catch (err) {
    console.error(
      "PATCH /api/promo-items/[id] error:",
      err instanceof Error ? err.message : String(err),
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 },
    );
  }
}

/**
 * GET /api/admin/inventory
 *
 * Admin-only endpoint returning products + free_items for the admin
 * inventory page.
 *
 * Auth: session required (401) + admin role (403)
 * Cache: 60 s (catalog caching N22)
 *
 * DB schema (actual):
 *   products:   veg_id, category, name, stock_g, price_per_1000g,
 *                tag, validity_days
 *   free_items: vf_id, name, stock_g, free_qty_g
 *
 * Note: The task spec mentions `valid`, `created_at`, `updated_at` on
 * products and `img`, `required_amount` on free_items — these columns
 * do not exist in the DB schema or Drizzle definition. The route
 * returns only the columns that exist in the actual schema.
 */

import { NextRequest, NextResponse } from "next/server";
import pool from "@/db";
import { getSessionFromRequest } from "@/lib/session";
import { isSessionPayloadCurrent } from "@/lib/session-version";
import { cache, CACHE_TTL } from "@/lib/cache";

export const runtime = "nodejs";

const CACHE_KEY_INVENTORY = "cat:inventory:admin";

// ── Types ────────────────────────────────────────────────────

interface ProductRow {
  veg_id: string;
  category: string;
  name: string;
  stock_g: number;
  price_per_1000g: number;
  tag: string | null;
  validity_days: number;
}

interface FreeItemRow {
  vf_id: string;
  name: string;
  stock_g: number;
  free_qty_g: number;
}

// ── Handler ──────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  // ── Session check ─────────────────────────────────────────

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

  // ── Fetch data ────────────────────────────────────────────

  try {
    // ── Try cache first ─────────────────────────────────────

    const cached = await cache.get<{
      products: ProductRow[];
      free_items: FreeItemRow[];
    }>(CACHE_KEY_INVENTORY);
    if (cached) {
      const response = NextResponse.json({
        status: "SUCCESS",
        products: cached.products,
        free_items: cached.free_items,
      });
      response.headers.set("Cache-Control", "public, max-age=60");
      response.headers.set("X-Cache", "HIT");
      return response;
    }

    // ── Cache miss — fetch from DB ──────────────────────────

    const [productsRows, freeItemsRows] = await Promise.all([
      pool`
        SELECT veg_id, category, name, stock_g, price_per_1000g, tag, validity_days
        FROM products
        ORDER BY category, name
      `,
      pool`
        SELECT vf_id, name, stock_g, free_qty_g
        FROM free_items
        ORDER BY name
      `,
    ]);

    const products = (productsRows as unknown as ProductRow[]).map((r) => ({
      veg_id: String(r.veg_id),
      category: String(r.category),
      name: String(r.name),
      stock_g: Number(r.stock_g),
      price_per_1000g: Number(r.price_per_1000g),
      tag: r.tag != null ? String(r.tag) : null,
      validity_days: Number(r.validity_days),
    }));

    const free_items = (freeItemsRows as unknown as FreeItemRow[]).map((r) => ({
      vf_id: String(r.vf_id),
      name: String(r.name),
      stock_g: Number(r.stock_g),
      free_qty_g: Number(r.free_qty_g),
    }));

    // ── Write to cache (fire-and-forget) ───────────────────

    cache.set(CACHE_KEY_INVENTORY, { products, free_items }, CACHE_TTL.inventory).catch((err) => {
      console.error("CacheService SET inventory:", err instanceof Error ? err.message : String(err));
    });

    const response = NextResponse.json({
      status: "SUCCESS",
      products,
      free_items,
    });

    response.headers.set("Cache-Control", "public, max-age=60");
    response.headers.set("X-Cache", "MISS");

    return response;
  } catch (err) {
    console.error(
      "GET /api/admin/inventory error:",
      err instanceof Error ? err.message : String(err),
    );
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 },
    );
  }
}

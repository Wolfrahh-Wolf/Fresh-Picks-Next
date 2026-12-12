/**
 * GET /api/products
 *
 * Return all products for the shop page.
 *
 * Per API-CONTRACTS.md:
 * - Public product list for the shop page (60 s cache)
 * - Auth and permissions: none (public; anonymous or any role)
 * - Returns { status: "SUCCESS", products: Product[] }
 */

import { NextResponse } from "next/server";
import pool from "@/db";
import { cache, CACHE_TTL } from "@/lib/cache";

export const runtime = "nodejs";

const CACHE_KEY_PRODUCTS = "cat:products:public";

export async function GET() {
  try {
    // ── Try cache first ─────────────────────────────────────

    const cached = await cache.get<{ products: unknown[] }>(CACHE_KEY_PRODUCTS);
    if (cached) {
      const response = NextResponse.json({
        status: "SUCCESS",
        products: cached.products,
      });
      response.headers.set("Cache-Control", "public, max-age=60");
      response.headers.set("X-Cache", "HIT");
      return response;
    }

    // ── Cache miss — fetch from DB ──────────────────────────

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

    // ── Write to cache (fire-and-forget) ───────────────────

    cache.set(CACHE_KEY_PRODUCTS, { products }, CACHE_TTL.products).catch((err) => {
      console.error("CacheService SET products:", err instanceof Error ? err.message : String(err));
    });

    const response = NextResponse.json({
      status: "SUCCESS",
      products,
    });

    // 60 s cache per API-CONTRACTS.md (catalog caching N22)
    response.headers.set("Cache-Control", "public, max-age=60");
    response.headers.set("X-Cache", "MISS");

    return response;
  } catch (err) {
    console.error("GET /api/products error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { status: "ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}

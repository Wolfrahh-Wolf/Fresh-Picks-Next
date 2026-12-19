/**
 * Admin inventory page — server component (App Router).
 *
 * Fetches products + free_items from GET /api/admin/inventory and
 * renders the interactive AdminInventoryClient.
 *
 * Per S13 / API-CONTRACTS:
 * - 401 → /login/admin (handled by middleware; server handles gracefully)
 * - 403 → /dashboard (handled by middleware)
 * - 500 → toast error message
 * - Cache: 60 s on API endpoint
 *
 * DB schema (actual):
 *   products: veg_id, category, name, stock_g, price_per_1000g, tag, validity_days
 *   free_items: vf_id, name, stock_g, free_qty_g
 */

import { redirect } from "next/navigation";
import AdminInventoryClient from "@/components/AdminInventoryClient";
import type { Product, FreeItem } from "@/components/AdminInventoryClient";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "";

export default async function AdminInventoryPage() {
  let products: Product[] = [];
  let freeItems: FreeItem[] = [];
  let fetchError: string | null = null;

  // ── Fetch inventory data ────────────────────────────────────
  try {
    const resp = await fetch(`${API_BASE}/api/admin/inventory`, {
      next: { revalidate: 60 },
    });

    if (!resp.ok) {
      if (resp.status === 401) {
        redirect("/login/admin");
      }
      fetchError = `HTTP ${resp.status}: ${resp.statusText}`;
    } else {
      const data = await resp.json();
      if (data.status === "SUCCESS") {
        products = Array.isArray(data.products)
          ? data.products.map((p: Record<string, unknown>) => ({
              veg_id: String(p.veg_id),
              category: String(p.category),
              name: String(p.name),
              stock_g: Number(p.stock_g),
              price_per_1000g: Number(p.price_per_1000g),
              tag: p.tag != null ? String(p.tag) : null,
              validity_days: Number(p.validity_days),
            }))
          : [];
        freeItems = Array.isArray(data.free_items)
          ? data.free_items.map((f: Record<string, unknown>) => ({
              vf_id: String(f.vf_id),
              name: String(f.name),
              stock_g: Number(f.stock_g),
              free_qty_g: Number(f.free_qty_g),
            }))
          : [];
      } else {
        fetchError = data.message || "Failed to load inventory data";
      }
    }
  } catch {
    fetchError = "Network error — could not connect to the API";
  }

  return (
    <AdminInventoryClient
      initialProducts={products}
      initialFreeItems={freeItems}
      initialError={fetchError}
    />
  );
}

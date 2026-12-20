/**
 * Shop page — server component (App Router).
 *
 * Fetches products from GET /api/products and cart state from GET /api/cart,
 * then renders the interactive ShopPageClient.
 *
 * Per DESIGN S9:
 * - 401 → redirect /login/user
 * - 403 → not used on /shop (user page; admin redirect handled by middleware)
 * - 500 → error state (rendered by client)
 * - Cache-Control: public, max-age=60 (per API-CONTRACTS)
 */

import { redirect } from "next/navigation";
import ShopPageClient from "@/components/ShopPageClient";
import type { Product } from "@/components/ShopPageClient";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || process.env.APP_URL || "";

export default async function ShopPage() {
  // ── Fetch products ──────────────────────────────────────────
  let products: Product[] = [];
  let cartTotal = 0;

  try {
    const productsResp = await fetch(`${API_BASE}/api/products`, {
      // Client-side cache: trust the API's Cache-Control header (60 s)
      next: { revalidate: 60 },
    });

    if (!productsResp.ok) {
      if (productsResp.status === 401) {
        redirect("/login/user");
      }
      // For non-401 errors, render with empty products
      // (client component shows error state)
    } else {
      const productsData = await productsResp.json();
      if (productsData.status === "SUCCESS" && Array.isArray(productsData.products)) {
        products = productsData.products;
      }
    }
  } catch (err) {
    // Network error — render empty grid, client handles it
    console.error("[Shop] Failed to fetch products:", err);
  }

  // ── Fetch cart state (for progress bar initial value) ───────
  try {
    const cartResp = await fetch(`${API_BASE}/api/cart`, {
      next: { revalidate: 0 }, // cart is always user-specific, never cached
    });

    if (cartResp.ok) {
      const cartData = await cartResp.json();
      if (cartData.status === "SUCCESS") {
        cartTotal = parseFloat(cartData.total) || 0;
      }
    }
  } catch {
    // Silent fail — cart total stays at 0
  }

  return <ShopPageClient initialProducts={products} initialCartTotal={cartTotal} />;
}

/**
 * GET /cart — Cart page.
 *
 * Server component that validates session, fetches cart data from API,
 * and renders the client-side cart with checkout flow.
 */

import Link from "next/link";
import { cookies } from "next/headers";
import CartEmptyState from "./components/CartEmptyState";
import CartPageClient from "./CartPageClient";
import { Suspense } from "react";

interface CartApiResponse {
  status: "SUCCESS" | "ERROR";
  total?: number;
  items?: Array<{
    item_id: string;
    name: string;
    qty_g: number;
    price_per_1000g: number;
    is_free: boolean;
    item_total: number;
  }>;
  freebie?: {
    applicable: boolean;
    trigger_amount: number;
    paid_total: number;
  };
  message?: string;
}

export const metadata = {
  title: "Your Cart — FreshPicks",
  description: "View and manage your shopping cart.",
};

export default async function CartPage() {
  // ── Session validation ──────────────────────────────────────────

  const cookieStore = await cookies();
  const sessionToken = cookieStore.get("fp_session")?.value;

  if (!sessionToken) {
    return (
      <div
        className="min-vh-100 d-flex align-items-center justify-content-center"
        style={{ backgroundColor: "var(--bg-primary)" }}
      >
        <div className="text-center" style={{ color: "var(--text-primary)" }}>
          <h4>Please log in to view your cart.</h4>
          <Link href="/login/user" className="mt-3 d-inline-block" style={{ color: "var(--accent-light)" }}>
            Go to login
          </Link>
        </div>
      </div>
    );
  }

  // ── Fetch cart data ─────────────────────────────────────────────

  let cartData: CartApiResponse | null = null;

  try {
    const res = await fetch(`${process.env.APP_URL || "http://localhost:3000"}/api/cart`, {
      headers: { cookie: `fp_session=${sessionToken}` },
      cache: "no-store",
    });
    const json = (await res.json()) as CartApiResponse;
    if (json.status === "SUCCESS") {
      cartData = json;
    }
  } catch {
    // Fall through to error state
  }

  // ── Render states ───────────────────────────────────────────────

  if (!cartData || !cartData.items || !cartData.freebie || cartData.items.length === 0) {
    return <CartEmptyState message="Your cart is empty. Start shopping!" />;
  }

  // ── Success state — pass data to client component ────────────────

  return (
    <Suspense fallback={
      <div className="min-vh-100 d-flex align-items-center justify-content-center" style={{ backgroundColor: "var(--bg-primary)" }}>
        <p style={{ color: "var(--text-muted)" }}>Loading cart...</p>
      </div>
    }>
      <CartPageClient initialCartData={cartData} />
    </Suspense>
  );
}

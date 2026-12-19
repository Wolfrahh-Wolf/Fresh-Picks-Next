/**
 * GET /cart — Cart page.
 *
 * Server component that validates session, fetches cart data from API,
 * and renders empty/loading/success states.
 */

import { Link } from "next/link";
import { cookies } from "next/headers";
import CartEmptyState from "./components/CartEmptyState";
import CartProgress from "./components/CartProgress";
import CartItemRow from "./components/CartItemRow";
import CartSummary from "./components/CartSummary";
import CartFreebieBanner from "./components/CartFreebieBanner";
import type { CartItem } from "@/lib/cart";

interface FreebieStatus {
  applicable: boolean;
  trigger_amount: number;
  paid_total: number;
}

interface CartApiResponse {
  status: "SUCCESS" | "ERROR";
  total?: number;
  items?: CartItem[];
  freebie?: FreebieStatus;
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
  let cartError: string | null = null;

  try {
    const res = await fetch(`${process.env.APP_URL || "http://localhost:3000"}/api/cart`, {
      headers: { cookie: `fp_session=${sessionToken}` },
      cache: "no-store",
    });
    const json = (await res.json()) as CartApiResponse;
    if (json.status === "SUCCESS") {
      cartData = json;
    } else {
      cartError = (json as { message: string }).message ?? "Failed to load cart";
    }
  } catch (err) {
    cartError = err instanceof Error ? err.message : "Failed to load cart";
  }

  // ── Render states ───────────────────────────────────────────────

  if (cartError || !cartData || !cartData.items || !cartData.freebie) {
    return <CartEmptyState message={cartError ?? "Failed to load cart. Please try again."} />;
  }

  if (cartData.items.length === 0) {
    return <CartEmptyState message="Your cart is empty. Start shopping!" />;
  }

  // ── Success state ───────────────────────────────────────────────

  const freebie = cartData.freebie;
  const progressPercent = Math.min((freebie.paid_total / freebie.trigger_amount) * 100, 100);

  return (
    <div className="container py-4" style={{ maxWidth: "960px" }}>
      <h2 className="mb-4" style={{ color: "var(--text-primary)" }}>
        Your Cart
      </h2>

      {/* Freebie progress */}
      <CartProgress progressPercent={progressPercent} triggerAmount={freebie.trigger_amount} />

      {/* Freebie banner */}
      <CartFreebieBanner
        paidTotal={freebie.paid_total}
        triggerAmount={freebie.trigger_amount}
        applicable={freebie.applicable}
      />

      {/* Cart items */}
      <div className="mt-4">
        {cartData.items.map((item: CartItem) => (
          <CartItemRow key={item.item_id} item={item} />
        ))}
      </div>

      {/* Cart summary */}
      <CartSummary
        total={cartData.total ?? 0}
        paidTotal={freebie.paid_total}
        freebieApplicable={freebie.applicable}
      />
    </div>
  );
}

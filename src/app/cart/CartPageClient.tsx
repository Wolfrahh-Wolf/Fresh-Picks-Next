/**
 * Client-side cart with checkout flow state.
 *
 * Receives initial cart data from the server component and handles
 * the checkout flow UI.
 */

"use client";

import { useState } from "react";
import CartEmptyState from "./components/CartEmptyState";
import CartProgress from "./components/CartProgress";
import CartItemRow from "./components/CartItemRow";
import CartSummary from "./components/CartSummary";
import CartFreebieBanner from "./components/CartFreebieBanner";
import CheckoutFlow from "./components/CheckoutFlow";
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

interface CartPageClientProps {
  initialCartData: CartApiResponse;
}

export default function CartPageClient({ initialCartData }: CartPageClientProps) {
  const [checkoutStep, setCheckoutStep] = useState<
    "hidden" | "slot" | "review" | "payment" | "verifying" | "confirmed"
  >("hidden");
  const [cartError, setCartError] = useState<string | null>(null);

  const cartData = initialCartData;

  const handleCheckout = () => {
    setCheckoutStep("slot");
  };

  const handleOrderConfirm = (_orderId: string) => {
    void _orderId;
    setCheckoutStep("confirmed");
  };

  const handleError = (message: string) => {
    setCartError(message);
    setCheckoutStep("hidden");
  };

  if (cartError || !cartData || !cartData.items || !cartData.freebie) {
    return <CartEmptyState message={cartError ?? "Failed to load cart. Please try again."} />;
  }

  if (cartData.items.length === 0) {
    return <CartEmptyState message="Your cart is empty. Start shopping!" />;
  }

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
        onCheckout={handleCheckout}
      />

      {/* Checkout flow — rendered inline */}
      {checkoutStep !== "hidden" && (
        <CheckoutFlow
          total={cartData.total ?? 0}
          paidTotal={freebie.paid_total}
          items={cartData.items}
          onConfirm={handleOrderConfirm}
          onError={handleError}
        />
      )}
    </div>
  );
}

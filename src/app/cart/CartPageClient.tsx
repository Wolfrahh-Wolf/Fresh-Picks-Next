/**
 * Client-side cart with checkout flow state.
 *
 * Receives initial cart data from the server component and handles
 * the checkout flow UI. B6: page chrome (header, step indicator bar, toast
 * container), items card + summary grid and freebie banner restored 1:1 from
 * legacy-fresh-picks/templates/cart.html (:472-609); see cart.module.css
 * header comment for the full port map and recorded divergences.
 */

"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import CartEmptyState from "./components/CartEmptyState";
import CartProgress from "./components/CartProgress";
import CartItemRow from "./components/CartItemRow";
import CartSummary from "./components/CartSummary";
import CartFreebieBanner from "./components/CartFreebieBanner";
import CheckoutFlow from "./components/CheckoutFlow";
import type { CartItem } from "@/lib/cart";
import styles from "./cart.module.css";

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

type CheckoutStep = "hidden" | "slot" | "review" | "payment" | "verifying" | "confirmed";

/* Legacy step bar (cart.html:495-503 + updateStepIndicator :1097-1111):
   pills [1 · Cart, 2 · Delivery, 3 · Review, 4 · Receipt] with ids
   step-1/2/3/5; line-1/2/3 get .done when their position idx < currentIdx.
   The Next checkoutStep maps: confirmed → 5, hidden → 1, slot → 2,
   review/payment/verifying → 3 (DP-6 — payment runs while the STATE 3
   review screen is up; legacy parity). "review" IS set by the flow now:
   CheckoutFlow mirrors every wizard transition through the onStepChange
   prop (cart-review-step-revival DP-1). */
const STEP_ORDER: number[] = [1, 2, 3, 5];
const STEP_LABELS: Record<number, string> = {
  1: "1 · Cart",
  2: "2 · Delivery",
  3: "3 · Review",
  5: "4 · Receipt",
};

function checkoutStepToState(step: CheckoutStep): number {
  if (step === "confirmed") return 5;
  if (step === "hidden") return 1;
  if (step === "review" || step === "payment" || step === "verifying") return 3;
  return 2;
}

export default function CartPageClient({ initialCartData }: CartPageClientProps) {
  const [checkoutStep, setCheckoutStep] = useState<CheckoutStep>("hidden");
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

  // Early returns stay wrapped in the page root so the module-scoped
  // .cart-root .cart-empty-state rules apply (B6).
  if (cartError || !cartData || !cartData.items || !cartData.freebie) {
    return (
      <div className={`container py-4 fade-in ${styles["cart-root"]}`}>
        <CartEmptyState message={cartError ?? "Failed to load cart. Please try again."} />
      </div>
    );
  }

  if (cartData.items.length === 0) {
    return (
      <div className={`container py-4 fade-in ${styles["cart-root"]}`}>
        <CartEmptyState message="Add some fresh vegetables to get started!" />
      </div>
    );
  }

  const freebie = cartData.freebie;
  // Const local so the narrowed CartItem[] survives inside the map callback
  // (property narrowing does not persist in closures).
  const items = cartData.items;
  const progressPercent = Math.min((freebie.paid_total / freebie.trigger_amount) * 100, 100);
  const paidCount = items.filter((item) => !item.is_free).length;
  const currentState = checkoutStepToState(checkoutStep);
  const currentIdx = STEP_ORDER.indexOf(currentState);

  return (
    <div className={`container py-4 fade-in ${styles["cart-root"]}`}>
      {/* Page header (cart.html:474-492) — "Your Cart" kept instead of legacy
          "My Cart" (checkout.spec/catalog.spec heading coupling; recorded).
          DP-9 (cart-review-step-revival): the heading swaps to "Review Your
          Order" while the review step is active (legacy #pageTitle STATE 3,
          cart.html:1083-1095); other states stay static. */}
      <div className="cart-page-header">
        <div className="d-flex align-items-center gap-3">
          <Link href="/shop" className="btn btn-secondary btn-sm">
            <i className="bi bi-arrow-left me-1"></i>Return to Shop
          </Link>
          <div>
            <h3 className="mb-0 text-bright">
              <i className="bi bi-cart3 me-2 text-accent"></i>
              <span id="pageTitle">
                {checkoutStep === "review" ? "Review Your Order" : "Your Cart"}
              </span>
            </h3>
            <div className="cart-header-sub">
              <Link href="/orders" className="text-accent">
                <i className="bi bi-clock-history me-1"></i>View Past Orders
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Step indicator (cart.html:495-503) */}
      <div id="stepIndicator" className="cart-step-bar mb-4">
        {STEP_ORDER.map((state, idx) => {
          const pillClasses = ["step-pill"];
          if (idx < currentIdx) pillClasses.push("done");
          else if (idx === currentIdx) pillClasses.push("active");
          return (
            <Fragment key={state}>
              {idx > 0 && (
                <div
                  id={`line-${idx}`}
                  className={`step-line${idx - 1 < currentIdx ? " done" : ""}`}
                ></div>
              )}
              <div id={`step-${state}`} className={pillClasses.join(" ")}>
                {STEP_LABELS[state]}
              </div>
            </Fragment>
          );
        })}
      </div>

      {/* Toast container (cart.html:506) — CSS family restored; triggers are
          NOT wired in B6 (recorded follow-up). */}
      <div id="toastContainer" className="cart-toast-container" aria-live="polite"></div>

      {/* Freebie progress — page-level surface (legacy summary min-order bar
          intentionally not ported; E2E clicks Proceed immediately). */}
      <CartProgress progressPercent={progressPercent} triggerAmount={freebie.trigger_amount} />

      <div className="row g-4">
        {/* Left: item list (cart.html:524-545) */}
        <div className="col-lg-8">
          <div className="card">
            <div className="card-header d-flex justify-content-between align-items-center">
              <span>
                <i className="bi bi-list-ul me-2"></i>Cart Items
              </span>
              <span id="itemCount" className="badge bg-primary">
                {`${paidCount} item${paidCount !== 1 ? "s" : ""}`}
              </span>
            </div>
            <div className="card-body p-0">
              <div id="cartItemsList">
                {items.map((item: CartItem, idx: number) => (
                  <CartItemRow
                    key={item.item_id}
                    item={item}
                    isLast={idx === items.length - 1}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Freebie banner (cart.html:537-544) */}
          <CartFreebieBanner applicable={freebie.applicable} />
        </div>

        {/* Right: order summary (cart.html:548-606) */}
        <div className="col-lg-4">
          <CartSummary
            total={cartData.total ?? 0}
            paidTotal={freebie.paid_total}
            freebieApplicable={freebie.applicable}
            triggerAmount={freebie.trigger_amount}
            onCheckout={handleCheckout}
          />
        </div>
      </div>

      {/* Checkout flow — rendered inline */}
      {checkoutStep !== "hidden" && (
        <CheckoutFlow
          total={cartData.total ?? 0}
          paidTotal={freebie.paid_total}
          items={items}
          freebie={freebie}
          onStepChange={(s) => setCheckoutStep(s)}
          onConfirm={handleOrderConfirm}
          onError={handleError}
        />
      )}
    </div>
  );
}
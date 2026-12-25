/**
 * Cart summary — glassmorphism-styled order summary with totals.
 *
 * B6: structure restored 1:1 from legacy cart.html:549-605 (bi-receipt
 * header, profile-field rows, freebie progress box, btn-full Proceed
 * button). Changed from link to inline checkout trigger (button that
 * starts the checkout flow rather than navigating to /checkout).
 * Divergences (recorded): Subtotal shows the all-items total (legacy
 * cartTotal, :1243) rather than the paid-only subtotal the previous Next
 * UI showed; the 🎉 badge + "Free items" row are dropped (legacy has
 * neither — the freebie progress box carries that messaging).
 */

import styles from "../cart.module.css";

interface CartSummaryProps {
  total: number;
  paidTotal: number;
  freebieApplicable: boolean;
  triggerAmount: number;
  onCheckout: () => void;
}

export default function CartSummary({
  total,
  paidTotal,
  freebieApplicable,
  triggerAmount,
  onCheckout,
}: CartSummaryProps) {
  // Legacy remaining-amount formula (cart.html:1278): trigger − paid total.
  const remaining = Math.max(triggerAmount - paidTotal, 0);

  return (
    <div className="card cart-summary cart-summary-sticky">
      <div className="card-header">
        <i className="bi bi-receipt me-2"></i>Order Summary
      </div>
      <div className="card-body">
        <div className="profile-field">
          <span className="profile-field-label">Subtotal</span>
          <span className="profile-field-value">₹{total.toFixed(2)}</span>
        </div>
        <div className="profile-field">
          <span className="profile-field-label">Delivery</span>
          <span className="profile-field-value text-success">FREE</span>
        </div>
        {/* Last row: legacy inline border-bottom:none (:563) → module
            compound .summary-row-last (B3 pattern). */}
        <div className={`profile-field ${styles["summary-row-last"]}`}>
          <span className="profile-field-label">Grand Total</span>
          <span className="profile-field-value cart-grand-total">
            ₹{total.toFixed(2)}
          </span>
        </div>

        {/* Freebie progress (cart.html:587-590 + :1272-1280). Unlocked span
            gets ONLY the module class — global .text-muted is !important
            and would win. */}
        <div className="cart-freebie-progress-box">
          <i className="bi bi-gift me-1 text-success"></i>
          {freebieApplicable ? (
            <span className={styles["freebie-unlocked"]}>
              🎁 Freebie unlocked! Curry Leaves &amp; Coriander added at checkout.
            </span>
          ) : (
            <span className="text-muted">
              Add ₹{remaining.toFixed(2)} more to unlock free Curry Leaves &amp; Coriander
            </span>
          )}
        </div>

        {/* Checkout button — triggers inline flow instead of navigation.
            No disabled state: the legacy ₹100 min-order gate is intentionally
            not ported (E2E clicks Proceed immediately; recorded). */}
        <button className="btn btn-primary btn-full mt-2" onClick={onCheckout}>
          <i className="bi bi-arrow-right me-2"></i>Proceed to Checkout
        </button>
      </div>
    </div>
  );
}
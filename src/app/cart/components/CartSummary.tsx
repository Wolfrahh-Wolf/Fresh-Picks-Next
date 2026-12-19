/**
 * Cart summary — glassmorphism-styled order summary with totals.
 *
 * Changed from link to inline checkout trigger (button that starts
 * the checkout flow rather than navigating to /checkout).
 */

"use client";

interface CartSummaryProps {
  total: number;
  paidTotal: number;
  freebieApplicable: boolean;
  onCheckout: () => void;
}

export default function CartSummary({ total, paidTotal, freebieApplicable, onCheckout }: CartSummaryProps) {
  return (
    <div
      className="card cart-summary mt-4"
      style={{
        backgroundColor: "rgba(45, 45, 48, 0.8)",
        backdropFilter: "blur(10px)",
        border: "1px solid var(--border-color)",
        borderRadius: "12px",
      }}
    >
      <div className="card-body p-4">
        <h5 className="mb-3" style={{ color: "var(--text-primary)" }}>
          Order Summary
        </h5>

        <div className="d-flex justify-content-between mb-2" style={{ color: "var(--text-muted)" }}>
          <span>Subtotal (paid items)</span>
          <span>₹{paidTotal.toFixed(2)}</span>
        </div>

        {total > paidTotal && (
          <div className="d-flex justify-content-between mb-2" style={{ color: "var(--success)" }}>
            <span>Free items</span>
            <span>₹{(total - paidTotal).toFixed(2)}</span>
          </div>
        )}

        <hr style={{ borderColor: "var(--border-color)" }} />

        <div className="d-flex justify-content-between mb-3">
          <span className="fw-bold" style={{ color: "var(--text-primary)" }}>
            Total
          </span>
          <span className="fw-bold fs-5" style={{ color: "var(--accent-light)" }}>
            ₹{total.toFixed(2)}
          </span>
        </div>

        {/* Freebie badge */}
        {freebieApplicable && (
          <div
            className="text-center mb-3 py-2"
            style={{
              backgroundColor: "rgba(40, 167, 69, 0.15)",
              borderRadius: "8px",
              color: "var(--success)",
            }}
          >
            🎉 You&rsquo;ve earned a free gift!
          </div>
        )}

        {/* Checkout button — triggers inline flow instead of navigation */}
        <button
          className="btn w-100 py-2"
          onClick={onCheckout}
          style={{
            backgroundColor: "var(--accent)",
            color: "#ffffff",
            fontWeight: "600",
            fontSize: "1.1rem",
            borderRadius: "8px",
            border: "none",
          }}
          onMouseOver={(e) => (e.currentTarget.style.backgroundColor = "var(--accent-hover)")}
          onMouseOut={(e) => (e.currentTarget.style.backgroundColor = "var(--accent)")}
        >
          Proceed to Checkout
        </button>
      </div>
    </div>
  );
}

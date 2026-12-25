/**
 * Cart progress bar — shows how close the cart is to freebie eligibility.
 *
 * B6: restyled with the legacy progress family (cart.html:7-45): label row +
 * track/fill, role="progressbar" on the fill only, inline width (dynamic
 * data value — allowed). Copy and thresholds kept from the current Next UI;
 * variant mapping per the carried ruling:
 *  - 100%: success (green) + cart-progress-pulse on the label
 *  - 50-99%: warning — legacy "warning" variant is accent-coloured (quirk
 *    cart.html:22/:39, kept verbatim)
 *  - below 50%: danger
 */

interface CartProgressProps {
  progressPercent: number;
  triggerAmount: number;
}

export default function CartProgress({ progressPercent, triggerAmount }: CartProgressProps) {
  // Determine color variant
  let variant = "danger";
  if (progressPercent >= 100) {
    variant = "success";
  } else if (progressPercent >= 50) {
    variant = "warning";
  }

  const width = Math.min(progressPercent, 100);

  return (
    <div className="mb-3">
      <div className="d-flex justify-content-between mb-1 cart-progress-labels">
        <span
          className={`cart-progress-label cart-progress-label--${variant}${
            progressPercent >= 100 ? " cart-progress-pulse" : ""
          }`}
        >
          {progressPercent < 100
            ? `₹${Number(triggerAmount - progressPercent * (triggerAmount / 100)).toFixed(0)} away from a free gift`
            : "You've unlocked a free gift! 🎉"}
        </span>
        <span>
          ₹{Number(progressPercent * (triggerAmount / 100)).toFixed(0)} / ₹{triggerAmount}
        </span>
      </div>
      <div className="cart-progress-track">
        <div
          className={`cart-progress-fill cart-progress-fill--${variant}`}
          role="progressbar"
          aria-valuenow={width}
          aria-valuemin={0}
          aria-valuemax={100}
          style={{ width: `${width}%` }}
        ></div>
      </div>
    </div>
  );
}
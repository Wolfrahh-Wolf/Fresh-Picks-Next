/**
 * Cart progress bar — shows how close the cart is to freebie eligibility.
 *
 * Color variants:
 *  - Below 50%: warning (orange)
 *  - 50-99%: accent (blue)
 *  - 100%: success (green)
 */

interface CartProgressProps {
  progressPercent: number;
  triggerAmount: number;
}

export default function CartProgress({ progressPercent, triggerAmount }: CartProgressProps) {
  // Determine color variant
  let barColor = "var(--accent)";
  if (progressPercent >= 100) {
    barColor = "var(--success)";
  } else if (progressPercent >= 50) {
    barColor = "var(--accent)";
  } else {
    barColor = "var(--warning)";
  }

  return (
    <div className="mb-3 cart-progress">
      <div className="d-flex justify-content-between mb-1">
        <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
          {progressPercent < 100
            ? `₹${Number(triggerAmount - progressPercent * (triggerAmount / 100)).toFixed(0)} away from a free gift`
            : "You've unlocked a free gift! 🎉"}
        </span>
        <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
          ₹{Number(progressPercent * (triggerAmount / 100)).toFixed(0)} / ₹{triggerAmount}
        </span>
      </div>
      <div
        className="progress"
        role="progressbar"
        aria-valuenow={Math.min(progressPercent, 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{
          height: "8px",
          backgroundColor: "var(--bg-elevated)",
          borderRadius: "4px",
        }}
      >
        <div
          className="progress-bar"
          role="progressbar"
          style={{
            width: `${Math.min(progressPercent, 100)}%`,
            backgroundColor: barColor,
            transition: "width 0.3s ease, background-color 0.3s ease",
          }}
        />
      </div>
    </div>
  );
}

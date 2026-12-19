/**
 * Freebie banner — shows freebie eligibility status.
 */

interface CartFreebieBannerProps {
  paidTotal: number;
  triggerAmount: number;
  applicable: boolean;
}

export default function CartFreebieBanner({ paidTotal, triggerAmount, applicable }: CartFreebieBannerProps) {
  if (applicable) {
    return (
      <div
        className="alert mb-3"
        role="alert"
        style={{
          backgroundColor: "rgba(40, 167, 69, 0.15)",
          borderColor: "var(--success)",
          color: "var(--success)",
          borderRadius: "8px",
        }}
      >
        <strong>🎉 Freebie unlocked!</strong> Your paid items total ₹{paidTotal.toFixed(2)} — you qualify for a free gift.
      </div>
    );
  }

  const remaining = triggerAmount - paidTotal;

  return (
    <div
      className="alert mb-3"
      role="alert"
      style={{
        backgroundColor: "rgba(204, 167, 0, 0.1)",
        borderColor: "var(--warning)",
        color: "var(--warning)",
        borderRadius: "8px",
      }}
    >
      Add ₹{remaining.toFixed(2)} more of paid items to unlock a free gift!
    </div>
  );
}

/**
 * Empty cart state — renders when cart is empty or loading.
 */

interface CartEmptyStateProps {
  message: string;
  empty?: boolean;
}

export default function CartEmptyState({ message, empty = true }: CartEmptyStateProps) {
  return (
    <div
      className="min-vh-100 d-flex align-items-center justify-content-center"
      style={{ backgroundColor: "var(--bg-primary)" }}
    >
      <div className="text-center" style={{ color: "var(--text-muted)" }}>
        {empty ? (
          <>
            <div className="mb-3" style={{ fontSize: "4rem" }}>🛒</div>
            <h4 style={{ color: "var(--text-primary)" }}>Your cart is empty</h4>
            <p className="mb-3">{message}</p>
            <a href="/shop" className="btn" style={{ backgroundColor: "var(--accent)", color: "#fff" }}>
              Start Shopping
            </a>
          </>
        ) : (
          <>
            <div className="mb-3" style={{ fontSize: "2rem" }}>⏳</div>
            <p style={{ color: "var(--text-muted)" }}>{message}</p>
          </>
        )}
      </div>
    </div>
  );
}

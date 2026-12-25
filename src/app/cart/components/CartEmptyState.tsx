/**
 * Empty cart state — renders when the cart is empty or fails to load.
 *
 * B6: restored 1:1 from legacy cart.html:937-946 (🛒 icon, "Your cart is
 * empty" h4, message, "Browse Products" btn). The dead `empty` prop and
 * ⏳ false-branch are removed — no caller ever rendered them.
 */

import Link from "next/link";

interface CartEmptyStateProps {
  message: string;
}

export default function CartEmptyState({ message }: CartEmptyStateProps) {
  return (
    <div className="cart-empty-state">
      <div className="cart-empty-icon">🛒</div>
      <h4 className="text-bright">Your cart is empty</h4>
      <p className="text-muted">{message}</p>
      <Link href="/shop" className="btn btn-primary mt-3">
        <i className="bi bi-basket me-2"></i>Browse Products
      </Link>
    </div>
  );
}
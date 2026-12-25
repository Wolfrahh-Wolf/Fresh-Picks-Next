"use client";

import { useState } from "react";
import styles from "../cart.module.css";

interface CartItemRowProps {
  item: {
    item_id: string;
    name: string;
    qty_g: number;
    price_per_1000g: number;
    is_free: boolean;
    item_total: number;
  };
  isLast?: boolean;
}

/* B6: row DOM restored 1:1 from legacy cart.html:1149-1196 — 64px image box,
   veg dot, mono item_id — name (+ 🎁 FREE badge), stepper + meta line, paid-only
   bi-trash3 remove button. Legacy inline geometry won the cascade there; it is
   ported as the module rules above. Divergences (recorded): Next keeps the −/+
   steppers (legacy uses a number input with a 600ms debounced PATCH — functional
   drift, follow-up); free rows show "{qty}g" instead of the legacy kg conversion
   (catalog.spec couples to /\d+g/); the image onError fallback keeps Next's
   V1001.jpeg instead of legacy's inline 🥬 placeholder. */
export default function CartItemRow({ item, isLast = false }: CartItemRowProps) {
  const [qty, setQty] = useState(item.qty_g);
  const [removing, setRemoving] = useState(false);

  const vegId = item.item_id;

  const increment = () => {
    const newQty = qty + 500;
    setQty(newQty);
  };

  const decrement = () => {
    if (qty > 500) {
      setQty(qty - 500);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      await fetch(`/api/cart/items/${vegId}`, {
        method: "DELETE",
      });
    } catch {
      // Restore state on failure
      setRemoving(false);
    }
  };

  // Veg dot — green for veg products (legacy row renders the dot inline)
  const isVeg = vegId.startsWith("V");

  const imagePath = `/product_images/${vegId}.jpeg`;

  const unitPrice = Number(item.price_per_1000g);
  // Legacy line-total formula (cart.html:1147), computed from LOCAL qty.
  const lineTotal = ((unitPrice / 1000) * qty).toFixed(2);

  const rowClasses = [
    "cart-item-row",
    isLast ? styles["row-last"] : "",
    removing ? styles["row-removing"] : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div id={`row-${item.item_id}`} className={rowClasses}>
      {/* Product image (cart.html:1154-1160) */}
      <div className={styles["row-img"]}>
        <img
          src={imagePath}
          alt={item.name}
          onError={(e) => {
            (e.target as HTMLImageElement).src = "/product_images/V1001.jpeg";
          }}
        />
      </div>

      {/* Veg dot — Next-specific keeper: legacy cart rows render NO dot (the
          orphan .veg-badge family is dropped, dead in src); geometry via
          module .row-veg-dot, colors per the carried ruling. */}
      <div
        className={`${styles["row-veg-dot"]} ${
          isVeg ? styles["row-veg-dot--veg"] : styles["row-veg-dot--nonveg"]
        }`}
        title={isVeg ? "Vegetarian" : "Non-vegetarian"}
        role="img"
        aria-label={isVeg ? "Vegetarian" : "Non-vegetarian"}
      ></div>

      {/* Product info (cart.html:1161-1189) */}
      <div className={styles["row-info"]}>
        <div className={styles["row-name-line"]}>
          <span className={styles["row-item-id"]}>{item.item_id}</span>
          {" — "}
          <span className={`${styles["row-name"]} text-bright`}>{item.name}</span>
          {item.is_free && <span className="cart-free-badge">🎁 FREE</span>}
        </div>
        <div className={styles["row-meta-line"]}>
          {/* Qty stepper — kept as-is from the current Next UI (local state
              only; aria-labels are E2E-coupled). */}
          <button
            className="btn btn-sm"
            onClick={decrement}
            disabled={qty <= 500}
            style={{
              backgroundColor: "var(--bg-elevated)",
              color: qty <= 500 ? "var(--text-muted)" : "var(--text-primary)",
              border: "1px solid var(--border-color)",
              minWidth: "32px",
            }}
            aria-label="Decrease quantity"
          >
            −
          </button>
          {/* Literal fw-bold kept: catalog.spec matches span.fw-bold /\d+g/
              in strict mode (the name span uses the module bold class). */}
          <span className={`fw-bold ${styles["row-qty"]}`}>{qty}g</span>
          <button
            className="btn btn-sm"
            onClick={increment}
            style={{
              backgroundColor: "var(--bg-elevated)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-color)",
              minWidth: "32px",
            }}
            aria-label="Increase quantity"
          >
            +
          </button>
          {item.is_free ? (
            <span className="text-success">FREE</span>
          ) : (
            <span>
              @ ₹{unitPrice.toFixed(2)}/kg = ₹{lineTotal}
            </span>
          )}
        </div>
      </div>

      {/* Remove button — PAID items only (cart.html:1190-1195) */}
      {!item.is_free && (
        <button
          onClick={handleRemove}
          disabled={removing}
          className="cart-remove-btn"
          title={`Remove ${item.name}`}
          aria-label={`Remove ${item.name}`}
        >
          <i className="bi bi-trash3"></i>
        </button>
      )}
    </div>
  );
}
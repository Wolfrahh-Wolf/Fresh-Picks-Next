"use client";

import { useState } from "react";

interface CartItemRowProps {
  item: {
    item_id: string;
    name: string;
    qty_g: number;
    price_per_1000g: number;
    is_free: boolean;
    item_total: number;
  };
}

export default function CartItemRow({ item }: CartItemRowProps) {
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

  // Veg badge — green dot for veg products
  const isVeg = vegId.startsWith("V");

  // Image path
  const imagePath = `/product_images/${vegId}.jpeg`;

  return (
    <div
      className="card border mb-3 cart-item-row"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-color)",
        opacity: removing ? 0.5 : 1,
        transition: "opacity 0.3s ease",
      }}
    >
      <div className="card-body p-3 p-md-4">
        <div className="d-flex align-items-center gap-3 gap-md-4">
          {/* Product image */}
          <div className="flex-shrink-0" style={{ width: "72px", height: "72px" }}>
            <img
              src={imagePath}
              alt={item.name}
              className="img-fluid rounded"
              style={{ objectFit: "cover", width: "100%", height: "100%" }}
              onError={(e) => {
                (e.target as HTMLImageElement).src = "/product_images/V1001.jpeg";
              }}
            />
          </div>

          {/* Veg badge */}
          <div
            className="flex-shrink-0"
            style={{ width: "16px", height: "16px" }}
          >
            <div
              style={{
                width: "100%",
                height: "100%",
                borderRadius: "50%",
                backgroundColor: isVeg ? "#28a745" : "#dc3545",
                border: "1px solid #fff",
              }}
              title={isVeg ? "Vegetarian" : "Non-vegetarian"}
              role="img"
              aria-label={isVeg ? "Vegetarian" : "Non-vegetarian"}
            />
          </div>

          {/* Product info */}
          <div className="flex-grow-1">
            <h6 className="mb-1" style={{ color: "var(--text-primary)" }}>
              {item.name}
            </h6>
            {item.is_free && (
              <span
                className="badge"
                style={{ backgroundColor: "var(--success)", color: "#fff" }}
              >
                FREE
              </span>
            )}
            <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
              ₹{Number(item.price_per_1000g).toFixed(2)} per kg
            </div>
          </div>

          {/* Qty stepper */}
          <div className="d-flex align-items-center gap-2">
            <button
              className="btn btn-sm"
              onClick={decrement}
              disabled={qty <= 500}
              style={{
                backgroundColor: "var(--bg-elevated)",
                color: qty <= 500 ? "var(--text-muted)" : "var(--text-primary)",
                border: `1px solid var(--border-color)`,
                minWidth: "32px",
              }}
              aria-label="Decrease quantity"
            >
              −
            </button>
            <span
              className="fw-bold"
              style={{ color: "var(--text-primary)", minWidth: "50px", textAlign: "center" }}
            >
              {qty}g
            </span>
            <button
              className="btn btn-sm"
              onClick={increment}
              style={{
                backgroundColor: "var(--bg-elevated)",
                color: "var(--text-primary)",
                border: `1px solid var(--border-color)`,
                minWidth: "32px",
              }}
              aria-label="Increase quantity"
            >
              +
            </button>
          </div>

          {/* Item total */}
          <div className="text-end" style={{ minWidth: "80px" }}>
            <div
              className="fw-bold"
              style={{ color: "var(--text-primary)" }}
            >
              ₹{item.item_total.toFixed(2)}
            </div>
          </div>

          {/* Remove button */}
          <button
            className="btn btn-sm"
            onClick={handleRemove}
            disabled={removing}
            style={{
              color: "var(--danger)",
              border: `1px solid var(--danger)`,
              backgroundColor: "transparent",
            }}
            aria-label={`Remove ${item.name} from cart`}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}

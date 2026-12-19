/**
 * CheckoutFlow — client-side checkout wizard.
 *
 * Steps:
 *  1. Choose Delivery Slot
 *  2. Review Your Order
 *  3. Payment in progress (Razorpay SDK)
 *  4. Verifying...
 *  5. Order Confirmed
 *
 * Rendered inline on the cart page after clicking "Proceed to Checkout".
 */

"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";

interface CartItem {
  item_id: string;
  name: string;
  qty_g: number;
  price_per_1000g: number;
  is_free: boolean;
  item_total: number;
}

interface CheckoutFlowProps {
  total: number;
  paidTotal: number;
  items: CartItem[];
  onConfirm: (orderId: string) => void;
  onError: (message: string) => void;
}

interface RazorpayOrderResponse {
  status: string;
  razorpay_order_id?: string;
  amount?: number;
  currency?: string;
  key_id?: string;
  slot?: string;
  message?: string;
}

interface VerifyResponse {
  status: string;
  order_id?: string;
  total?: number;
  slot?: string;
  boy_name?: string;
  boy_phone?: string;
  items?: Array<{
    item_id: string;
    name: string;
    qty_g: number;
    price_at_order: number;
    is_free: boolean;
  }>;
  message?: string;
}

export default function CheckoutFlow({
  total,
  paidTotal: _paidTotal,
  items,
  onConfirm,
  onError,
}: CheckoutFlowProps) {
  void _paidTotal;
  const [step, setStep] = useState<"slot" | "review" | "payment" | "verifying" | "confirmed">("slot");
  const [selectedSlot, setSelectedSlot] = useState<string>("");
  const [orderId, setOrderId] = useState<string>("");
  const [orderTotal, setOrderTotal] = useState<number>(0);
  const [slotData, setSlotData] = useState<{ amount: number; currency: string; razorpay_order_id: string } | null>(null);
  const [orderDetails, setOrderDetails] = useState<{
    boy_name: string;
    boy_phone: string;
    slot: string;
    items: Array<{ item_id: string; name: string; qty_g: number; price_at_order: number; is_free: boolean }>;
  } | null>(null);

  const router = useRouter();

  // Load Razorpay SDK once
  const razorpayLoadedRef = useRef(false);
  const loadRazorpay = useCallback(() => {
    if (razorpayLoadedRef.current) return;
    razorpayLoadedRef.current = true;

    const _w = window as unknown as Record<string, unknown>;
    if (_w.Razorpay) return;

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => {
      const _rzp = (window as unknown as Record<string, unknown>).Razorpay;
      void _rzp; // mark as used
    };
    document.head.appendChild(script);
  }, []);

  // Open Razorpay checkout
  const openCheckout = useCallback(async () => {
    if (!selectedSlot) return;

    loadRazorpay();

    try {
      const res = await fetch("/api/checkout/razorpay-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delivery_slot: selectedSlot }),
      });

      const json = (await res.json()) as RazorpayOrderResponse;

      if (json.status !== "SUCCESS" || !json.razorpay_order_id) {
        onError(json.message ?? "Failed to create payment order");
        return;
      }

      setSlotData({
        amount: json.amount ?? 0,
        currency: json.currency ?? "INR",
        razorpay_order_id: json.razorpay_order_id,
      });

      const razorpayInstance = (window as unknown as Record<string, unknown>).Razorpay as
        | { new (opts: Record<string, unknown>): { open: () => void } }
        | undefined;

      if (!razorpayInstance) {
        onError("Payment system not available. Please try again.");
        return;
      }

      const options: Record<string, unknown> = {
        key: json.key_id ?? "",
        amount: json.amount,
        currency: json.currency,
        name: "FreshPicks",
        description: "Order Checkout",
        order_id: json.razorpay_order_id,
        handler: async function (response: Record<string, string>) {
          setStep("verifying");

          try {
            const res = await fetch("/api/checkout/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id ?? "",
                razorpay_payment_id: response.razorpay_payment_id ?? "",
                razorpay_signature: response.razorpay_signature ?? "",
              }),
            });

            const verifyJson = (await res.json()) as VerifyResponse;

            if (verifyJson.status === "SUCCESS" && verifyJson.order_id) {
              setOrderId(verifyJson.order_id);
              setOrderTotal(verifyJson.total ?? 0);
              setOrderDetails({
                boy_name: verifyJson.boy_name ?? "Unknown",
                boy_phone: verifyJson.boy_phone ?? "N/A",
                slot: verifyJson.slot ?? "",
                items: verifyJson.items ?? [],
              });
              setStep("confirmed");
              onConfirm(verifyJson.order_id);
            } else {
              setStep("slot");
              onError(verifyJson.message ?? "Payment verification failed. Please try again.");
            }
          } catch {
            setStep("slot");
            onError("Verification failed. Please contact support.");
          }
        },
        prefill: {},
        theme: {
          color: "#007acc",
        },
      };

      const rzp = new razorpayInstance(options);
      rzp.open();
    } catch {
      onError("Failed to initiate payment. Please try again.");
    }
  }, [selectedSlot, loadRazorpay, onError, onConfirm]);

  // Initialize slot data on mount
  useEffect(() => {
    if (!selectedSlot) return;

    (async () => {
      try {
        const res = await fetch("/api/checkout/razorpay-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ delivery_slot: selectedSlot }),
        });

        const json = (await res.json()) as RazorpayOrderResponse;
        if (json.status === "SUCCESS") {
          setSlotData({
            amount: json.amount ?? 0,
            currency: json.currency ?? "INR",
            razorpay_order_id: json.razorpay_order_id ?? "",
          });
        }
      } catch {
        // Will retry on "Proceed to Checkout" click
      }
    })();
  }, [selectedSlot]);

  // ── Slot selection ───────────────────────────────────────────────────
  const slots = [
    { id: "Morning", label: "Morning", time: "8 AM – 10 AM", icon: "🌅" },
    { id: "Afternoon", label: "Afternoon", time: "12 PM – 2 PM", icon: "☀️" },
    { id: "Evening", label: "Evening", time: "4 PM – 6 PM", icon: "🌙" },
  ];

  if (step === "confirmed" && orderDetails) {
    return (
      <div className="order-confirmed" style={{ marginTop: "2rem" }}>
        <div
          className="card text-center"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--success)",
            borderRadius: "12px",
            padding: "2rem",
          }}
        >
          <div style={{ fontSize: "4rem", marginBottom: "1rem" }}>✅</div>
          <h3 style={{ color: "var(--success)" }}>Order Confirmed!</h3>
          <p style={{ color: "var(--text-primary)", fontSize: "1.5rem", fontWeight: "600", margin: "0.5rem 0" }}>
            {orderId}
          </p>
          <p style={{ color: "var(--text-muted)" }}>
            Total: <strong style={{ color: "var(--accent-light)" }}>₹{orderTotal.toFixed(2)}</strong>
          </p>

          <hr style={{ borderColor: "var(--border-color)" }} />

          <div className="text-start mt-3" style={{ color: "var(--text-primary)" }}>
            <p><strong>Delivery Slot:</strong> {orderDetails.slot}</p>
            <p><strong>Delivery Boy:</strong> {orderDetails.boy_name}</p>
            <p><strong>Phone:</strong> {orderDetails.boy_phone}</p>
          </div>

          <div className="text-start mt-3">
            <h6 style={{ color: "var(--text-primary)" }}>Order Items:</h6>
            <ul style={{ color: "var(--text-muted)", paddingLeft: "1.5rem" }}>
              {orderDetails.items.map((item) => (
                <li key={item.item_id}>
                  {item.name} — {item.qty_g}g
                  {item.is_free && <span style={{ color: "var(--success)", fontWeight: "600" }}> (FREE)</span>}
                </li>
              ))}
            </ul>
          </div>

          <button
            className="btn mt-3"
            style={{
              backgroundColor: "var(--accent)",
              color: "#fff",
              borderRadius: "8px",
              padding: "0.75rem 2rem",
            }}
            onClick={() => {
              router.push("/");
            }}
          >
            Back to Shopping
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="checkout-steps" style={{ marginTop: "2rem" }}>
      {/* Step indicator */}
      <div className="d-flex justify-content-center align-items-center mb-4" style={{ gap: "0.5rem" }}>
        {["slot", "review", "payment", "verifying", "confirmed"].map((s, i) => {
          const stepIndex = ["slot", "review", "payment", "verifying", "confirmed"].indexOf(step);
          const isActive = i <= stepIndex;
          return (
            <div key={s} className="d-flex align-items-center">
              <div
                className="checkout-step rounded-circle d-flex align-items-center justify-content-center"
                style={{
                  width: "32px",
                  height: "32px",
                  backgroundColor: isActive ? "var(--accent)" : "var(--bg-elevated)",
                  color: isActive ? "#fff" : "var(--text-muted)",
                  fontWeight: "600",
                  fontSize: "0.85rem",
                }}
              >
                {i + 1}
              </div>
              {i < 4 && (
                <div
                  style={{
                    width: "40px",
                    height: "2px",
                    backgroundColor: i < stepIndex ? "var(--accent)" : "var(--border-color)",
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Step 1: Delivery Slot Selection */}
      {step === "slot" && (
        <div>
          <h4 style={{ color: "var(--text-primary)", marginBottom: "1.5rem" }}>Choose Delivery Slot</h4>
          <div className="row g-3">
            {slots.map((slot) => (
              <div key={slot.id} className="col-md-4">
                <div
                  className={`slot-card card ${selectedSlot === slot.id ? "selected" : ""}`}
                  style={{
                    backgroundColor: selectedSlot === slot.id ? "rgba(0, 122, 204, 0.15)" : "var(--bg-surface)",
                    borderColor: selectedSlot === slot.id ? "var(--accent)" : "var(--border-color)",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                  onClick={() => setSelectedSlot(slot.id)}
                  onMouseEnter={(e) => {
                    if (selectedSlot !== slot.id) {
                      e.currentTarget.style.borderColor = "var(--accent-light)";
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (selectedSlot !== slot.id) {
                      e.currentTarget.style.borderColor = "var(--border-color)";
                    }
                  }}
                  role="button"
                  aria-pressed={selectedSlot === slot.id}
                >
                  <div className="card-body text-center p-3">
                    <div style={{ fontSize: "2rem" }}>{slot.icon}</div>
                    <h6 className="mt-2 mb-1" style={{ color: "var(--text-primary)" }}>{slot.label}</h6>
                    <small style={{ color: "var(--text-muted)" }}>{slot.time}</small>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="text-center mt-4">
            <button
              className="btn px-5 py-2"
              disabled={!selectedSlot}
              onClick={openCheckout}
              style={{
                backgroundColor: selectedSlot ? "var(--accent)" : "var(--bg-elevated)",
                color: selectedSlot ? "#fff" : "var(--text-muted)",
                borderRadius: "8px",
                fontWeight: "600",
                fontSize: "1.1rem",
                border: "none",
                opacity: selectedSlot ? 1 : 0.6,
              }}
            >
              Proceed to Checkout
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Review Order */}
      {step === "review" && (
        <div>
          <h4 style={{ color: "var(--text-primary)", marginBottom: "1.5rem" }}>Review Your Order</h4>

          <div
            className="card mb-3"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-color)",
              borderRadius: "12px",
            }}
          >
            <div className="card-body p-3">
              <h6 style={{ color: "var(--text-primary)" }}>Delivery Slot: {selectedSlot}</h6>
              {slotData && (
                <div style={{ color: "var(--text-muted)" }}>
                  Amount: <strong style={{ color: "var(--accent-light)" }}>₹{(slotData.amount / 100).toFixed(2)}</strong>
                </div>
              )}
            </div>
          </div>

          <div
            className="card mb-3"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-color)",
              borderRadius: "12px",
            }}
          >
            <div className="card-body p-3">
              <h6 style={{ color: "var(--text-primary)", marginBottom: "1rem" }}>Items ({items.length})</h6>
              {items.map((item) => (
                <div
                  key={item.item_id}
                  className="d-flex justify-content-between align-items-center mb-2"
                  style={{ color: "var(--text-primary)" }}
                >
                  <span>
                    {item.name} — {item.qty_g}g
                    {item.is_free && <span style={{ color: "var(--success)", fontWeight: "600" }}> (FREE)</span>}
                  </span>
                  <span>₹{item.item_total.toFixed(2)}</span>
                </div>
              ))}
              <hr style={{ borderColor: "var(--border-color)" }} />
              <div className="d-flex justify-content-between" style={{ color: "var(--text-primary)" }}>
                <strong>Total</strong>
                <strong style={{ color: "var(--accent-light)" }}>₹{total.toFixed(2)}</strong>
              </div>
            </div>
          </div>

          <div className="d-flex gap-3 justify-content-center">
            <button
              className="btn px-4 py-2"
              onClick={() => setStep("slot")}
              style={{
                backgroundColor: "var(--bg-elevated)",
                color: "var(--text-primary)",
                borderRadius: "8px",
                border: "1px solid var(--border-color)",
              }}
            >
              Back
            </button>
            <button
              className="btn px-5 py-2"
              onClick={openCheckout}
              style={{
                backgroundColor: "var(--accent)",
                color: "#fff",
                borderRadius: "8px",
                fontWeight: "600",
                fontSize: "1.1rem",
                border: "none",
              }}
            >
              Pay ₹{(slotData?.amount ?? total * 100) / 100}
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Payment In Progress */}
      {step === "payment" && (
        <div className="text-center py-5">
          <div className="checkout-spinner mx-auto mb-3" style={{ width: "48px", height: "48px" }} />
          <p style={{ color: "var(--text-primary)", fontSize: "1.2rem" }}>Connecting to payment gateway...</p>
          <p style={{ color: "var(--text-muted)" }}>Please complete the payment in the popup.</p>
        </div>
      )}

      {/* Step 4: Verifying */}
      {step === "verifying" && (
        <div className="text-center py-5">
          <div className="checkout-spinner mx-auto mb-3" style={{ width: "48px", height: "48px" }} />
          <p style={{ color: "var(--text-primary)", fontSize: "1.2rem" }}>Verifying payment...</p>
          <p style={{ color: "var(--text-muted)" }}>Please wait while we confirm your order.</p>
        </div>
      )}
    </div>
  );
}

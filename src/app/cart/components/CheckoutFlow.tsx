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
 *
 * B6: spinner ring, slot-card hover glow + selected bump, checkout-step
 * transition and order-confirmed shadow restored via cart.module.css (orphan
 * src/css/dark-theme.css cross-ref + legacy cart.html:192-202); the inline
 * slot hover handlers are removed (module :hover replaces them). Razorpay
 * loader/theme (:84-99, :177-179) frozen.
 */

"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";

interface CartItem {
  item_id: string;
  name: string;
  qty_g: number;
  price_per_1000g: number;
  is_free: boolean;
  item_total: number;
}

type CheckoutFlowStep = "slot" | "review" | "payment" | "verifying" | "confirmed";

interface CheckoutFlowProps {
  total: number;
  paidTotal: number;
  items: CartItem[];
  freebie?: { applicable: boolean; trigger_amount: number; paid_total: number };
  onStepChange?: (step: CheckoutFlowStep) => void;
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
  freebie,
  onStepChange,
  onConfirm,
  onError,
}: CheckoutFlowProps) {
  void _paidTotal;
  const [step, _setStep] = useState<CheckoutFlowStep>("slot");
  const [selectedSlot, setSelectedSlot] = useState<string>("");
  const [orderId, setOrderId] = useState<string>("");
  const [orderTotal, setOrderTotal] = useState<number>(0);
  const [orderDetails, setOrderDetails] = useState<{
    boy_name: string;
    boy_phone: string;
    slot: string;
    items: Array<{ item_id: string; name: string; qty_g: number; price_at_order: number; is_free: boolean }>;
  } | null>(null);

  // DP-1 (cart-review-step-revival): the frozen openCheckout body keeps its
  // byte-identical setStep call sites; this shadow wrapper forwards every
  // transition through the optional onStepChange callback so the cart page's
  // step pills can mirror the wizard state. Ref-synced so the wrapper never
  // goes stale between renders.
  const onStepChangeRef = useRef(onStepChange);
  useEffect(() => {
    onStepChangeRef.current = onStepChange;
  });
  const setStep = (next: CheckoutFlowStep) => {
    _setStep(next);
    onStepChangeRef.current?.(next);
  };

  // DP-3 (cart-review-step-revival): customer name for the review panel —
  // legacy _customerDisplay() chain (cart.html:1043-1045)
  // full_name || username || "Customer", fetched on review mount with silent
  // failure. Next's GET /api/users/me nests the profile under `data`.
  const [customerName, setCustomerName] = useState("Customer");
  useEffect(() => {
    if (step !== "review") return;
    let active = true;
    fetch("/api/users/me", { method: "GET" })
      .then(async (res) => {
        const json = (await res.json()) as {
          status?: string;
          data?: { full_name?: string; username?: string };
        };
        if (!active || json.status !== "SUCCESS") return;
        setCustomerName(json.data?.full_name || json.data?.username || "Customer");
      })
      .catch(() => {
        /* silent fail — the "Customer" fallback stands (legacy parity) */
      });
    return () => {
      active = false;
    };
  }, [step]);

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

      const razorpayInstance = (window as unknown as Record<string, unknown>).Razorpay as
        | { new (opts: Record<string, unknown>): { open: () => void } }
        | undefined;

      if (!razorpayInstance) {
        onError("Payment system not available. Please try again.");
        return;
      }

      // Show the payment step UI while Razorpay popup is open
      setStep("payment");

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
      setStep("slot");
      onError("Failed to initiate payment. Please try again.");
    }
  }, [selectedSlot, loadRazorpay, onError, onConfirm]);

  // ── Slot selection ───────────────────────────────────────────────────
  const slots = [
    { id: "Morning", label: "Morning", time: "8 AM – 10 AM", icon: "🌅" },
    { id: "Afternoon", label: "Afternoon", time: "12 PM – 2 PM", icon: "☀️" },
    { id: "Evening", label: "Evening", time: "4 PM – 6 PM", icon: "🌙" },
  ];

  // DP-2 (cart-review-step-revival): legacy slot-label format
  // (cart.html:1330-1332 "{icon} {label} ({time})") rendered with the slot
  // cards' own times above — never the legacy drifted times.
  const formatSlotLabel = (slotId: string): string => {
    const slot = slots.find((s) => s.id === slotId);
    return slot ? `${slot.icon} ${slot.label} (${slot.time})` : slotId;
  };

  // DP-4 (cart-review-step-revival): 5 circles — the inline indicator must
  // include the review state (a 4-circle map would compute stepIndex −1 and
  // leave every circle inactive during review).
  const steps: CheckoutFlowStep[] = ["slot", "review", "payment", "verifying", "confirmed"];

  // Freebie tier multiplier — server-driven freebie block (DESIGN.md:252-255;
  // legacy computed Math.floor(cartTotal / 500) client-side, cart.html:1370).
  const freebieMultiplier =
    freebie && freebie.trigger_amount > 0
      ? Math.floor(freebie.paid_total / freebie.trigger_amount)
      : 0;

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
        {steps.map((s, i) => {
          const stepIndex = steps.indexOf(step);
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
              {i < steps.length - 1 && (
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
          {/* Intro copy — verbatim (cart.html:627-630) */}
          <p className="text-muted mb-4" style={{ fontSize: "0.85rem" }}>
            Choose when you&apos;d like your order delivered.
            Morning slots receive highest dispatch priority.
          </p>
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
                  role="button"
                  aria-pressed={selectedSlot === slot.id}
                >
                  <div className="card-body text-center p-3">
                    <div style={{ fontSize: "2rem" }}>{slot.icon}</div>
                    <h6 className="mt-2 mb-1" style={{ color: "var(--text-primary)" }}>{slot.label}</h6>
                    {/* Time line — Morning carries the legacy priority tag
                        (cart.html:642-645) */}
                    <small style={{ color: "var(--text-muted)" }}>
                      {slot.time}
                      {slot.id === "Morning" && (
                        <>
                          &nbsp;·&nbsp;
                          <span className="text-success">Highest Priority</span>
                        </>
                      )}
                    </small>
                  </div>
                  {/* Selected-slot check (cart.html:647-648; the d-none toggle
                      lives in selectSlot :1319/1322 → React conditional render).
                      Deviation: legacy ends the horizontal flex row with the
                      icon; the vertical centered card (B6 layout) gets it
                      absolute top-right (.card is position:relative).
                      aria-hidden: decorative — the state is already announced
                      by the card's aria-pressed. */}
                  {selectedSlot === slot.id && (
                    <i
                      className="bi bi-check-circle-fill slot-check"
                      aria-hidden="true"
                      style={{
                        color: "var(--success)",
                        fontSize: "1.1rem",
                        position: "absolute",
                        top: "0.5rem",
                        right: "0.75rem",
                      }}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="text-center mt-4">
            <button
              className="btn px-5 py-2"
              disabled={!selectedSlot}
              onClick={() => setStep("review")}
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
              <i className="bi bi-eye me-2"></i>Review Order
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Review Your Order — invoice preview (cart.html:716-801).
          Deviation (recorded for reviewer): legacy wraps STATE 3 in
          row justify-content-center > col-lg-7 (:717-718); Next's inline
          flow renders full-width panels, so the wrapper is dropped. Legacy
          #ffffff literals in the item rows map to var(--text-primary)
          (verified identical, globals.css:11). */}
      {step === "review" && (
        <div className="card">
          <div className="card-header d-flex justify-content-between align-items-center">
            <span>
              <i className="bi bi-file-earmark-text me-2"></i>Invoice Preview
            </span>
            <span className="badge cart-unconfirmed-badge">⚠ Not yet confirmed</span>
          </div>
          <div className="card-body">
            {/* Shop details block (cart.html:727-737) */}
            <div className="cart-shop-block">
              <div className="text-bright fw-bold mb-1" style={{ fontSize: "1rem" }}>
                <i className="bi bi-basket3-fill me-2 text-accent"></i>
                Fresh Picks
              </div>
              <div className="text-muted" style={{ fontSize: "0.82rem" }}>
                123, Thirumangalam Main Road, West Tambaram, Chennai - 600045<br />
                GSTIN: 22AAAAA0000A1Z5 &nbsp;|&nbsp; FSSAI: 10020042004971<br />
                📞 +91 98765 43210 &nbsp;|&nbsp; support@freshpicks.in
              </div>
            </div>

            {/* Delivery + customer meta (legacy ids kept) */}
            <div className="profile-field">
              <span className="profile-field-label">Delivery Slot</span>
              <span className="profile-field-value" id="prev-slot">
                {formatSlotLabel(selectedSlot)}
              </span>
            </div>
            <div className="profile-field">
              <span className="profile-field-label">Customer</span>
              <span className="profile-field-value" id="prev-customer">
                {customerName}
              </span>
            </div>

            {/* Items table — header row mirrors the JS-rendered final state
                (renderInvoicePreview, cart.html:1338-1345) */}
            <div className="mt-3 mb-2">
              <div className="cart-section-label">Items in this Order</div>
              <div className="cart-table-header">
                <span
                  style={{
                    flexBasis: "42%",
                    flexShrink: 0,
                    color: "var(--text-muted)",
                    fontSize: "0.72rem",
                    fontWeight: 600,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  Product
                </span>
                <span
                  style={{
                    flexBasis: "18%",
                    flexShrink: 0,
                    textAlign: "right",
                    color: "var(--text-muted)",
                    fontSize: "0.72rem",
                    fontWeight: 600,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  Rate
                </span>
                <span
                  style={{
                    flexBasis: "18%",
                    flexShrink: 0,
                    textAlign: "right",
                    color: "var(--text-muted)",
                    fontSize: "0.72rem",
                    fontWeight: 600,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  Qty
                </span>
                <span
                  style={{
                    flexBasis: "22%",
                    flexShrink: 0,
                    textAlign: "right",
                    color: "var(--text-muted)",
                    fontSize: "0.72rem",
                    fontWeight: 600,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  Amount
                </span>
              </div>
              {/* Rows mirror cart.html:1349-1366. Amounts are rupees
                  (lib/cart.ts round2 — item_total equals the legacy inline
                  lineTotal); the rate is ₹/kg. */}
              <div id="prev-items-list">
                {items.map((item) => {
                  const qtyDisplay =
                    item.qty_g >= 1000
                      ? `${(item.qty_g / 1000).toFixed(2)} kg`
                      : `${item.qty_g} g`;
                  const rateDisplay = item.is_free
                    ? "-"
                    : `₹${item.price_per_1000g.toFixed(2)}/kg`;
                  const amtDisplay = item.is_free ? "FREE" : `₹${item.item_total.toFixed(2)}`;
                  return (
                    <div
                      key={item.item_id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        padding: "0.5rem 0.5rem",
                        borderBottom: "1px solid var(--border-color)",
                      }}
                    >
                      <span
                        style={{
                          flexBasis: "42%",
                          flexShrink: 0,
                          color: "var(--text-primary)",
                          fontWeight: 500,
                          fontSize: "0.88rem",
                          paddingRight: "0.5rem",
                          wordBreak: "break-word",
                        }}
                      >
                        {item.name}
                        {item.is_free && (
                          <span
                            style={{
                              color: "var(--success)",
                              fontSize: "0.7rem",
                              fontWeight: 700,
                              marginLeft: "0.35rem",
                            }}
                          >
                            🎁 FREE
                          </span>
                        )}
                      </span>
                      <span
                        style={{
                          flexBasis: "18%",
                          flexShrink: 0,
                          textAlign: "right",
                          color: "var(--text-primary)",
                          fontSize: "0.8rem",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {rateDisplay}
                      </span>
                      <span
                        style={{
                          flexBasis: "18%",
                          flexShrink: 0,
                          textAlign: "right",
                          color: "var(--text-primary)",
                          fontSize: "0.88rem",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {qtyDisplay}
                      </span>
                      <span
                        style={{
                          flexBasis: "22%",
                          flexShrink: 0,
                          textAlign: "right",
                          fontWeight: 600,
                          fontSize: "0.88rem",
                          whiteSpace: "nowrap",
                          color: item.is_free ? "var(--success)" : "var(--accent-light)",
                        }}
                      >
                        {amtDisplay}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <hr />

            {/* Freebie tier box — hidden when absent or not applicable
                (legacy d-none parity, cart.html:1369-1375) */}
            {freebie && freebie.applicable && (
              <div className="cart-freebie-preview-box">
                <i className="bi bi-gift-fill me-2 text-success"></i>
                <span className="text-success">
                  You&apos;ve unlocked <strong>{freebieMultiplier * 50}g</strong> each of{" "}
                  <strong>Curry Leaves</strong> &amp; <strong>Coriander</strong> - FREE! (₹
                  {freebie.paid_total.toFixed(0)} ÷ ₹{freebie.trigger_amount.toFixed(0)} = ×
                  {freebieMultiplier})
                </span>
              </div>
            )}

            {/* Totals (legacy :1376-1377 — both rows render the cart total) */}
            <div className="d-flex justify-content-between mb-2 cart-total-row">
              <span className="text-muted">Subtotal</span>
              <span className="text-primary">₹{total.toFixed(2)}</span>
            </div>
            <div className="d-flex justify-content-between mb-2 cart-total-row">
              <span className="text-muted">Delivery Charges</span>
              <span className="text-success">FREE</span>
            </div>
            <div className="d-flex justify-content-between cart-grand-row">
              <span className="text-bright">Total Payable</span>
              <span className="text-accent">₹{total.toFixed(2)}</span>
            </div>

            {/* Action buttons (cart.html:785-795) */}
            <div className="d-flex gap-2 mt-4">
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setStep("slot")}>
                <i className="bi bi-arrow-left me-1"></i>Change Slot
              </button>
              <button className="btn cart-confirm-btn" style={{ flex: 2 }} onClick={openCheckout}>
                <i className="bi bi-shield-check me-2"></i>Proceed to Payment
              </button>
            </div>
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

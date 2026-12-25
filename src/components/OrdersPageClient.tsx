/**
 * OrdersPageClient — interactive client component for the /orders page.
 *
 * Parity sources:
 * - legacy `user_orders.html` — modals L30-125, JS L363-838 (STATUS_META
 *   L363-382, buildTracker L416-443, parseItemsInvoice L450-462, cancel
 *   flow L470-594, buildOrderCard L605-725, loadUserOrders + empty state
 *   L735-787, items modal L792-829, receipt download L832-838).
 * - DESIGN.md S11 L266-271 + U4 L153-157.
 *
 * Recorded deviations from legacy (decisions 2026-12-24/25):
 * 1. No parallel `/api/users/me` profile fetch (legacy L739-749): the new
 *    API carries no boy_name/boy_phone, so the agent display falls back to
 *    `delivery_boy_id || "Unassigned"`.
 * 2. Cards render in API order (newest first) — legacy's `.reverse()`
 *    (L776) compensated for the old API's oldest-first order; the new
 *    `GET /api/orders` is already newest-first.
 * 3. No Bootstrap JS in the new app: the items + OTP modals are React-state
 *    fixed overlays (house pattern: ShopPageClient inline-style toast L648-
 *    686), keeping the legacy visual structure via Bootstrap inner classes.
 * 4. Zero-orders empty state mirrors legacy L764-771 (user-approved
 *    2026-12-25; DESIGN S11 L270 corrected in the same commit).
 * 5. `created_at` (ISO-8601 UTC) renders in the legacy "%Y-%m-%d %H:%M:%S"
 *    UTC style.
 * 6. "Email Receipt" is a DESIGN S11 L269 addition (user role only) — the
 *    legacy user_orders page has no email button (legacy auto-emailed after
 *    checkout, cart.html L1837-1855); it is styled as a card action button.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { TOAST_DURATION } from "@/constants/shop";

// ── Types (mirror src/app/api/orders/route.ts payloads) ──────────

interface OrderItemPayload {
  item_id: string;
  name: string;
  qty_g: number;
  price_at_order: number;
  is_free: boolean;
}

interface OrderPayload {
  order_id: string;
  user_id: string;
  total_amount: number;
  delivery_slot: string;
  delivery_boy_id: string | null;
  status: string;
  created_at: string;
  items: OrderItemPayload[];
}

interface StatusMeta {
  art: string;
  label: string;
  slotIndex: number;
  badgeStyle: React.CSSProperties;
}

interface InvoiceRow {
  id: string;
  name: string;
  qty: string;
  priceNum: number;
  amount: number;
  isFree: boolean;
}

type OtpStatusType = "info" | "success" | "warning" | "danger";

// ── Constants (legacy user_orders.html L363-388, L609-613) ───────

/* Legacy keeps these as inline style STRINGS (L366 etc.); React requires
   CSSProperties objects — the rendered declarations are identical. */
const STATUS_META: Record<string, StatusMeta> = {
  "Order Placed": {
    art: "🛒",
    label: "Order Placed",
    slotIndex: 0,
    badgeStyle: {
      color: "#9cdcfe",
      background: "rgba(0,122,204,0.15)",
      border: "1px solid rgba(0,122,204,0.3)",
    },
  },
  "Out for Delivery": {
    art: "🛵",
    label: "Out for Delivery",
    slotIndex: 1,
    badgeStyle: {
      color: "#ffc107",
      background: "rgba(255,193,7,0.15)",
      border: "1px solid rgba(255,193,7,0.3)",
    },
  },
  Delivered: {
    art: "✅",
    label: "Delivered",
    /* 3 = past the last real index (2), so i < activeIndex is TRUE for all
       three steps → all three go "done" (legacy L373-375). */
    slotIndex: 3,
    badgeStyle: {
      color: "#28a745",
      background: "rgba(40,167,69,0.15)",
      border: "1px solid rgba(40,167,69,0.3)",
    },
  },
  Cancelled: {
    art: "❌",
    label: "Cancelled",
    slotIndex: -1,
    badgeStyle: {
      color: "#dc3545",
      background: "rgba(220,53,69,0.15)",
      border: "1px solid rgba(220,53,69,0.3)",
    },
  },
};

const TRACKER_STEPS = [
  { icon: "bi-receipt", label: "Order\nPlaced" },
  { icon: "bi-bicycle", label: "Out for\nDelivery" },
  { icon: "bi-house-check", label: "Delivered" },
];

/* Legacy slotColors strings (L609-613) as CSSProperties objects. */
const SLOT_COLORS: Record<string, React.CSSProperties> = {
  Morning: {
    color: "#4EC9B0",
    background: "rgba(78,201,176,0.12)",
    border: "1px solid rgba(78,201,176,0.25)",
  },
  Afternoon: {
    color: "#1F8AD2",
    background: "rgba(0,122,204,0.12)",
    border: "1px solid rgba(0,122,204,0.25)",
  },
  Evening: {
    color: "#CE9178",
    background: "rgba(206,145,120,0.12)",
    border: "1px solid rgba(206,145,120,0.25)",
  },
};

/* Legacy setUserOtpState colour map (L398-403). */
const OTP_STATUS_COLORS: Record<OtpStatusType, string> = {
  info: "var(--text-muted)",
  success: "var(--success)",
  warning: "var(--warning)",
  danger: "var(--danger)",
};

/* Locally-cancelled badge replacement (legacy L542-543). */
const LOCAL_CANCEL_BADGE_STYLE: React.CSSProperties = {
  color: "#dc3545",
  background: "rgba(220,53,69,0.15)",
  border: "1px solid rgba(220,53,69,0.3)",
};

/* Fixed-position modal backdrop (house inline-style pattern; z-index 1055 =
   Bootstrap modal layer). */
const MODAL_BACKDROP_STYLE: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1055,
  background: "rgba(0, 0, 0, 0.5)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
  overflowY: "auto",
};

// ── Helpers ───────────────────────────────────────────────────────

/** Legacy "%Y-%m-%d %H:%M:%S" UTC display style for the ISO created_at. */
function formatUtcTimestamp(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}

/**
 * parseItemsInvoice — legacy L450-462.
 * Sorts free items last, formats qty (kg when >= 1000 g), computes the
 * line amount (free → ₹0.00).
 */
function parseItemsInvoice(items: OrderItemPayload[] | undefined): InvoiceRow[] {
  if (!Array.isArray(items)) return [];
  return [...items]
    .sort((a, b) => Number(a.is_free) - Number(b.is_free))
    .map((it) => {
      const qtyNum = parseInt(String(it.qty_g), 10) || 0;
      const priceNum = parseFloat(String(it.price_at_order)) || 0;
      const isFree = !!it.is_free;
      const qtyLabel =
        qtyNum >= 1000 ? `${(qtyNum / 1000).toFixed(2)} kg` : `${qtyNum} g`;
      const amount = isFree ? 0 : (qtyNum / 1000) * priceNum;
      return {
        id: it.item_id,
        name: it.name || it.item_id,
        qty: qtyLabel,
        priceNum,
        amount,
        isFree,
      };
    });
}

// ── Component ─────────────────────────────────────────────────────

export default function OrdersPageClient({ role }: { role: "user" | "admin" }) {
  const router = useRouter();

  // ── Orders list state ──────────────────────────────────────────
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [loadErrorMessage, setLoadErrorMessage] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderPayload[]>([]);
  /* Orders cancelled in this session — legacy replaces the card in place
     (L532-554) instead of waiting for a refresh. */
  const [locallyCancelled, setLocallyCancelled] = useState<Set<string>>(
    new Set()
  );

  // ── Items modal state ──────────────────────────────────────────
  const [itemsOrderId, setItemsOrderId] = useState<string | null>(null);

  // ── OTP cancel modal state ─────────────────────────────────────
  const [otpOrderId, setOtpOrderId] = useState<string | null>(null);
  const [otpValue, setOtpValue] = useState("");
  const [otpStatus, setOtpStatus] = useState<{
    message: string;
    type: OtpStatusType;
  }>({
    message: "We'll send the OTP to your registered email address.",
    type: "info",
  });
  const [otpError, setOtpError] = useState<string | null>(null);

  // ── Toast state (house pattern: ShopPageClient L69-97) ─────────
  const [toast, setToast] = useState<{ message: string; success: boolean } | null>(
    null
  );
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, success: boolean) => {
    setToast({ message, success });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), TOAST_DURATION);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ── Load orders (legacy loadUserOrders L735-787, minus the profile
  //    fetch; API order = newest first, no .reverse()) ────────────
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const res = await fetch("/api/orders", { method: "GET" });

        if (res.status === 401) {
          if (!cancelled) router.replace("/login/user");
          return;
        }

        const data = await res.json().catch(() => null);
        if (cancelled) return;

        if (
          !res.ok ||
          !data ||
          data.status !== "SUCCESS" ||
          !Array.isArray(data.orders)
        ) {
          setLoadErrorMessage(
            data && typeof data.message === "string" ? data.message : null
          );
          setLoadState("error");
          return;
        }

        setOrders(data.orders as OrderPayload[]);
        setLoadState("ready");
      } catch {
        if (!cancelled) {
          setLoadErrorMessage(null);
          setLoadState("error");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  // ── Esc closes any open modal ──────────────────────────────────
  useEffect(() => {
    if (!itemsOrderId && !otpOrderId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setItemsOrderId(null);
        setOtpOrderId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [itemsOrderId, otpOrderId]);

  // ── Cancel flow (legacy L470-594, verbatim copy strings) ───────

  const initiateCancelOrder = useCallback(async (orderId: string) => {
    setOtpOrderId(orderId);
    setOtpValue("");
    setOtpError(null);
    setOtpStatus({
      message: "Sending OTP to your registered email...",
      type: "info",
    });

    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/cancel/send-otp`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order_id: orderId }),
        }
      );
      const data = await res.json().catch(() => null);

      if (!data || data.status !== "SUCCESS") {
        setOtpStatus({
          message:
            (data && data.message) ||
            "Could not send cancellation OTP. You can try resend OTP.",
          type: "warning",
        });
        return;
      }

      setOtpStatus({ message: `OTP sent to ${data.user_email}.`, type: "success" });
    } catch {
      setOtpStatus({
        message: "Could not send cancellation OTP right now. Please try resend OTP.",
        type: "warning",
      });
    }
  }, []);

  const confirmCancelWithOtp = useCallback(async () => {
    const otp = otpValue.trim();
    if (!otp) {
      setOtpError("Please enter the OTP.");
      return;
    }
    setOtpError(null);

    const orderId = otpOrderId;
    if (!orderId) return;

    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/cancel/verify`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order_id: orderId, otp }),
        }
      );
      const data = await res.json().catch(() => null);

      if (data && data.status === "SUCCESS") {
        setOtpOrderId(null);
        setLocallyCancelled((prev) => new Set(prev).add(orderId));
      } else {
        setOtpError(
          (data && data.message) || "OTP verification failed."
        );
      }
    } catch {
      setOtpError("Network error. Please try again.");
    }
  }, [otpValue, otpOrderId]);

  const resendCancelOtp = useCallback(async () => {
    const orderId = otpOrderId;
    /* Legacy setUserOtpState hides the error element on EVERY call (L395). */
    setOtpError(null);
    if (!orderId) {
      setOtpStatus({
        message: "No pending order found for OTP resend.",
        type: "warning",
      });
      return;
    }

    setOtpStatus({ message: "Resending OTP...", type: "info" });
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/cancel/send-otp`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order_id: orderId }),
        }
      );
      const data = await res.json().catch(() => null);

      if (data && data.status === "SUCCESS") {
        setOtpStatus({ message: `OTP resent to ${data.user_email}.`, type: "success" });
      } else {
        setOtpStatus({
          message: (data && data.message) || "Could not resend OTP.",
          type: "warning",
        });
      }
    } catch {
      setOtpStatus({
        message: "Could not resend OTP right now.",
        type: "warning",
      });
    }
  }, [otpOrderId]);

  // ── Receipt actions ────────────────────────────────────────────

  /* Legacy downloadOrderReceipt L832-838 — server-side PDF download. */
  const downloadOrderReceipt = useCallback((orderId: string) => {
    if (!orderId) return;
    /* Full-page navigation to the API endpoint to trigger the PDF download
       (Content-Disposition) — NOT client-side routing, so window.location
       is correct here (legacy L837 does the same). */
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/api/orders/${encodeURIComponent(orderId)}/receipt`;
  }, []);

  /* Legacy requestReceiptEmail (cart.html L1810-1834) — copy + quiet
     failure treatment; sentTo falls back to "your registered email"
     (the legacy profile-fetch middle term is dropped, deviation #1). */
  const requestReceiptEmail = useCallback(
    async (orderId: string) => {
      try {
        const res = await fetch(
          `/api/orders/${encodeURIComponent(orderId)}/receipt/email`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ order_id: orderId }),
          }
        );
        const data = await res.json().catch(() => null);
        const sentTo = (data && data.user_email) || "your registered email";

        if (data && data.status === "SUCCESS") {
          showToast(`📧 Receipt emailed to ${sentTo}`, true);
        } else {
          /* Silent-ish failure — don't alarm the user, just log it
             (legacy cart.html L1824-1826). */
          console.warn(
            "[requestReceiptEmail] Mailer error:",
            data && data.message
          );
          showToast(
            (data && data.message) ||
              "Could not email receipt - you can still download it.",
            false
          );
        }
      } catch (err) {
        console.error("[requestReceiptEmail] Fetch error:", err);
        showToast(
          "Could not email receipt - you can still download it.",
          false
        );
      }
    },
    [showToast]
  );

  // ── Tracker renderer (legacy buildTracker L416-443) ────────────

  const renderTracker = (activeIndex: number) =>
    TRACKER_STEPS.map((step, i) => {
      let stepClass = "";
      if (i < activeIndex) stepClass = "done";
      else if (i === activeIndex) stepClass = "active";
      /* else: no class = pending */

      /* The terminal "Delivered" dot (index 2) when fully done gets the
         green-glow class (CSS: .tracker-step.done.step-delivered). */
      if (i === 2 && stepClass === "done") {
        stepClass += " step-delivered";
      }

      /* done → bi-check-lg; active/pending → the step's own icon. */
      const iconClass = stepClass.includes("done") ? "bi-check-lg" : step.icon;

      return (
        <div key={step.icon} className={`tracker-step ${stepClass}`.trim()}>
          <div className="tracker-dot">
            <i className={`bi ${iconClass}`} aria-hidden="true"></i>
          </div>
          <div className="tracker-label">
            {step.label.split("\n").map((line, idx) => (
              <span key={idx}>
                {idx > 0 && <br />}
                {line}
              </span>
            ))}
          </div>
        </div>
      );
    });

  // ── Card renderer (legacy buildOrderCard L605-725) ─────────────

  const renderOrderCard = (order: OrderPayload) => {
    const isLocallyCancelled = locallyCancelled.has(order.order_id);
    const meta = STATUS_META[order.status] ?? STATUS_META["Order Placed"];

    /* Locally cancelled in this session → legacy's in-place replacement
       (L532-554): ❌ art, "Cancelled" label/badge, red x-circle tracker. */
    const art = isLocallyCancelled ? "❌" : meta.art;
    const label = isLocallyCancelled ? "Cancelled" : meta.label;
    const badgeStyle = isLocallyCancelled
      ? LOCAL_CANCEL_BADGE_STYLE
      : meta.badgeStyle;

    const slotStyle = SLOT_COLORS[order.delivery_slot] ?? SLOT_COLORS["Evening"];
    const canCancel = order.status === "Order Placed" && !isLocallyCancelled;
    const agentDisplay = order.delivery_boy_id || "Unassigned";

    return (
      <div
        key={order.order_id}
        className="order-track-card fade-in"
        id={`user-card-${order.order_id}`}
      >
        {/* Card Header */}
        <div className="order-track-header">
          <span>
            <strong
              className="text-bright"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              {order.order_id}
            </strong>
            <span
              className="badge ms-2 order-status-badge"
              style={badgeStyle}
            >
              {label}
            </span>
          </span>
          <div className="d-flex gap-2 align-items-center flex-wrap">
            <span className="badge" style={slotStyle}>
              <i className="bi bi-clock me-1" aria-hidden="true"></i>
              {order.delivery_slot}
            </span>
            <span
              style={{
                fontSize: "0.78rem",
                color: "var(--text-muted)",
                fontFamily: "var(--font-mono)",
              }}
            >
              {formatUtcTimestamp(order.created_at)}
            </span>
          </div>
        </div>

        {/* Three-Column Body */}
        <div className="order-track-body">
          {/* LEFT: Status Art */}
          <div className="track-left">
            <span className="status-art">{art}</span>
            <span className="status-label">{label}</span>
          </div>

          {/* MIDDLE: Details + Action Buttons */}
          <div className="track-middle">
            {/* Delivery Agent */}
            <div className="detail-row">
              <i
                className="bi bi-bicycle detail-icon"
                aria-hidden="true"
              ></i>
              <div>
                <div className="detail-label">Delivery Agent</div>
                <div className="detail-value">{agentDisplay}</div>
              </div>
            </div>

            {/* Grand Total */}
            <div className="detail-row">
              <i
                className="bi bi-currency-rupee detail-icon"
                aria-hidden="true"
              ></i>
              <div>
                <div className="detail-label">Grand Total</div>
                <div
                  className="detail-value"
                  style={{
                    fontSize: "1.05rem",
                    fontWeight: 700,
                    color: "var(--success)",
                  }}
                >
                  ₹{order.total_amount.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Action Buttons — flex-row, directly below Grand Total */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "8px",
                marginTop: "14px",
              }}
            >
              {/* View Items */}
              <button
                type="button"
                className="btn btn-sm btn-action"
                style={{
                  background: "var(--bg-elevated)",
                  color: "var(--text-bright)",
                  border: "1px solid var(--border-color)",
                }}
                onClick={() => setItemsOrderId(order.order_id)}
              >
                <i className="bi bi-list-ul me-1" aria-hidden="true"></i>
                View Items
              </button>

              {/* Download Receipt */}
              <button
                type="button"
                className="btn btn-sm btn-action"
                style={{
                  background: "var(--accent)",
                  color: "#fff",
                  border: "none",
                }}
                onClick={() => downloadOrderReceipt(order.order_id)}
              >
                <i className="bi bi-download me-1" aria-hidden="true"></i>
                Receipt
              </button>

              {/* Email Receipt — DESIGN S11 L269, user role only */}
              {role === "user" && (
                <button
                  type="button"
                  className="btn btn-sm btn-action"
                  style={{
                    background: "var(--bg-elevated)",
                    color: "var(--text-bright)",
                    border: "1px solid var(--border-color)",
                  }}
                  onClick={() => requestReceiptEmail(order.order_id)}
                >
                  <i className="bi bi-envelope me-1" aria-hidden="true"></i>
                  Email Receipt
                </button>
              )}

              {/* Cancel — ONLY for "Order Placed" */}
              {canCancel && (
                <button
                  type="button"
                  className="btn btn-sm btn-user-cancel"
                  style={{
                    background: "var(--danger)",
                    color: "#fff",
                    border: "none",
                    borderRadius: "4px",
                    padding: "0.25rem 0.75rem",
                    fontSize: "0.8rem",
                  }}
                  onClick={() => initiateCancelOrder(order.order_id)}
                >
                  <i className="bi bi-x-circle me-1" aria-hidden="true"></i>
                  Cancel Order
                </button>
              )}
            </div>
          </div>

          {/* RIGHT: Vertical Tracker (or the local-cancel replacement) */}
          <div className="track-right">
            {isLocallyCancelled ? (
              <span
                style={{
                  color: "#dc3545",
                  fontSize: "0.8rem",
                  textAlign: "center",
                }}
              >
                <i
                  className="bi bi-x-circle mb-1"
                  style={{ fontSize: "1.4rem" }}
                  aria-hidden="true"
                ></i>
                <br />
                Cancelled
              </span>
            ) : (
              renderTracker(meta.slotIndex)
            )}
          </div>
        </div>

        {/* Footer — kept for CSS spacing; buttons live in .track-middle */}
        <div className="order-track-footer" style={{ display: "none" }}></div>
      </div>
    );
  };

  // ── Items modal data (legacy openUserItemsModal L792-829) ──────
  const itemsOrder = itemsOrderId
    ? orders.find((o) => o.order_id === itemsOrderId)
    : undefined;
  const itemsRows = itemsOrder ? parseItemsInvoice(itemsOrder.items) : [];

  // ── Render ─────────────────────────────────────────────────────

  return (
    <div className="container py-4">
      {/* Page Header */}
      <div className="welcome-banner fade-in mb-4">
        <h2>
          <i
            className="bi bi-box-seam me-2"
            style={{ color: "var(--accent)" }}
            aria-hidden="true"
          ></i>
          My Orders
        </h2>
        <p className="mb-0 text-muted">Track all your past and current orders.</p>
      </div>

      {/* Orders Container */}
      <div id="ordersContainer">
        {loadState === "loading" && (
          <div className="text-center py-5">
            <span className="spinner-sm" aria-hidden="true"></span>
            <span className="text-muted ms-2">Loading your orders…</span>
          </div>
        )}

        {loadState === "error" && (
          <div className="alert alert-danger" role="alert">
            <i
              className="bi bi-exclamation-circle me-2"
              aria-hidden="true"
            ></i>
            Could not load orders. Please refresh.
            {loadErrorMessage && (
              <div className="mt-1" style={{ fontSize: "0.8rem" }}>
                {loadErrorMessage}
              </div>
            )}
          </div>
        )}

        {loadState === "ready" && orders.length === 0 && (
          /* Zero-orders empty state — legacy L764-771 (approved 2026-12-25) */
          <div className="text-center py-5">
            <span style={{ fontSize: "3rem" }}>📦</span>
            <p className="text-muted mt-3">
              You haven&apos;t placed any orders yet.{" "}
              <a href="/shop">Browse products →</a>
            </p>
          </div>
        )}

        {loadState === "ready" && orders.map(renderOrderCard)}
      </div>

      {/* ── View Items modal (legacy userItemsModal L30-56) ─────── */}
      {itemsOrder && itemsOrderId && (
        <div
          style={MODAL_BACKDROP_STYLE}
          onClick={() => setItemsOrderId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="userItemsModalLabel"
            style={{ width: "100%", maxWidth: "800px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="modal-content"
              style={{
                background: "var(--bg-surface)",
                border: "1px solid var(--border-color)",
              }}
            >
              <div
                className="modal-header"
                style={{ borderBottom: "1px solid var(--border-color)" }}
              >
                <h5
                  className="modal-title text-bright"
                  id="userItemsModalLabel"
                >
                  <i
                    className="bi bi-receipt me-2"
                    style={{ color: "var(--accent)" }}
                    aria-hidden="true"
                  ></i>
                  Items - {itemsOrderId}
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Close"
                  onClick={() => setItemsOrderId(null)}
                ></button>
              </div>
              <div className="modal-body">
                <div className="table-responsive">
                  <table className="fp-invoice-table">
                    <thead>
                      <tr>
                        <th style={{ width: "40%", textAlign: "left" }}>
                          Product
                        </th>
                        <th style={{ width: "20%" }}>Rate</th>
                        <th style={{ width: "15%" }}>Qty</th>
                        <th style={{ width: "25%" }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itemsRows.length > 0
                        ? itemsRows.map((it) => (
                            <tr key={it.id}>
                              <td>{it.name}</td>
                              <td
                                className="text-end"
                                style={{
                                  color: "var(--text-muted)",
                                  fontFamily: "var(--font-mono)",
                                }}
                              >
                                {it.isFree ? (
                                  <span className="fp-invoice-badge-free">
                                    FREE
                                  </span>
                                ) : (
                                  `₹${it.priceNum.toFixed(2)}/kg`
                                )}
                              </td>
                              <td
                                className="text-end"
                                style={{ fontFamily: "var(--font-mono)" }}
                              >
                                {it.qty}
                              </td>
                              <td
                                className="text-end"
                                style={{
                                  fontFamily: "var(--font-mono)",
                                  color: it.isFree
                                    ? "var(--success)"
                                    : "var(--text-bright)",
                                }}
                              >
                                {it.isFree
                                  ? "₹0.00"
                                  : `₹${it.amount.toFixed(2)}`}
                              </td>
                            </tr>
                          ))
                        : (
                            <tr>
                              <td
                                colSpan={4}
                                className="text-center text-muted py-3"
                              >
                                No items found.
                              </td>
                            </tr>
                          )}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td
                          colSpan={3}
                          style={{
                            textAlign: "right",
                            color: "var(--text-muted)",
                            fontSize: "0.82rem",
                          }}
                        >
                          Grand Total
                        </td>
                        <td
                          style={{
                            textAlign: "right",
                            color: "var(--accent)",
                            fontWeight: 700,
                            fontFamily: "var(--font-mono)",
                          }}
                        >
                          ₹{itemsOrder.total_amount.toFixed(2)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
              <div
                className="modal-footer"
                style={{ borderTop: "1px solid var(--border-color)" }}
              >
                <button
                  type="button"
                  className="btn btn-sm btn-action"
                  style={{
                    background: "var(--bg-elevated)",
                    color: "var(--text-bright)",
                    border: "1px solid var(--border-color)",
                  }}
                  onClick={() => setItemsOrderId(null)}
                >
                  <i className="bi bi-x me-1" aria-hidden="true"></i>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── OTP cancellation modal (legacy userOtpModal L61-125) ── */}
      {otpOrderId && (
        <div style={MODAL_BACKDROP_STYLE} onClick={() => setOtpOrderId(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="userOtpModalLabel"
            style={{ width: "100%", maxWidth: "420px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="modal-content"
              style={{
                background: "var(--bg-surface)",
                border: "1px solid var(--border-color)",
              }}
            >
              <div
                className="modal-header"
                style={{ borderBottom: "1px solid var(--border-color)" }}
              >
                <h5
                  className="modal-title text-bright"
                  id="userOtpModalLabel"
                >
                  <i
                    className="bi bi-shield-lock me-2"
                    style={{ color: "var(--danger)" }}
                    aria-hidden="true"
                  ></i>
                  Cancel Order
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Close"
                  onClick={() => setOtpOrderId(null)}
                ></button>
              </div>
              <div className="modal-body">
                <div
                  className="p-3 mb-3"
                  style={{
                    background: "rgba(220,53,69,0.08)",
                    borderRadius: "8px",
                    borderLeft: "3px solid var(--danger)",
                  }}
                >
                  <p
                    className="mb-0"
                    style={{
                      fontSize: "0.83rem",
                      color: "var(--text-muted)",
                    }}
                  >
                    <strong style={{ color: "var(--danger)" }}>
                      Cancellation Notice
                    </strong>
                    <br />
                    A cancellation fee of <strong>₹50</strong> will be deducted
                    from your paid amount. The remaining balance will be
                    refunded to your original payment method within{" "}
                    <strong>2-3 working days</strong>. An email confirmation
                    will be sent shortly.
                  </p>
                </div>
                <div>
                  <label
                    className="form-label text-muted"
                    htmlFor="userOtpInput"
                    style={{
                      fontSize: "0.78rem",
                      textTransform: "uppercase",
                      letterSpacing: "0.05em",
                    }}
                  >
                    Enter Cancellation OTP
                  </label>
                  <input
                    id="userOtpInput"
                    type="text"
                    className="form-control"
                    placeholder="0 0 0 0"
                    maxLength={6}
                    value={otpValue}
                    onChange={(e) => setOtpValue(e.target.value)}
                    style={{
                      background: "var(--bg-elevated)",
                      color: "var(--text-bright)",
                      border: "1px solid var(--border-color)",
                      fontFamily: "var(--font-mono)",
                      letterSpacing: "0.2em",
                      fontSize: "1.2rem",
                      textAlign: "center",
                    }}
                  />
                  <div
                    className="mt-1"
                    style={{
                      color: "var(--danger)",
                      fontSize: "0.78rem",
                      display: otpError ? "block" : "none",
                    }}
                  >
                    {otpError ?? "Incorrect OTP. Please try again."}
                  </div>
                  <div
                    className="mt-2"
                    style={{
                      color: OTP_STATUS_COLORS[otpStatus.type],
                      fontSize: "0.78rem",
                    }}
                  >
                    {otpStatus.message}
                  </div>
                </div>
              </div>
              <div
                className="modal-footer"
                style={{ borderTop: "1px solid var(--border-color)" }}
              >
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    background: "var(--bg-elevated)",
                    color: "var(--text-muted)",
                  }}
                  onClick={() => setOtpOrderId(null)}
                >
                  Go Back
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    background: "var(--bg-elevated)",
                    color: "var(--accent)",
                  }}
                  onClick={resendCancelOtp}
                >
                  <i
                    className="bi bi-arrow-repeat me-1"
                    aria-hidden="true"
                  ></i>
                  Resend OTP
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    background: "var(--danger)",
                    color: "#fff",
                    border: "none",
                  }}
                  onClick={confirmCancelWithOtp}
                >
                  <i
                    className="bi bi-x-circle me-1"
                    aria-hidden="true"
                  ></i>
                  Cancel Order
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Toast (house pattern: ShopPageClient L648-686) ──────── */}
      {toast && (
        <div
          id="ordersToast"
          className="toast-show"
          style={{
            position: "fixed",
            bottom: "1.5rem",
            right: "1.5rem",
            zIndex: 9999,
            background: "var(--bg-elevated)",
            border: `1px solid ${
              toast.success ? "var(--success)" : "var(--danger)"
            }`,
            borderRadius: "var(--radius-lg)",
            padding: "0.85rem 1.25rem",
            minWidth: "230px",
            boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
            transform: "translateY(0) scale(1)",
            opacity: 1,
            transition: "all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)",
          }}
        >
          <div className="d-flex align-items-center gap-2">
            <i
              className={
                toast.success
                  ? "bi bi-check-circle-fill"
                  : "bi bi-x-circle-fill"
              }
              style={{
                fontSize: "1.1rem",
                color: toast.success ? "var(--success)" : "var(--danger)",
              }}
              aria-hidden="true"
            ></i>
            <span
              style={{ color: "var(--text-bright)", fontSize: "0.88rem" }}
            >
              {toast.message}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

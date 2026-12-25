/**
 * AdminInventoryClient — interactive client component for the admin
 * inventory page. Legacy parity port (B7, ADR-0007) of
 * legacy-fresh-picks/templates/admin_inventory.html (body :463–572,
 * JS :582–1194): quick-nav strip + shop-style two-column layout
 * (sidebar category filter + card grid) with editable cells that PATCH
 * the EXISTING routes — zero server changes.
 *
 * Receives initial products + free_items from the server component
 * (page.tsx fetches GET /api/admin/inventory server-side; the legacy
 * client-side fetch and its loading spinners are superseded by SSR).
 *
 * Toast position (old D-23 comments fixed): toasts render bottom-RIGHT
 * on desktop — the global #toastContainer rule (vendored
 * public/css/dark-theme.css:413–421, identical to legacy
 * static/dark-theme.css:443–451). The 768px full-width bottom span
 * (legacy :449; DESIGN.md:394's "bottom-left 1rem" describes that
 * MOBILE rule) is ported in inventory.module.css. This page has NO
 * desktop bottom-left toasts.
 *
 * Deviations from legacy (recorded per ADR-0007):
 *  1. PATCH payloads use the Next route keys (price_per_1000g /
 *     validity_days); legacy sent `price` / `validity`, which the Next
 *     routes silently ignore (src/app/api/products/[veg_id]/route.ts).
 *  2. Promo "Trigger" read-only field omitted — legacy read
 *     min_trigger_amt (:943–947), absent from the Next FreeItem schema
 *     / DB; adding it needs server changes (out of scope). Free Qty kept.
 *  3. Quick-nav admin-name span omitted — SessionPayload (src/lib/
 *     session.ts) carries no name; the Logout link keeps ms-auto.
 *  4. Toast icon check normalized: legacy compared type === 'SUCCESS'
 *     (uppercase) while every caller passes lowercase 'success'/'error'
 *     → the success branch was dead and success toasts wrongly got
 *     bi-exclamation-circle (:1168). Port: bi-check-circle for success.
 *  5. Sidebar single active state: legacy load double-highlighted the
 *     static Freebies pill AND the JS-generated All pill (visual bug).
 *     Port defaults to no pill active with both sections visible —
 *     matching the legacy INITIAL render; filtering starts on click.
 *  6. Veg card images use /product_images/ for both veg and promo
 *     (legacy veg used the Flask /static/ prefix; Next precedent:
 *     CartItemRow.tsx:58). onerror 🥬 placeholder kept (:825/:911).
 *  7. Stock bar derives from the last-saved stock in state — the React
 *     equivalent of legacy's imperative updateStockBar (:1122–1142);
 *     inputs stay freely editable until a save succeeds.
 *  8. Legacy onchange (blur/enter) → React onChange per keystroke; the
 *     800ms per-item debounce coalesces to the same save point.
 *  9. Quick-nav Dashboard/Orders links kept as forward links per OQ-2
 *     (no /admin/dashboard or /admin/orders pages exist yet).
 */

"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "@/app/admin/inventory/inventory.module.css";

// ── Types (shape unchanged — page.tsx imports them) ────────────

export interface Product {
  veg_id: string;
  category: string;
  name: string;
  stock_g: number;
  price_per_1000g: number;
  tag: string | null;
  validity_days: number;
}

export interface FreeItem {
  vf_id: string;
  name: string;
  stock_g: number;
  free_qty_g: number;
}

interface AdminInventoryClientProps {
  initialProducts: Product[];
  initialFreeItems: FreeItem[];
  initialError: string | null;
}

// ── Helpers ────────────────────────────────────────────────────

type ItemType = "vegetable" | "promo";

/** Raw input values per item (legacy read them straight from the DOM). */
interface Draft {
  price: string;
  stock: string;
  validity: string;
}

interface Toast {
  id: number;
  message: string;
  type: "success" | "error";
  fading: boolean;
}

/** Legacy catId slug (:646). */
const catIdOf = (cat: string) => cat.toLowerCase().replace(/\s+/g, "-");

/** Legacy stock label, kg/g split at 1000 (:811–813). */
const stockLabel = (g: number) =>
  g >= 1000 ? `${(g / 1000).toFixed(1)} kg` : `${g} g`;

/** Legacy bar percentage (:809 veg /100000, :895 promo /20000). */
const barPct = (stockG: number, maxG: number) =>
  Math.min((stockG / maxG) * 100, 100).toFixed(1);

/** Card image with the legacy onerror 🥬 placeholder (:825/:911). */
function ProductImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <div className={styles["inv-img-placeholder"]}>🥬</div>;
  }
  return (
    <img
      src={src}
      alt={alt}
      className={styles["inv-card-img"]}
      onError={() => setFailed(true)}
    />
  );
}

interface CardProps {
  item: Product | FreeItem;
  draft: Draft;
  saving: boolean;
  flashing: boolean;
  savedStock: number;
  onDraftChange: (itemId: string, field: keyof Draft, value: string) => void;
  onSchedule: (itemId: string, type: ItemType) => void;
  onRefill: (itemId: string, type: ItemType) => void;
  onValidity?: (itemId: string, days: number) => void;
}

/** Legacy buildVegCard (:808–891). */
function VegCard({
  item,
  draft,
  saving,
  flashing,
  savedStock,
  onDraftChange,
  onSchedule,
  onRefill,
  onValidity,
}: CardProps & { item: Product }) {
  const id = item.veg_id;
  const change = (field: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => {
    onDraftChange(id, field, e.target.value);
    onSchedule(id, "vegetable");
  };

  return (
    <div className="col">
      <div className={styles["inv-card-wrap"]}>
        <div
          className={styles["inv-card"]}
          id={`veg-card-${id}`}
          data-id={id}
          data-type="vegetable"
        >
          <div className={styles["inv-card-img-wrap"]}>
            <ProductImage src={`/product_images/${id}.jpeg`} alt={item.name} />
          </div>

          <div className={styles["stock-bar-wrap"]}>
            <div className={styles["stock-bar-label"]}>
              <span>Stock</span>
              <span id={`bar-label-${id}`}>{stockLabel(savedStock)}</span>
            </div>
            <div className={styles["stock-bar-track"]}>
              <div
                className={`${styles["stock-bar-fill"]} ${savedStock < 5000 ? styles["low-stock"] : ""}`}
                id={`bar-fill-${id}`}
                style={{ width: `${barPct(savedStock, 100000)}%` }}
              ></div>
            </div>
          </div>

          <div className={styles["inv-card-body"]}>
            <div className={styles["inv-item-name"]}>{item.name}</div>
            <div className={styles["inv-item-category"]}>{item.category}</div>
            <div className={styles["inv-id-badge"]}>
              {id}
              <span
                className={`${styles["saving-dot"]} ${saving ? "" : "d-none"}`}
                id={`dot-${id}`}
              ></span>
            </div>

            <div className={styles["field-row"]}>
              <label htmlFor={`price-${id}`}>Price</label>
              <input
                type="number"
                className={styles["field-input"]}
                id={`price-${id}`}
                value={draft.price}
                step={0.5}
                min={0.5}
                title="Price per 1 kg (₹)"
                onChange={change("price")}
              />
              <span className={styles["field-unit"]}>₹/kg</span>
            </div>

            <div className={styles["field-row"]}>
              <label htmlFor={`stock-${id}`}>Stock</label>
              <input
                type="number"
                className={styles["field-input"]}
                id={`stock-${id}`}
                value={draft.stock}
                step={100}
                min={0}
                title="Stock in grams"
                onChange={change("stock")}
              />
              <span className={styles["field-unit"]}>g</span>
            </div>

            <div className={styles["field-row"]}>
              <label htmlFor={`validity-${id}`}>Valid.</label>
              <input
                type="number"
                className={styles["field-input"]}
                id={`validity-${id}`}
                value={draft.validity}
                step={1}
                min={1}
                title="Validity in days"
                onChange={change("validity")}
              />
              <span className={styles["field-unit"]}>d</span>
            </div>

            <div className={styles["validity-btns"]} id={`vbtn-group-${id}`}>
              {[3, 5, 7].map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`${styles["validity-btn"]} ${Number(draft.validity) === d ? styles["active"] : ""}`}
                  onClick={() => onValidity?.(id, d)}
                >
                  {d}d
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`${styles["btn-refill"]} ${flashing ? styles["flashing"] : ""}`}
              id={`refill-${id}`}
              onClick={() => onRefill(id, "vegetable")}
            >
              <i className="bi bi-plus-circle me-1"></i>+5 Kg
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Legacy buildPromoCard (:894–964). */
function PromoCard({
  item,
  draft,
  saving,
  flashing,
  savedStock,
  onDraftChange,
  onSchedule,
  onRefill,
}: CardProps & { item: FreeItem }) {
  const id = item.vf_id;
  return (
    <div className="col">
      <div className={styles["inv-card-wrap"]}>
        <span className={styles["promo-badge"]}>FREE</span>
        {/* Legacy quirk kept verbatim: promo cards reuse the veg-card- id prefix (:905). */}
        <div
          className={styles["inv-card"]}
          id={`veg-card-${id}`}
          data-id={id}
          data-type="promo"
        >
          <div className={styles["inv-card-img-wrap"]}>
            <ProductImage src={`/product_images/${id}.jpeg`} alt={item.name} />
          </div>

          <div className={styles["stock-bar-wrap"]}>
            <div className={styles["stock-bar-label"]}>
              <span>Stock</span>
              <span id={`bar-label-${id}`}>{stockLabel(savedStock)}</span>
            </div>
            <div className={styles["stock-bar-track"]}>
              <div
                className={`${styles["stock-bar-fill"]} ${savedStock < 5000 ? styles["low-stock"] : ""}`}
                id={`bar-fill-${id}`}
                style={{ width: `${barPct(savedStock, 20000)}%` }}
              ></div>
            </div>
          </div>

          <div className={styles["inv-card-body"]}>
            <div className={styles["inv-item-name"]}>{item.name}</div>
            <div className={styles["inv-id-badge"]}>
              {id}
              <span
                className={`${styles["saving-dot"]} ${saving ? "" : "d-none"}`}
                id={`dot-${id}`}
              ></span>
            </div>

            <div className={styles["field-row"]}>
              <label htmlFor={`stock-${id}`}>Stock</label>
              <input
                type="number"
                className={styles["field-input"]}
                id={`stock-${id}`}
                value={draft.stock}
                step={100}
                min={0}
                title="Promo stock in grams"
                onChange={(e) => {
                  onDraftChange(id, "stock", e.target.value);
                  onSchedule(id, "promo");
                }}
              />
              <span className={styles["field-unit"]}>g</span>
            </div>

            {/* Trigger field omitted — deviation 2 (min_trigger_amt not in
                the Next FreeItem schema; server changes out of scope). */}

            <div className={styles["field-row"]}>
              <label>Free Qty</label>
              <input
                type="text"
                className={styles["field-input"]}
                value={`${item.free_qty_g}g`}
                readOnly
                title="Quantity given free per qualifying order"
              />
            </div>

            <button
              type="button"
              className={`${styles["btn-refill"]} ${flashing ? styles["flashing"] : ""}`}
              id={`refill-${id}`}
              onClick={() => onRefill(id, "promo")}
            >
              <i className="bi bi-plus-circle me-1"></i>+5 Kg
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────

export default function AdminInventoryClient({
  initialProducts,
  initialFreeItems,
  initialError,
}: AdminInventoryClientProps) {
  // ── Category groups (legacy loadInventoryData :637–642; insertion
  //    order = first appearance, matching Object.entries) ──
  const groups = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const p of initialProducts) {
      const list = map.get(p.category);
      if (list) {
        list.push(p);
      } else {
        map.set(p.category, [p]);
      }
    }
    return map;
  }, [initialProducts]);

  // ── Editable drafts + last-saved stock (deviations 7–8) ──
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => {
    const init: Record<string, Draft> = {};
    for (const p of initialProducts) {
      init[p.veg_id] = {
        price: String(p.price_per_1000g),
        stock: String(p.stock_g),
        validity: String(p.validity_days),
      };
    }
    for (const f of initialFreeItems) {
      init[f.vf_id] = { price: "", stock: String(f.stock_g), validity: "" };
    }
    return init;
  });
  // Mirror of drafts for timer callbacks (legacy read live DOM values).
  const draftsRef = useRef(drafts);

  const [savedStock, setSavedStock] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const p of initialProducts) init[p.veg_id] = p.stock_g;
    for (const f of initialFreeItems) init[f.vf_id] = f.stock_g;
    return init;
  });

  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [refillFlash, setRefillFlash] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  // Deviation 5: null = initial load (no pill active, both sections
  // visible, matching the legacy render before the first click).
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // pageTimestamp is filled client-only via ref (legacy :599–600): a
  // synchronous setState in an effect body violates the
  // react-hooks/set-state-in-effect rule; the imperative textContent
  // update mirrors legacy exactly and avoids an SSR hydration mismatch.
  const timestampRef = useRef<HTMLSpanElement>(null);

  const debounceTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const allTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const toastSeq = useRef(0);

  // Clear every debounce/flash/toast timer on unmount.
  useEffect(() => {
    const debounces = debounceTimers.current;
    const timers = allTimers.current;
    return () => {
      for (const t of Object.values(debounces)) clearTimeout(t);
      for (const t of timers) clearTimeout(t);
    };
  }, []);

  // pageTimestamp is client-only (legacy :599–600) — avoids SSR mismatch.
  useEffect(() => {
    if (timestampRef.current) {
      timestampRef.current.textContent =
        "Loaded: " + new Date().toLocaleTimeString();
    }
  }, []);

  // ── UI helpers ──────────────────────────────────────────────

  const updateDraft = (itemId: string, field: keyof Draft, value: string) => {
    const next: Record<string, Draft> = {
      ...draftsRef.current,
      [itemId]: { ...draftsRef.current[itemId], [field]: value },
    };
    draftsRef.current = next;
    setDrafts(next);
  };

  /** legacy showDot (:1150–1153) — toggles the literal d-none hook. */
  const showDot = (itemId: string, visible: boolean) => {
    setSaving((s) => {
      const next = { ...s };
      if (visible) {
        next[itemId] = true;
      } else {
        delete next[itemId];
      }
      return next;
    });
  };

  /** legacy showToast (:1162–1178) — 3s, then 0.3s fade, then remove.
   *  Deviation 4: icon check normalized to lowercase 'success'. */
  const showToast = (message: string, type: Toast["type"]) => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t, { id, message, type, fading: false }]);
    const fadeTimer = setTimeout(() => {
      setToasts((t) =>
        t.map((x) => (x.id === id ? { ...x, fading: true } : x))
      );
      const removeTimer = setTimeout(
        () => setToasts((t) => t.filter((x) => x.id !== id)),
        300
      );
      allTimers.current.push(removeTimer);
    }, 3000);
    allTimers.current.push(fadeTimer);
  };

  /** legacy postUpdate (:992–1033) — deviation 1: Next payload keys. */
  const postUpdate = async (itemId: string, type: ItemType) => {
    const draft = draftsRef.current[itemId];
    if (!draft) return;

    const stockVal = parseInt(draft.stock, 10) || 0;
    let endpoint: string;
    let payload: Record<string, unknown>;

    if (type === "vegetable") {
      const priceVal = parseFloat(draft.price) || 0;
      const validityVal = parseInt(draft.validity, 10) || 1;
      endpoint = `/api/products/${encodeURIComponent(itemId)}`;
      payload = {
        stock_g: stockVal,
        price_per_1000g: priceVal,
        validity_days: validityVal,
      };
    } else {
      endpoint = `/api/promo-items/${encodeURIComponent(itemId)}`;
      payload = { stock_g: stockVal };
    }

    try {
      const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        // Legacy updateStockBar (:1022) — state-driven equivalent (dev. 7).
        setSavedStock((s) => ({ ...s, [itemId]: stockVal }));
        showToast(`${itemId} saved ✓`, "success");
      } else {
        showToast(`Error: ${data.message}`, "error");
      }
    } catch (err) {
      console.error("postUpdate error:", err);
      showToast("Save failed - check server", "error");
    } finally {
      showDot(itemId, false);
    }
  };

  /** legacy scheduleUpdate (:974–982) — 800ms per-item debounce. */
  const scheduleUpdate = (itemId: string, type: ItemType) => {
    if (debounceTimers.current[itemId]) {
      clearTimeout(debounceTimers.current[itemId]);
    }
    showDot(itemId, true);
    debounceTimers.current[itemId] = setTimeout(() => {
      void postUpdate(itemId, type);
    }, 800);
  };

  /** legacy doRefill (:1041–1097) — instant +5000g, bypasses debounce. */
  const doRefill = async (itemId: string, type: ItemType) => {
    const draft = draftsRef.current[itemId];
    if (!draft) return; // legacy: if (!stockInput) return

    const currentStock = parseInt(draft.stock, 10) || 0;
    const newStock = currentStock + 5000;
    updateDraft(itemId, "stock", String(newStock));

    // Transient 600ms accent highlight (legacy :1050–1058 inline styles).
    setRefillFlash((f) => ({ ...f, [itemId]: true }));
    const flashTimer = setTimeout(() => {
      setRefillFlash((f) => {
        const next = { ...f };
        delete next[itemId];
        return next;
      });
    }, 600);
    allTimers.current.push(flashTimer);

    showDot(itemId, true);
    if (debounceTimers.current[itemId]) {
      clearTimeout(debounceTimers.current[itemId]);
    }

    let endpoint: string;
    let payload: Record<string, unknown>;

    if (type === "vegetable") {
      const priceVal = parseFloat(draft.price) || 0;
      const validityVal = parseInt(draft.validity, 10) || 1;
      endpoint = `/api/products/${encodeURIComponent(itemId)}`;
      payload = {
        stock_g: newStock,
        price_per_1000g: priceVal,
        validity_days: validityVal,
      };
    } else {
      endpoint = `/api/promo-items/${encodeURIComponent(itemId)}`;
      payload = { stock_g: newStock };
    }

    try {
      const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (data.status === "SUCCESS") {
        setSavedStock((s) => ({ ...s, [itemId]: newStock }));
        showToast(`+5 Kg added to ${itemId} ✓`, "success");
      } else {
        showToast(`Refill error: ${data.message}`, "error");
      }
    } catch (err) {
      console.error("doRefill error:", err);
      showToast("Refill failed - check server", "error");
    } finally {
      showDot(itemId, false);
    }
  };

  /** legacy setValidity (:1104–1115) — quick-select 3/5/7 days. */
  const setValidity = (itemId: string, days: number) => {
    updateDraft(itemId, "validity", String(days));
    scheduleUpdate(itemId, "vegetable");
  };

  /** legacy toggleInvCat (:1186–1194) — all sections start expanded. */
  const toggleCat = (catId: string) => {
    setCollapsed((c) => ({ ...c, [catId]: !c[catId] }));
  };

  // ── Derived filter state (replaces legacy invFilterCat :768–793) ──

  const vegVisible = activeCat !== "__promo__";
  const promoVisible = activeCat === null || activeCat === "__promo__";
  const sectionVisible = (cid: string): boolean => {
    if (activeCat === null) return true; // initial: no filter applied yet
    if (activeCat === "__promo__") return false;
    return activeCat === "all" || activeCat === cid;
  };

  // legacy invSidebarSearch (:799–805) — filters pills by name only.
  const searchFilter = searchQuery.toLowerCase().trim();
  const pillVisible = (name: string) =>
    !searchFilter || name.toLowerCase().includes(searchFilter);

  const loadFailed = initialError !== null;
  const totalVeg = initialProducts.length;

  // ── Render ──────────────────────────────────────────────────

  return (
    <div className={`container-fluid px-4 fade-in ${styles["inv-root"]}`}>
      {/* ── Admin quick-nav strip (legacy :466–495) ── */}
      <div
        className={`d-flex align-items-center gap-2 pt-3 pb-2 border-bottom mb-3 ${styles["inv-quick-nav"]}`}
      >
        <Link
          href="/admin/dashboard"
          className={`btn btn-sm ${styles["inv-quick-link"]}`}
        >
          <i className="bi bi-speedometer2 me-1"></i>Dashboard
        </Link>

        <Link
          href="/admin/orders"
          className={`btn btn-sm ${styles["inv-quick-link"]}`}
        >
          <i className="bi bi-list-check me-1"></i>Orders
        </Link>

        {/* Active page indicator */}
        <span className={`btn btn-sm disabled ${styles["inv-quick-active"]}`}>
          <i className="bi bi-boxes me-1"></i>Inventory
        </span>

        {/* Admin-name span omitted — deviation 3 (no name in SessionPayload). */}

        <Link
          href="/logout"
          id="invLogoutLink"
          className={`nav-link ms-auto ${styles["inv-logout-link"]}`}
        >
          <i className="bi bi-box-arrow-right me-1"></i>Logout
        </Link>
      </div>

      {/* ── Page title row (legacy :498–508) ── */}
      <div className="d-flex align-items-center justify-content-between mb-4 flex-wrap gap-2">
        <div>
          <h4 className="mb-0">
            <i className="bi bi-boxes me-2 text-accent"></i>
            Inventory Manager
          </h4>
          <p className={`text-muted mb-0 ${styles["inv-page-subtitle"]}`}>
            Edit stock, prices, and validity - changes sync instantly.
          </p>
        </div>
        <span
          className={`text-muted ${styles["inv-page-timestamp"]}`}
          id="pageTimestamp"
          ref={timestampRef}
        />
      </div>

      <div className={styles["inv-layout"]}>
        {/* ── LEFT SIDEBAR (legacy :513–529) ── */}
        <aside className={styles["inv-sidebar"]}>
          <div className={styles["inv-sidebar-search-wrap"]}>
            <i
              className={`bi bi-search ${styles["inv-sidebar-search-icon"]}`}
            ></i>
            <input
              type="text"
              className={styles["inv-sidebar-search"]}
              id="invSidebarSearch"
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className={styles["inv-sidebar-label"]}>Categories</div>
          <div id="invSidebarCats">
            {/* Legacy built these pills only when vegetables existed
                (buildSidebarCats called in the non-empty branch, :683). */}
            {totalVeg > 0 && (
              <>
                {pillVisible("All") && (
                  <button
                    type="button"
                    className={`${styles["inv-sidebar-cat"]} ${activeCat === "all" ? styles["active"] : ""}`}
                    onClick={() => setActiveCat("all")}
                  >
                    <i
                      className={`bi bi-grid-fill ${styles["inv-scat-icon"]}`}
                    ></i>
                    <span className={styles["inv-scat-name"]}>All</span>
                    <span className={styles["inv-scat-count"]}>
                      {totalVeg}
                    </span>
                  </button>
                )}
                {[...groups.entries()].map(([cat, items]) => {
                  if (!pillVisible(cat)) return null;
                  const cid = catIdOf(cat);
                  return (
                    <button
                      key={cid}
                      type="button"
                      className={`${styles["inv-sidebar-cat"]} ${activeCat === cid ? styles["active"] : ""}`}
                      onClick={() => setActiveCat(cid)}
                    >
                      <i className={`bi bi-tag ${styles["inv-scat-icon"]}`}></i>
                      <span className={styles["inv-scat-name"]}>{cat}</span>
                      <span className={styles["inv-scat-count"]}>
                        {items.length}
                      </span>
                    </button>
                  );
                })}
              </>
            )}
          </div>
          <hr className={styles["inv-sidebar-divider"]} />
          {pillVisible("Freebies") && (
            <button
              type="button"
              className={`${styles["inv-sidebar-cat"]} ${activeCat === "__promo__" ? styles["active"] : ""}`}
              onClick={() => setActiveCat("__promo__")}
            >
              <i className={`bi bi-gift ${styles["inv-scat-icon"]}`}></i>
              <span className={styles["inv-scat-name"]}>Freebies</span>
            </button>
          )}
        </aside>

        {/* ── MAIN CONTENT (legacy :532–563) ── */}
        <div className={styles["inv-main"]}>
          {/* Section A: Vegetables */}
          <div className="section-header">
            <i className="bi bi-basket3 text-accent"></i>
            <h5>Vegetables</h5>
            <span className="count-pill" id="veg-count">
              {loadFailed ? "!" : totalVeg}
            </span>
          </div>

          <div
            id="vegContainer"
            style={{ display: vegVisible ? "" : "none" }}
          >
            {loadFailed ? (
              <div
                className={`empty-state mb-5 ${styles["inv-load-error"]}`}
              >
                <i className="bi bi-exclamation-triangle"></i> Data Load
                Failed - could not reach inventory API.
              </div>
            ) : totalVeg === 0 ? (
              <div className="empty-state mb-5">
                <i className="bi bi-inbox"></i> No vegetables found in
                inventory.
              </div>
            ) : (
              [...groups.entries()].map(([cat, items]) => {
                const cid = catIdOf(cat);
                const expanded = !collapsed[cid];
                return (
                  <div
                    key={cid}
                    className={styles["inv-cat-section"]}
                    data-cat={cid}
                    style={{
                      display: sectionVisible(cid) ? "" : "none",
                    }}
                  >
                    <button
                      type="button"
                      className={styles["inv-cat-header"]}
                      id={`inv-hdr-${cid}`}
                      aria-expanded={expanded}
                      aria-controls={`inv-wrap-${cid}`}
                      onClick={() => toggleCat(cid)}
                    >
                      {/* Legacy category tag SVG (:656–665) */}
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={styles["inv-cat-tag-icon"]}
                      >
                        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                        <line x1="7" y1="7" x2="7.01" y2="7" />
                      </svg>

                      <span className={styles["inv-cat-title"]}>{cat}</span>

                      <span className={styles["inv-cat-count"]}>
                        {items.length}
                      </span>

                      <i
                        className={`bi bi-chevron-down ${styles["inv-cat-chevron"]} ${expanded ? styles["open"] : ""}`}
                      ></i>
                    </button>

                    <div
                      className={`${styles["inv-cat-wrap"]} ${expanded ? styles["expanded"] : ""}`}
                      id={`inv-wrap-${cid}`}
                    >
                      <div className="row row-cols-2 row-cols-md-3 row-cols-lg-4 row-cols-xl-5 g-3">
                        {items.map((p) => (
                          <VegCard
                            key={p.veg_id}
                            item={p}
                            draft={drafts[p.veg_id]}
                            saving={saving[p.veg_id] === true}
                            flashing={refillFlash[p.veg_id] === true}
                            savedStock={savedStock[p.veg_id] ?? p.stock_g}
                            onDraftChange={updateDraft}
                            onSchedule={scheduleUpdate}
                            onRefill={(id, type) => {
                              void doRefill(id, type);
                            }}
                            onValidity={setValidity}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Section B: Promotional Freebies */}
          <div
            className="section-header"
            id="promoSectionHeader"
            style={{ display: promoVisible ? "" : "none" }}
          >
            <i className="bi bi-gift text-accent"></i>
            <h5>Promotional Freebies</h5>
            <span className="count-pill" id="promo-count">
              {loadFailed ? "!" : initialFreeItems.length}
            </span>
            <span className="section-note">
              Stock updates only - trigger &amp; qty set by business team
            </span>
          </div>

          <div
            id="promoContainer"
            className="row row-cols-2 row-cols-md-3 row-cols-lg-4 g-3 mb-5"
            style={{ display: promoVisible ? "" : "none" }}
          >
            {loadFailed ? (
              <div className="col">
                <div
                  className={`empty-state mb-5 ${styles["inv-load-error"]}`}
                >
                  <i className="bi bi-exclamation-triangle"></i> Data Load
                  Failed - could not reach inventory API.
                </div>
              </div>
            ) : initialFreeItems.length === 0 ? (
              <div className="col">
                <div className="empty-state mb-5">
                  <i className="bi bi-inbox"></i> No promotional freebie items
                  found.
                </div>
              </div>
            ) : (
              initialFreeItems.map((f) => (
                <PromoCard
                  key={f.vf_id}
                  item={f}
                  draft={drafts[f.vf_id]}
                  saving={saving[f.vf_id] === true}
                  flashing={refillFlash[f.vf_id] === true}
                  savedStock={savedStock[f.vf_id] ?? f.stock_g}
                  onDraftChange={updateDraft}
                  onSchedule={scheduleUpdate}
                  onRefill={(id, type) => {
                    void doRefill(id, type);
                  }}
                />
              ))
            )}
          </div>
        </div>
        {/* END .inv-main */}
      </div>
      {/* END .inv-layout */}

      {/* Toast container — desktop bottom-right via the global rule;
          768px bottom span via inventory.module.css (see header). */}
      <div id="toastContainer">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`${styles["fp-toast"]} ${styles[t.type]} ${t.fading ? styles["fading"] : ""}`}
          >
            {/* Deviation 4: legacy's uppercase 'SUCCESS' check made the
                success icon branch dead; normalized here. */}
            <i
              className={`bi ${t.type === "success" ? "bi-check-circle" : "bi-exclamation-circle"}`}
            ></i>{" "}
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}

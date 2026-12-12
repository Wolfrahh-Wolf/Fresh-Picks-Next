/**
 * ShopPageClient — interactive client component for the shop page.
 *
 * Receives initial products + cartTotal from the server component,
 * then manages all client-side state (cart total, quantity selection,
 * progress bar, search/filter, toast notifications, add-to-cart).
 *
 * Matches DESIGN S9 legacy shop.html behaviour 1:1.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MIN_ORDER_AMOUNT,
  QUICK_QTIES,
  LOW_STOCK_THRESHOLD,
  TOAST_DURATION,
  TAG_COLORS,
  CUSTOM_QTY_MIN,
  CUSTOM_QTY_STEP,
} from "@/constants/shop";

// ── Types ───────────────────────────────────────────────────────

export interface Product {
  veg_id: string;
  category: string;
  name: string;
  stock_g: number;
  price_per_1000g: number;
  tag: string | null;
  validity_days: number;
}

// ── Category icons (Bootstrap icons matching legacy) ────────────

const CAT_ICONS: Record<string, string> = {
  Allium: "bi-circle",
  Leafy: "bi-leaf",
  Root: "bi-tree",
  Brassica: "bi-flower2",
  Cucurbit: "bi-egg",
  "Fruit-Veg": "bi-apple",
  Legume: "bi-grid-1x2",
  Stem: "bi-subtract",
  Fungus: "bi-asterisk",
};

// ── Component ───────────────────────────────────────────────────

interface ShopPageClientProps {
  initialProducts: Product[];
  initialCartTotal: number;
}

export default function ShopPageClient({
  initialProducts,
  initialCartTotal,
}: ShopPageClientProps) {
  // ── State ─────────────────────────────────────────────────────

  const [products] = useState<Product[]>(initialProducts);
  const [cartTotal, setCartTotal] = useState<number>(initialCartTotal);
  const [cartItemsMap, setCartItemsMap] = useState<Record<string, { qty_g: number; price: number }>>({});
  const [activeCategory, setActiveCategory] = useState<string>("");
  const [searchText, setSearchText] = useState<string>("");
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ message: string; success: boolean } | null>(null);

  // Refs to avoid re-renders for qty selections (per-product)
  const qtyRef = useRef<Record<string, number>>({});
  const customQtyRef = useRef<Record<string, string>>({});

  // Initialize default qty (500g) for all in-stock products
  useEffect(() => {
    products.forEach((p) => {
      if (p.stock_g > 0 && !qtyRef.current[p.veg_id]) {
        qtyRef.current[p.veg_id] = 500;
      }
    });
  }, [products]);

  // ── Toast ─────────────────────────────────────────────────────

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, isSuccess: boolean) => {
    setToast({ message, success: isSuccess });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), TOAST_DURATION);
  }, []);

  // Cleanup toast timer
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ── Category sidebar pills ────────────────────────────────────

  const categories = (() => {
    const counts: Record<string, number> = {};
    products.forEach((p) => {
      const cat = p.category || "Other";
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return Object.keys(counts).sort();
  })();

  // ── Filtered products ─────────────────────────────────────────

  const filteredProducts = (() => {
    const search = searchText.toLowerCase().trim();
    return products.filter((p) => {
      const matchSearch =
        !search ||
        p.name.toLowerCase().includes(search) ||
        (p.tag || "").toLowerCase().includes(search) ||
        (p.category || "").toLowerCase().includes(search);
      const matchCat = !activeCategory || p.category === activeCategory;
      return matchSearch && matchCat;
    });
  })();

  // ── Group by category ─────────────────────────────────────────

  const groupedProducts = (() => {
    const groups: Record<string, Product[]> = {};
    filteredProducts.forEach((p) => {
      const cat = p.category || "Other";
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(p);
    });
    return groups;
  })();

  // ── Progress bar logic ────────────────────────────────────────

  const progressBar = (() => {
    const pct = Math.min((cartTotal / MIN_ORDER_AMOUNT) * 100, 100);
    if (cartTotal <= 0) {
      return { width: 0, color: "var(--border-color)", label: `₹0 / ₹${MIN_ORDER_AMOUNT}` };
    }
    if (cartTotal < 75) {
      return {
        width: pct,
        color: "var(--danger)",
        label: `₹${cartTotal.toFixed(2)} / ₹${MIN_ORDER_AMOUNT} needed`,
      };
    }
    if (cartTotal < MIN_ORDER_AMOUNT) {
      return {
        width: pct,
        color: "var(--accent)",
        label: `Almost there! ₹${cartTotal.toFixed(2)} / ₹${MIN_ORDER_AMOUNT}`,
      };
    }
    return {
      width: pct,
      color: "var(--success)",
      label: `✓ Ready to checkout - ₹${cartTotal.toFixed(2)}`,
    };
  })();

  // ── Handlers ──────────────────────────────────────────────────

  const handleSelectQty = useCallback(
    (vegId: string, grams: number, el: HTMLButtonElement) => {
      qtyRef.current[vegId] = grams;
      customQtyRef.current[vegId] = "";
      // Update active state on qty buttons
      const container = el.closest(".d-flex.gap-1.mb-2");
      if (container) {
        container.querySelectorAll(".qty-btn").forEach((btn) => btn.classList.remove("active"));
      }
      el.classList.add("active");
    },
    []
  );

  const handleCustomInput = useCallback((vegId: string, value: string) => {
    customQtyRef.current[vegId] = value;
    const grams = parseInt(value) || 0;
    qtyRef.current[vegId] = grams;
    // Deselect quick buttons for this product
    document.querySelectorAll(`.qty-btn[data-id="${vegId}"]`).forEach((btn) => {
      btn.classList.remove("active");
    });
  }, []);

  const handleAddToCart = useCallback(
    async (vegId: string, pricePer1000g: number) => {
      const grams = qtyRef.current[vegId] || 500;

      if (grams <= 0) {
        showToast("⚠ Please select a quantity first!", false);
        return;
      }
      if (grams % 50 !== 0) {
        showToast("⚠ Quantity must be a multiple of 50g", false);
        return;
      }

      const btn = document.getElementById(`addBtn-${vegId}`) as HTMLButtonElement | null;
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>Adding…';
      }

      try {
        const resp = await fetch("/api/cart/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ veg_id: vegId, qty_g: grams }),
        });
        const result = await resp.json();

        if (result.status === "SUCCESS") {
          // Remove old contribution if item was already in cart
          const old = cartItemsMap[vegId];
          if (old) {
            setCartTotal((prev) => prev - (old.qty_g / 1000) * old.price);
          }
          setCartItemsMap((prev) => ({ ...prev, [vegId]: { qty_g: grams, price: pricePer1000g } }));
          setCartTotal((prev) => prev + (grams / 1000) * pricePer1000g);
          showToast(`✓ Added ${grams}g to cart!`, true);
        } else {
          showToast(`✗ ${result.message || "Failed to add item."}`, false);
        }
      } catch {
        showToast("✗ Server error. Please try again.", false);
      }

      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="bi bi-cart-plus me-1"></i>Add to Cart';
      }
    },
    [cartItemsMap, showToast]
  );

  const handleCategoryClick = useCallback((cat: string) => {
    setActiveCategory(cat);
  }, []);

  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchText(e.target.value);
  }, []);

  const handleClearFilters = useCallback(() => {
    setSearchText("");
    setActiveCategory("");
  }, []);

  const handleToggleCategory = (cat: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  // ── Render ────────────────────────────────────────────────────

  const hasFilter = activeCategory || searchText.trim().length > 0;

  return (
    <div className="container-xl px-3 px-md-4 py-4">
      {/* ── Page Header ────────────────────────────────────────── */}
      <div className="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-2">
        <div>
          <h4 className="mb-0 text-bright">
            <i className="bi bi-basket me-2" style={{ color: "var(--accent)" }}></i>
            Fresh Vegetables
          </h4>
          <p className="text-muted mb-0" style={{ fontSize: "0.82rem" }}>
            Farm-fresh produce, delivered to your door.
          </p>
        </div>
        <a href="/cart" className="btn btn-primary d-flex align-items-center gap-2">
          <i className="bi bi-cart3"></i>View Cart
          {cartTotal > 0 && (
            <span
              className="badge bg-light text-dark"
              style={{ fontSize: "0.72rem" }}
            >
              ₹{Math.round(cartTotal)}
            </span>
          )}
        </a>
      </div>

      {/* ── Cart Progress Bar ──────────────────────────────────── */}
      <div id="progressSection">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            <i className="bi bi-info-circle me-1"></i>
            Minimum order: <strong className="text-bright">₹{MIN_ORDER_AMOUNT}</strong>
          </span>
          <span
            id="progressLabel"
            style={{ fontSize: "0.82rem", fontWeight: 600 }}
          >
            {progressBar.label}
          </span>
        </div>
        <div
          className="progress"
          style={{ height: "7px", background: "var(--bg-elevated)", borderRadius: "4px" }}
        >
          <div
            id="cartProgressBar"
            className="progress-bar"
            role="progressbar"
            style={{
              width: `${progressBar.width}%`,
              transition: "width 0.4s ease, background-color 0.4s ease",
              backgroundColor: progressBar.color,
            }}
            aria-valuenow={progressBar.width}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            {/* screen-reader only */}
            <span className="visually-hidden">{progressBar.width.toFixed(1)}%</span>
          </div>
        </div>
      </div>

      {/* ── Two-column layout ──────────────────────────────────── */}
      <div className="row g-4">
        {/* ── Sidebar ──────────────────────────────────────────── */}
        <div className="col-12 col-lg-2">
          <div id="shopSidebar">
            {/* Search input */}
            <div className="input-group mb-3">
              <span className="input-group-text">
                <i className="bi bi-search" style={{ fontSize: "0.85rem" }}></i>
              </span>
              <input
                type="text"
                className="form-control"
                id="searchInput"
                placeholder="Search…"
                value={searchText}
                onChange={handleSearchChange}
                style={{ fontSize: "0.85rem" }}
              />
            </div>

            {/* Category heading */}
            <p
              style={{
                fontSize: "0.7rem",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                color: "var(--text-muted)",
                marginBottom: "0.5rem",
                paddingLeft: "0.2rem",
              }}
            >
              Categories
            </p>

            {/* Category pills */}
            <div id="categoryList">
              {/* "All" pill */}
              <button
                className={`category-pill mb-1${!activeCategory ? " active" : ""}`}
                onClick={() => handleCategoryClick("")}
              >
                <i className="bi bi-grid me-2" style={{ fontSize: "0.82rem", verticalAlign: "middle" }}></i>
                All
                <span className="cat-count">{products.length}</span>
              </button>

              {/* Category pills */}
              {categories.map((cat) => (
                <button
                  key={cat}
                  className={`category-pill mb-1${activeCategory === cat ? " active" : ""}`}
                  onClick={() => handleCategoryClick(cat)}
                >
                  <i
                    className={`bi ${CAT_ICONS[cat] || "bi-tag"} me-2`}
                    style={{ fontSize: "0.82rem", verticalAlign: "middle" }}
                  ></i>
                  {cat}
                  <span className="cat-count">{groupedProducts[cat]?.length || 0}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ── Product area ─────────────────────────────────────── */}
        <div className="col-12 col-lg-10">
          {/* Result count + clear-filters button */}
          <div className="d-flex justify-content-between align-items-center mb-3">
            <span id="resultCount" style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              {filteredProducts.length} product{filteredProducts.length !== 1 ? "s" : ""} found
            </span>
            {hasFilter && (
              <button
                id="clearFiltersBtn"
                onClick={handleClearFilters}
                className="btn btn-sm"
                style={{
                  fontSize: "0.78rem",
                  color: "var(--text-muted)",
                  background: "transparent",
                  border: "1px solid var(--border-color)",
                }}
              >
                <i className="bi bi-x-circle me-1"></i>Clear filters
              </button>
            )}
          </div>

          {/* Error banner (should not appear — server component handles fetch) */}
          <div id="errorState" className="d-none">
            <div className="alert alert-danger">
              <i className="bi bi-exclamation-triangle-fill me-2"></i>
              <strong>Could not load products.</strong>
              <span id="errorMsg"></span>
            </div>
          </div>

          {/* Product grid */}
          {filteredProducts.length === 0 ? (
            <div id="emptySearch" className="text-center py-5">
              <div style={{ fontSize: "3.5rem" }}>🥦</div>
              <p className="text-muted mt-2 mb-3">No vegetables match your search.</p>
              <button
                onClick={handleClearFilters}
                className="btn btn-sm"
                style={{
                  border: "1px solid var(--border-color)",
                  color: "var(--text-primary)",
                  background: "transparent",
                }}
              >
                Clear Filters
              </button>
            </div>
          ) : (
            <div id="productGrid">
              {Object.entries(groupedProducts).map(([catName, catProducts]) => {
                const sectionId = `cat-section-${catName.replace(/\s+/g, "-").toLowerCase()}`;
                const gridId = `cat-grid-${catName.replace(/\s+/g, "-").toLowerCase()}`;
                const isExpanded = expandedCategories.has(catName);

                return (
                  <div key={catName} className="cat-section mb-1">
                    {/* Category header */}
                    {/* @ts-expect-error React 19 JSX.Element[] inference with preserve JSX mode */}
                    <div
                      className="cat-section-header"
                      id={sectionId}
                      role="button"
                      tabIndex={0}
                      aria-expanded={String(isExpanded)}
                      aria-controls={gridId}
                      onClick={() => handleToggleCategory(catName)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleToggleCategory(catName);
                        }
                      }}
                    >
                      <i
                        className="bi bi-tags me-2"
                        style={{ width: "15px", height: "15px", color: "var(--accent)", flexShrink: 0, fontSize: "0.95rem" }}
                      ></i>
                      <span className="cat-section-title">{catName}</span>
                      <span className="cat-section-count">{catProducts.length}</span>
                      <i className={`bi bi-chevron-down cat-chevron${isExpanded ? " open" : ""}`}></i>
                    </div>

                    {/* Grid wrapper */}
                    <div
                      id={gridId}
                      className={`cat-grid-wrap${isExpanded ? " expanded" : ""}`}
                    >
                      <div className="row row-cols-1 row-cols-sm-2 row-cols-md-2 row-cols-xl-3 row-cols-xxl-4 g-3">
                        {catProducts.map((p) => {
                          const isOOS = p.stock_g === 0;
                          const isLowStock = !isOOS && p.stock_g < LOW_STOCK_THRESHOLD;
                          const stockDisplay = p.stock_g >= 1000
                            ? `${(p.stock_g / 1000).toFixed(1)} kg`
                            : `${p.stock_g} g`;
                          const pricePer50 = ((p.price_per_1000g / 1000) * 50).toFixed(2);
                          const tagColor = TAG_COLORS[p.tag || ""] || "var(--accent)";
                          const imgSrc = `/product_images/${p.veg_id}.jpeg`;

                          // Default qty pre-selected (500g) — set in component-level useEffect

                          return (
                            <div className="col" key={p.veg_id}>
                              <div
                                className={`veg-card${isOOS ? " opacity-50" : ""}`}
                                id={`card-${p.veg_id}`}
                              >
                                {/* Image container */}
                                <div className="card-img-wrap">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={imgSrc}
                                    alt={p.name}
                                    onError={(e) => {
                                      (e.target as HTMLImageElement).onerror = null;
                                      (e.target as HTMLImageElement).style.display = "none";
                                      const parent = (e.target as HTMLImageElement).parentNode as HTMLElement | null;
                                      if (parent) {
                                        parent.innerHTML =
                                          `<div class="inv-img-placeholder">🥬</div>` +
                                          (isOOS ? '<div class="oos-overlay"><span>Out of Stock</span></div>' : "");
                                      }
                                    }}
                                  />
                                  {p.tag && (
                                    <span
                                      className="card-tag-badge"
                                      style={{ background: tagColor }}
                                    >
                                      {p.tag}
                                    </span>
                                  )}
                                  {isOOS && (
                                    <div className="oos-overlay">
                                      <span>Out of Stock</span>
                                    </div>
                                  )}
                                </div>

                                {/* Card body */}
                                <div className="veg-card-body">
                                  <h6 className="text-bright mb-1" style={{ fontWeight: 700, fontSize: "0.98rem", lineHeight: 1.3 }}>
                                    {p.name}
                                  </h6>

                                  {/* Category + stock row */}
                                  <div className="d-flex justify-content-between align-items-center mb-2">
                                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                                      <i className="bi bi-tag me-1"></i>
                                      {p.category}
                                    </span>
                                    <span style={{ fontSize: "0.7rem", color: isLowStock ? "var(--warning)" : "var(--text-muted)" }}>
                                      <i className="bi bi-box-seam me-1"></i>
                                      {stockDisplay} left
                                    </span>
                                  </div>

                                  {/* Price */}
                                  <div className="mb-1">
                                    <span style={{ color: "var(--accent-light)", fontSize: "1.1rem", fontWeight: 700 }}>
                                      ₹{p.price_per_1000g}
                                    </span>
                                    <span style={{ color: "var(--text-muted)", fontSize: "0.75rem" }}> / kg</span>
                                    <span style={{ color: "var(--text-muted)", fontSize: "0.7rem", marginLeft: "0.4rem" }}>
                                      (₹{pricePer50}/50g)
                                    </span>
                                  </div>

                                  {/* Validity */}
                                  <div className="mb-3">
                                    <span className="validity-chip">
                                      <i className="bi bi-calendar2-check"></i>{" "}
                                      {p.validity_days} day{p.validity_days !== 1 ? "s" : ""} fresh
                                    </span>
                                  </div>

                                  {isOOS ? (
                                    <div className="text-muted text-center mt-auto" style={{ fontSize: "0.82rem", padding: "0.5rem 0" }}>
                                      Currently unavailable
                                    </div>
                                  ) : (
                                    <>
                                      {/* Quick qty buttons */}
                                      <div className="d-flex gap-1 mb-2" data-qty-source={p.veg_id}>
                                        {QUICK_QTIES.map((grams) => (
                                          <button
                                            key={grams}
                                            className="qty-btn"
                                            data-id={p.veg_id}
                                            data-grams={grams}
                                            data-qty-source={p.veg_id}
                                            onClick={(e) => handleSelectQty(p.veg_id, grams, e.currentTarget)}
                                          >
                                            {grams >= 1000 ? `${grams / 1000} kg` : `${grams}g`}
                                          </button>
                                        ))}
                                      </div>

                                      {/* Custom gram input */}
                                      <div className="d-flex align-items-center gap-2 mb-2">
                                        <input
                                          type="number"
                                          className="custom-gram-input"
                                          id={`custom-${p.veg_id}`}
                                          placeholder="Custom (g)"
                                          min={CUSTOM_QTY_MIN}
                                          max={p.stock_g}
                                          step={CUSTOM_QTY_STEP}
                                          onChange={(e) => handleCustomInput(p.veg_id, e.target.value)}
                                        />
                                        <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                                          grams
                                        </span>
                                      </div>

                                      {/* Qty display */}
                                      <div
                                        id={`qtyDisplay-${p.veg_id}`}
                                        style={{ fontSize: "0.77rem", minHeight: "1.1rem", marginBottom: "0.6rem", color: "var(--text-muted)" }}
                                      ></div>

                                      {/* Add to cart button */}
                                      <button
                                        id={`addBtn-${p.veg_id}`}
                                        onClick={() => handleAddToCart(p.veg_id, p.price_per_1000g)}
                                        className="btn btn-primary w-100 mt-auto"
                                        style={{ fontSize: "0.85rem", padding: "0.5rem" }}
                                      >
                                        <i className="bi bi-cart-plus me-1"></i>Add to Cart
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── Toast Notification ─────────────────────────────────── */}
      {toast && (
        <div
          id="cartToast"
          className="toast-show"
          style={{
            position: "fixed",
            bottom: "1.5rem",
            right: "1.5rem",
            zIndex: 9999,
            background: "var(--bg-elevated)",
            border: `1px solid ${toast.success ? "var(--success)" : "var(--danger)"}`,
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
              id="toastIcon"
              className={toast.success ? "bi bi-check-circle-fill" : "bi bi-x-circle-fill"}
              style={{
                fontSize: "1.1rem",
                color: toast.success ? "var(--success)" : "var(--danger)",
              }}
            ></i>
            <span
              id="toastMsg"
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

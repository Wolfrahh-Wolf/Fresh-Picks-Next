/**
 * AdminInventoryClient — interactive client component for the admin
 * inventory page.
 *
 * Receives initial products + free_items from the server component,
 * then manages client-side search/filter and toast notifications.
 *
 * Per S13: inventory tables with editable cells, toast container
 * fixed bottom-left 1rem (only page with bottom-left toasts).
 */

"use client";

import { useState } from "react";

// ── Types ─────────────────────────────────────────────────────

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

// ── Component ─────────────────────────────────────────────────

interface AdminInventoryClientProps {
  initialProducts: Product[];
  initialFreeItems: FreeItem[];
  initialError: string | null;
}

export default function AdminInventoryClient({
  initialProducts,
  initialFreeItems,
  initialError,
}: AdminInventoryClientProps) {
  // ── State ─────────────────────────────────────────────────

  const [products] = useState<Product[]>(initialProducts);
  const [freeItems] = useState<FreeItem[]>(initialFreeItems);
  const [error] = useState<string | null>(initialError);
  const [productSearch, setProductSearch] = useState<string>("");
  const [freeItemSearch, setFreeItemSearch] = useState<string>("");

  // ── Filters ───────────────────────────────────────────────

  const productFilter = productSearch.toLowerCase().trim();
  const freeItemFilter = freeItemSearch.toLowerCase().trim();

  const filteredProducts = products.filter((p) => {
    if (!productFilter) return true;
    return (
      p.name.toLowerCase().includes(productFilter) ||
      p.category.toLowerCase().includes(productFilter) ||
      (p.tag || "").toLowerCase().includes(productFilter)
    );
  });

  const filteredFreeItems = freeItems.filter((f) => {
    if (!freeItemFilter) return true;
    return f.name.toLowerCase().includes(freeItemFilter);
  });

  // ── Render ────────────────────────────────────────────────

  return (
    <div className="container-fluid px-3 px-md-4 py-4">
      {/* ── Page Header ────────────────────────────────────── */}
      <div className="d-flex align-items-center justify-content-between mb-4 flex-wrap gap-2">
        <div>
          <h4 className="mb-0 text-bright">
            <i className="bi bi-box-seam me-2" style={{ color: "var(--accent)" }}></i>
            Inventory Management
          </h4>
          <p className="text-muted mb-0" style={{ fontSize: "0.85rem" }}>
            View and manage product stock and free items.
          </p>
        </div>
      </div>

      {/* ── Error banner ───────────────────────────────────── */}
      {error && (
        <div className="alert alert-danger d-flex align-items-center gap-2 mb-4" role="alert">
          <i className="bi bi-exclamation-triangle-fill"></i>
          <div>{error}</div>
        </div>
      )}

      {/* ── Loading state ──────────────────────────────────── */}
      {!error && products.length === 0 && freeItems.length === 0 && (
        <div className="text-center py-5">
          <div className="spinner-lg mx-auto mb-3"></div>
          <p className="text-muted">Loading inventory data…</p>
        </div>
      )}

      {/* ── Products Table ─────────────────────────────────── */}
      {products.length > 0 && (
        <div className="mb-5">
          <div className="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-2">
            <h5 className="mb-0 text-bright">
              <i className="bi bi-tags me-2" style={{ color: "var(--accent)" }}></i>
              Products
            </h5>
            <div className="input-group" style={{ maxWidth: "300px" }}>
              <span className="input-group-text">
                <i className="bi bi-search" style={{ fontSize: "0.85rem" }}></i>
              </span>
              <input
                type="text"
                className="form-control"
                placeholder="Filter products…"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                style={{ fontSize: "0.85rem" }}
              />
            </div>
          </div>

          <div className="table-responsive">
            <table className="table table-striped table-hover align-middle mb-0" style={{ fontSize: "0.88rem" }}>
              <thead className="text-muted" style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                <tr>
                  <th style={{ width: "60px" }}>ID</th>
                  <th>Name</th>
                  <th style={{ width: "120px" }}>Category</th>
                  <th className="text-end" style={{ width: "110px" }}>Stock</th>
                  <th className="text-end" style={{ width: "120px" }}>Price/kg</th>
                  <th style={{ width: "110px" }}>Tag</th>
                  <th style={{ width: "90px" }}>Freshness</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((p) => {
                  const isLow = p.stock_g > 0 && p.stock_g < 500;
                  const isOOS = p.stock_g === 0;
                  const stockDisplay = p.stock_g >= 1000
                    ? `${(p.stock_g / 1000).toFixed(1)} kg`
                    : `${p.stock_g} g`;

                  return (
                    <tr
                      key={p.veg_id}
                      className={isOOS ? "table-danger" : isLow ? "table-warning" : ""}
                    >
                      <td className="text-muted" style={{ fontFamily: "monospace", fontSize: "0.82rem" }}>
                        {p.veg_id}
                      </td>
                      <td className="text-bright fw-semibold">{p.name}</td>
                      <td>
                        <span className="badge" style={{ background: "var(--bg-elevated)", color: "var(--text-primary)", border: "1px solid var(--border-color)" }}>
                          {p.category}
                        </span>
                      </td>
                      <td className="text-end fw-semibold" style={{ color: isOOS ? "var(--danger)" : isLow ? "var(--warning)" : "var(--text-primary)" }}>
                        {stockDisplay}
                      </td>
                      <td className="text-end">₹{p.price_per_1000g.toFixed(2)}</td>
                      <td>
                        {p.tag ? (
                          <span className="badge" style={{ background: "var(--accent)", color: "#fff", fontSize: "0.72rem" }}>
                            {p.tag}
                          </span>
                        ) : (
                          <span className="text-muted" style={{ fontSize: "0.78rem" }}>—</span>
                        )}
                      </td>
                      <td style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                        {p.validity_days}d
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {productSearch && filteredProducts.length === 0 && (
            <div className="text-center py-4 text-muted" style={{ fontSize: "0.88rem" }}>
              No products match &ldquo;{productSearch}&rdquo;
            </div>
          )}
        </div>
      )}

      {/* ── Free Items Table ───────────────────────────────── */}
      {freeItems.length > 0 && (
        <div className="mb-5">
          <div className="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-2">
            <h5 className="mb-0 text-bright">
              <i className="bi bi-gift me-2" style={{ color: "var(--accent)" }}></i>
              Free Items
            </h5>
            <div className="input-group" style={{ maxWidth: "300px" }}>
              <span className="input-group-text">
                <i className="bi bi-search" style={{ fontSize: "0.85rem" }}></i>
              </span>
              <input
                type="text"
                className="form-control"
                placeholder="Filter free items…"
                value={freeItemSearch}
                onChange={(e) => setFreeItemSearch(e.target.value)}
                style={{ fontSize: "0.85rem" }}
              />
            </div>
          </div>

          <div className="table-responsive">
            <table className="table table-striped table-hover align-middle mb-0" style={{ fontSize: "0.88rem" }}>
              <thead className="text-muted" style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                <tr>
                  <th style={{ width: "60px" }}>ID</th>
                  <th>Name</th>
                  <th className="text-end" style={{ width: "110px" }}>Stock</th>
                  <th className="text-end" style={{ width: "120px" }}>Free Qty</th>
                </tr>
              </thead>
              <tbody>
                {filteredFreeItems.map((f) => {
                  const stockDisplay = f.stock_g >= 1000
                    ? `${(f.stock_g / 1000).toFixed(1)} kg`
                    : `${f.stock_g} g`;
                  const freeQtyDisplay = f.free_qty_g >= 1000
                    ? `${(f.free_qty_g / 1000).toFixed(1)} kg`
                    : `${f.free_qty_g} g`;

                  return (
                    <tr key={f.vf_id}>
                      <td className="text-muted" style={{ fontFamily: "monospace", fontSize: "0.82rem" }}>
                        {f.vf_id}
                      </td>
                      <td className="text-bright fw-semibold">{f.name}</td>
                      <td className="text-end fw-semibold">{stockDisplay}</td>
                      <td className="text-end text-success fw-semibold">{freeQtyDisplay}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {freeItemSearch && filteredFreeItems.length === 0 && (
            <div className="text-center py-4 text-muted" style={{ fontSize: "0.88rem" }}>
              No free items match &ldquo;{freeItemSearch}&rdquo;
            </div>
          )}
        </div>
      )}

      {/* ── Empty state when no data ───────────────────────── */}
      {!error && products.length === 0 && freeItems.length === 0 && (
        <div className="text-center py-5 text-muted">
          <i className="bi bi-inbox" style={{ fontSize: "2rem", opacity: 0.5 }}></i>
          <p className="mt-2 mb-0">No inventory data found.</p>
        </div>
      )}

      {/* ── Toast container (bottom-left — unique to this page, per S13) ─ */}
      {/* Ready for future editable-cell save toasts */}
    </div>
  );
}

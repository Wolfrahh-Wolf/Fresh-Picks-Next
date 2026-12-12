/**
 * Shop page constants — matches legacy shop.html and DESIGN S9.
 *
 * FREEBIE_TRIGGER_AMOUNT is read from process.env (default 500 per PRD D2).
 * MIN_ORDER_AMOUNT is the minimum order threshold shown on the progress bar (₹100, legacy default).
 *
 * These are compile-time defaults; the actual trigger amount is env-driven at runtime.
 */

export const MIN_ORDER_AMOUNT: number = 100;

export const FREEBIE_TRIGGER_AMOUNT: number =
  Number(process.env.FREEBIE_TRIGGER_AMOUNT) || 500;

/** Quick-select quantity presets (in grams) */
export const QUICK_QTIES: number[] = [250, 500, 1000];

/** Minimum custom quantity in grams; step size */
export const CUSTOM_QTY_MIN = 50;
export const CUSTOM_QTY_STEP = 50;

/** Low-stock threshold (grams) — cards flagged when stock < this */
export const LOW_STOCK_THRESHOLD = 5000;

/** Toast auto-dismiss duration (ms) */
export const TOAST_DURATION = 2800;

/** Tag → badge colour mapping (VS Code palette, matches legacy) */
export const TAG_COLORS: Record<string, string> = {
  "Farm Fresh": "#4EC9B0",
  Organic: "#85C955",
  Local: "#CE9178",
  Premium: "#C586C0",
  Seasonal: "#DCDCAA",
  Exotic: "#9CDCFE",
};

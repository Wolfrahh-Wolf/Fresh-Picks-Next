/**
 * PDF receipt generation library (Module 9 — plan Step 4).
 *
 * Port of the legacy Flask receipt engine (`legacy-fresh-picks/generate_receipt.py`,
 * FPDF2) onto pdfkit, preserving the legacy layout: A4 portrait, millimetre
 * geometry, the same brand colours, icon placements and section order.
 *
 * Unit notes (FPDF2 → pdfkit):
 * - FPDF2 works in millimetres (`unit="mm"`); pdfkit works in PDF points
 *   (1/72 inch).  All geometry constants below stay in legacy millimetre
 *   values and are converted at draw time through `mm()`.
 * - Font sizes are points in BOTH engines, so they pass through unchanged.
 * - FPDF2 `cell()` vertically centres text inside the cell height; pdfkit
 *   `text()` puts the ascender top at y.  `cellTextY()` converts legacy cell
 *   text coordinates so baselines match (both formulas empirically verified:
 *   fpdf2 2.9 baseline = cell_y + 0.5·h + 0.3·fs_mm; pdfkit baseline =
 *   y + 0.9282·fs for the shipped DejaVuSans fonts).
 * - FPDF2 `set_line_width()` is in millimetres; pdfkit `lineWidth()` is in
 *   points, so line widths convert through `mm()` too.
 * - pdfkit 0.21 has no `line()` primitive — straight lines use
 *   `moveTo()/lineTo()/stroke()` (the legacy `pdf.line(x1, y1, x2, y2)`
 *   equivalent).
 *
 * Icons: the six legacy PNGs ship byte-identical in `public/receipt-icons/`
 * (OQ-5).  A missing icon file is a silent no-op everywhere (legacy
 * `_embed_icon` parity); a missing gift icon falls back to the green "FREE"
 * pill (legacy L464-475).
 *
 * Failures surface: parse/generation errors reject the promise so the calling
 * route can map them to its 500 (legacy `_build_receipt_pdf` parity).
 *
 * @module receipt
 */

import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";

// ── Units ─────────────────────────────────────────────────────────────────
// Legacy geometry is millimetres; pdfkit draws in points (72/inch).
const MM_TO_PT = 72 / 25.4;
const mm = (v: number): number => v * MM_TO_PT;

// Legacy `cell(w, h, text)` vertically centres text: fpdf2 places the
// baseline at cell_y + 0.5·h + 0.3·fs_mm (fpdf2 2.9.0, empirically verified).
// pdfkit places the ascender top at y, i.e. baseline y + 0.9282·fs (DejaVu
// ascent 1901/2048 em, empirically verified).  Solving both for y gives the
// faithful pdfkit top coordinate for legacy cell text:
const cellTextY = (cellY: number, h: number, fsPt: number): number =>
  cellY + 0.5 * h - (0.9282 - 0.3) * ((fsPt / 72) * 25.4);

// ── Brand colours ──────────────────────────────────────────────────────────
// Legacy RGB triplets (generate_receipt.py L79-91), expressed as hex strings
// (pdfkit ColorValue).  Values are byte-identical to the legacy palette.
const C_WHITE = "#FFFFFF"; // (255, 255, 255)
const C_BLACK = "#1E1E1E"; // (30, 30, 30)
const C_ACCENT = "#007ACC"; // (0, 122, 204)
const C_LABEL = "#787878"; // (120, 120, 120)
const C_BORDER = "#C8C8C8"; // (200, 200, 200)
const C_BORDER_D = "#D2D2D2"; // (210, 210, 210)
const C_GREEN = "#229951"; // (34, 153, 81)
const C_GREEN_BG = "#E6F7EB"; // (230, 247, 235)
const C_HEADER_BG = "#007ACC"; // (0, 122, 204)
const C_ROW_ALT = "#F7F9FC"; // (247, 249, 252)
const C_STATUS_DEL = "#229951"; // (34, 153, 81)
const C_STATUS_PLC = "#CC7800"; // (204, 120, 0)
const C_STATUS_PLC_BG = "#FFF8E6"; // (255, 248, 230)

// ── Layout (legacy millimetre constants, generate_receipt.py L202-208) ────
const LEFT = 15;
const RIGHT = 195;
const W = RIGHT - LEFT; // 180mm content width
const PAGE_BOTTOM = 275; // legacy overflow-guard threshold (mm)
/** # | Item | Rate | Qty | Amount — sums to W (180mm). */
const COL = [8, 88, 35, 24, 25];

// ── Fonts ──────────────────────────────────────────────────────────────────
// Legacy registered FPDF2 family "UF" (regular + bold DejaVuSans).  pdfkit
// registers two distinct names instead — same files, same sizes.
const FONT_REGULAR = "ReceiptSans";
const FONT_BOLD = "ReceiptSansBold";

/** Asset roots, resolved from the app working directory (repo root in dev). */
const FONT_DIR = path.join(process.cwd(), "public", "fonts");
const DEFAULT_ICONS_DIR = path.join(process.cwd(), "public", "receipt-icons");

// ── Types ──────────────────────────────────────────────────────────────────

/**
 * Receipt payload — the exact shape legacy `_load_receipt_data` returned
 * (main_routes.py L518-532).  Step 5's route loads an order + user and maps
 * the rows onto this shape.
 */
export interface ReceiptData {
  order_id: string;
  user_id: string;
  full_name: string;
  user_phone: string;
  user_email: string;
  address: string;
  /** Delivery slot string (legacy `order.delivery_slot`). */
  slot: string;
  status: string;
  /** "YYYY-MM-DD HH:MM:SS" (legacy `order.timestamp.strftime(...)`). */
  timestamp: string;
  boy_name: string;
  boy_phone: string;
  total: number;
  /** "item_id:name:qty_g:price_at_order" rows joined with "," (legacy). */
  items_string: string;
}

/** Optional overrides (test seam); defaults resolve under public/. */
export interface GenerateReceiptOptions {
  /** Icon directory override; defaults to `public/receipt-icons`. */
  iconsDir?: string;
}

/** One parsed line of `items_string` (legacy `_parse_items` output). */
interface ParsedReceiptItem {
  veg_id: string;
  name: string;
  qty_g: number;
  qty_str: string;
  rate_str: string;
  amount: number;
  amount_str: string;
  is_free: boolean;
}

// ── Parsers (legacy parity) ────────────────────────────────────────────────

const MONTH_ABBR = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/**
 * Legacy `_parse_timestamp`: "%Y-%m-%d %H:%M:%S" → "%-d %b %Y, %I:%M %p"
 * (e.g. "2026-12-25 14:05:09" → "25 Dec 2026, 02:05 PM").  Unparseable or
 * out-of-range input is returned verbatim (legacy `except: return ts`).
 */
function formatTimestamp(ts: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(ts.trim());
  if (!m) return ts;

  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour24 = Number(m[4]);
  const minute = m[5];
  const second = Number(m[6]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31 || hour24 > 23 || minute > "59" || second > 59) {
    return ts;
  }

  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const ampm = hour24 < 12 ? "AM" : "PM";
  return `${day} ${MONTH_ABBR[monthIdx]} ${m[1]}, ${String(hour12).padStart(2, "0")}:${minute} ${ampm}`;
}

/**
 * Strict price parse — legacy `float(segs[3])` raised on garbage input, which
 * failed the whole receipt (route 500).  Fail closed the same way instead of
 * rendering "NaN" on a customer receipt.  Empty string was legacy's "no
 * price" sentinel (→ 0.0) and is handled by the caller.
 */
function parsePrice(raw: string): number {
  const value = Number.parseFloat(raw);
  if (Number.isNaN(value)) {
    throw new Error(`Invalid item price in items_string: "${raw}"`);
  }
  return value;
}

/**
 * Legacy `_parse_items` (generate_receipt.py L105-129).  Items are
 * "id:name:qty_g:price" rows joined with ","; a 3-segment row falls back to
 * the id as the name.  Free = price 0 or an id starting with "VF".
 */
function parseItems(itemsString: string): ParsedReceiptItem[] {
  const items: ParsedReceiptItem[] = [];
  if (!itemsString || !itemsString.trim()) return items;

  for (const part of itemsString.split(",")) {
    const segs = part.trim().split(":").map((s) => s.trim());
    if (segs.length < 3 || !segs[0]) continue;

    const vegId = segs[0];
    let name: string;
    let qtyG: number;
    let price: number;
    if (segs.length >= 4) {
      // id:name:qty_g:price
      name = segs[1];
      qtyG = /^\d+$/.test(segs[2]) ? parseInt(segs[2], 10) : 0;
      price = segs[3] ? parsePrice(segs[3]) : 0;
    } else {
      // id:qty_g:price — legacy used the id as the name
      name = vegId;
      qtyG = /^\d+$/.test(segs[1]) ? parseInt(segs[1], 10) : 0;
      price = segs[2] ? parsePrice(segs[2]) : 0;
    }

    const isFree = price === 0 || vegId.startsWith("VF");
    const qtyKg = qtyG / 1000;
    const qtyStr = qtyKg >= 1 ? `${qtyKg.toFixed(2)} kg` : `${qtyG} g`;
    const rateStr = isFree ? "\u2014" : `\u20B9${price.toFixed(2)}/kg`; // — / ₹
    const amount = isFree ? 0 : (price * qtyG) / 1000;
    const amountStr = isFree ? "FREE" : `\u20B9${amount.toFixed(2)}`;

    items.push({
      veg_id: vegId,
      name,
      qty_g: qtyG,
      qty_str: qtyStr,
      rate_str: rateStr,
      amount,
      amount_str: amountStr,
      is_free: isFree,
    });
  }
  return items;
}

// ── Icons ──────────────────────────────────────────────────────────────────

/** The six legacy receipt icons (generate_receipt.py L210-218). */
interface ReceiptIcons {
  basket: Buffer | null;
  envelope: Buffer | null;
  phoneContact: Buffer | null;
  phone: Buffer | null;
  scooter: Buffer | null;
  gift: Buffer | null;
}

/**
 * Legacy `_icon()`: read the file when it exists, otherwise null — a missing
 * icon is a silent no-op everywhere downstream.
 */
function loadIcon(iconsDir: string, name: string): Buffer | null {
  try {
    return fs.readFileSync(path.join(iconsDir, name));
  } catch {
    return null;
  }
}

/**
 * Legacy `_embed_icon` (L158-168): square icon at (x, y) in mm; silent no-op
 * when the icon is missing AND when embedding fails — never crash the PDF
 * over an icon.
 */
function embedIcon(
  doc: PDFKit.PDFDocument,
  icon: Buffer | null,
  x: number,
  y: number,
  sizeMm: number
): void {
  if (!icon) return;
  try {
    doc.image(icon, mm(x), mm(y), { width: mm(sizeMm), height: mm(sizeMm) });
  } catch {
    // Parity with legacy: embedding errors are swallowed.
  }
}

// ── Drawing primitives (legacy parity) ─────────────────────────────────────

/** Legacy `_solid_line` (L143-146). */
function solidLine(
  doc: PDFKit.PDFDocument,
  y: number,
  left: number,
  right: number,
  color: string = C_BORDER,
  lw: number = 0.3
): void {
  doc
    .lineWidth(mm(lw))
    .strokeColor(color)
    .moveTo(mm(left), mm(y))
    .lineTo(mm(right), mm(y))
    .stroke();
}

/** Legacy `_dashed_line` (L149-155): manual dash/gap segments in mm. */
function dashedLine(
  doc: PDFKit.PDFDocument,
  y: number,
  left: number,
  right: number,
  color: string = C_BORDER_D,
  lw: number = 0.2,
  dash: number = 3.0,
  gap: number = 2.0
): void {
  doc.lineWidth(mm(lw)).strokeColor(color);
  let x = left;
  while (x < right) {
    doc.moveTo(mm(x), mm(y)).lineTo(mm(Math.min(x + dash, right)), mm(y)).stroke();
    x += dash + gap;
  }
}

/** Legacy `_table_header` (L171-185): 8mm accent bar, white bold 8pt cells. */
function tableHeader(doc: PDFKit.PDFDocument, y: number): number {
  const hdrH = 8;
  const colSum = COL.reduce((a, b) => a + b, 0);
  doc.rect(mm(LEFT), mm(y), mm(colSum), mm(hdrH)).fill(C_HEADER_BG);

  doc.font(FONT_BOLD, 8).fillColor(C_WHITE);
  const headers = ["#", "ITEM", "RATE", "QTY", "AMOUNT"];
  const aligns = ["center", "left", "right", "right", "right"] as const;
  let x = LEFT;
  headers.forEach((h, i) => {
    // Legacy: left-aligned cells got a 1mm inset; all cells sat at y + 1 and
    // centred their text in a 6mm-high cell.
    doc.text(h, mm(x + (aligns[i] === "left" ? 1 : 0)), mm(cellTextY(y + 1, 6, 8)), {
      width: mm(COL[i]),
      align: aligns[i],
      lineBreak: false,
    });
    x += COL[i];
  });
  return y + hdrH;
}

// ── Main ───────────────────────────────────────────────────────────────────

/**
 * Generate the receipt PDF for one order and resolve its bytes.
 *
 * Layout is the legacy `generate_receipt()` ported section-for-section:
 * header (brand + order chip + timestamp + store lines), Bill To / Slot /
 * Status, Contact, Delivery Partner box, items table (alternating rows,
 * FREE badge), totals, footer.  Manual page-break guards mirror the legacy
 * `PAGE_BOTTOM` checks (auto page break is off in both engines).
 *
 * @throws when font files are missing or an item price is unparseable —
 *         callers map generation failures to their 500 response.
 */
export async function generateReceiptBuffer(
  orderData: ReceiptData,
  options?: GenerateReceiptOptions
): Promise<Buffer> {
  const iconsDir = options?.iconsDir ?? DEFAULT_ICONS_DIR;
  const icons: ReceiptIcons = {
    basket: loadIcon(iconsDir, "icon_basket.png"),
    envelope: loadIcon(iconsDir, "icon_envelope.png"),
    phoneContact: loadIcon(iconsDir, "icon_phone_contact.png"),
    phone: loadIcon(iconsDir, "icon_phone.png"),
    scooter: loadIcon(iconsDir, "icon_scooter.png"),
    gift: loadIcon(iconsDir, "icon_gift.png"),
  };

  const doc = new PDFDocument({
    size: "A4",
    // Legacy FPDF2 set_margins(LEFT, 10, RIGHT-inset) — pdfkit requires all
    // four; the bottom value is unused (guards use PAGE_BOTTOM).
    margins: { top: mm(10), left: mm(LEFT), bottom: mm(15), right: mm(15) },
  });

  // ── Fonts (legacy "UF" family → two named pdfkit fonts) ─────────────────
  doc.registerFont(FONT_REGULAR, fs.readFileSync(path.join(FONT_DIR, "DejaVuSans.ttf")));
  doc.registerFont(FONT_BOLD, fs.readFileSync(path.join(FONT_DIR, "DejaVuSans-Bold.ttf")));

  let y = 15;

  // ═══════════════════════════════════════════════════════════════════════
  // SECTION 1 — HEADER (legacy L222-277)
  // ═══════════════════════════════════════════════════════════════════════

  // Basket icon before the brand name; brand shifts right when present.
  const ICON_SIZE = 5.0;
  embedIcon(doc, icons.basket, LEFT, y + 1.5, ICON_SIZE);
  const brandX = LEFT + (icons.basket ? ICON_SIZE + 1.5 : 0);

  doc
    .font(FONT_BOLD, 18)
    .fillColor(C_ACCENT)
    .text("Fresh Picks", mm(brandX), mm(cellTextY(y, 8, 18)), {
      lineBreak: false,
    });

  // "ORDER RECEIPT" — top right.
  doc
    .font(FONT_REGULAR, 7)
    .fillColor(C_LABEL)
    .text("ORDER RECEIPT", mm(LEFT), mm(cellTextY(y, 5, 7)), {
      width: mm(W),
      align: "right",
      lineBreak: false,
    });

  y += 8;

  // Order-ID chip (outline-only rect, legacy style "D"), right-aligned.
  const chipW = 30;
  const chipH = 8;
  const chipX = RIGHT - chipW;
  const chipY = y - 3;
  doc
    .lineWidth(mm(0.5))
    .strokeColor(C_ACCENT)
    .rect(mm(chipX), mm(chipY), mm(chipW), mm(chipH))
    .stroke();
  doc
    .font(FONT_BOLD, 10)
    .fillColor(C_ACCENT)
    .text(orderData.order_id, mm(chipX), mm(cellTextY(chipY + 1, 6, 10)), {
      width: mm(chipW),
      align: "center",
      lineBreak: false,
    });

  // Timestamp — right-aligned under the chip.
  doc
    .font(FONT_REGULAR, 7)
    .fillColor(C_LABEL)
    .text(formatTimestamp(orderData.timestamp), mm(LEFT), mm(cellTextY(chipY + chipH + 1, 4, 7)), {
      width: mm(W),
      align: "right",
      lineBreak: false,
    });

  // Store sub-lines (left column, legacy L266-273).
  doc.font(FONT_REGULAR, 7.5).fillColor(C_LABEL);
  for (const subLine of [
    "123 Grocery Ave, Market City, Chennai \u2013 600045",
    "GSTIN: 22AAAAA0000A1Z5  |  FSSAI: 10020042004971",
    "+91 98765 43210  |  support@freshpicks.in",
  ]) {
    doc.text(subLine, mm(LEFT), mm(cellTextY(y, 4, 7.5)), { lineBreak: false });
    y += 4;
  }

  y += 5;
  dashedLine(doc, y, LEFT, RIGHT);
  y += 6;

  // ═══════════════════════════════════════════════════════════════════════
  // SECTION 2 — BILL TO / SLOT / STATUS (legacy L279-318)
  // ═══════════════════════════════════════════════════════════════════════

  const colW = W / 3;

  doc.font(FONT_BOLD, 6.5).fillColor(C_LABEL);
  doc.text("BILL TO", mm(LEFT), mm(cellTextY(y, 4, 6.5)), { width: mm(colW), lineBreak: false });
  doc.text("DELIVERY SLOT", mm(LEFT + colW), mm(cellTextY(y, 4, 6.5)), { width: mm(colW), lineBreak: false });
  doc.text("STATUS", mm(LEFT + colW * 2), mm(cellTextY(y, 4, 6.5)), { width: mm(colW), lineBreak: false });

  y += 5;

  doc.font(FONT_BOLD, 11).fillColor(C_BLACK);
  doc.text(orderData.full_name, mm(LEFT), mm(cellTextY(y, 5, 11)), { lineBreak: false });
  doc.text(orderData.slot, mm(LEFT + colW), mm(cellTextY(y, 5, 11)), { lineBreak: false });

  // Status badge: green when delivered, amber otherwise (legacy L300-314).
  const status = orderData.status;
  const isDelivered = status.toLowerCase().includes("deliver");
  const badgeX = LEFT + colW * 2;
  const badgeW = 38;
  const badgeH = 7;
  const badgeFill = isDelivered ? C_GREEN_BG : C_STATUS_PLC_BG;
  const badgeStroke = isDelivered ? C_STATUS_DEL : C_STATUS_PLC;
  doc
    .lineWidth(mm(0.4))
    .rect(mm(badgeX), mm(y - 1), mm(badgeW), mm(badgeH))
    .fillAndStroke(badgeFill, badgeStroke);
  const badgeLabel = isDelivered ? `\u2713 ${status.toUpperCase()}` : status.toUpperCase(); // ✓
  doc
    .font(FONT_BOLD, 7.5)
    .fillColor(badgeStroke)
    .text(badgeLabel, mm(badgeX), mm(cellTextY(y, 5, 7.5)), {
      width: mm(badgeW),
      align: "center",
      lineBreak: false,
    });

  y += 12;
  solidLine(doc, y, LEFT, RIGHT);
  y += 5;

  // ═══════════════════════════════════════════════════════════════════════
  // SECTION 3 — CONTACT (legacy L320-359)
  // ═══════════════════════════════════════════════════════════════════════

  doc
    .font(FONT_BOLD, 6.5)
    .fillColor(C_LABEL)
    .text("CONTACT", mm(LEFT), mm(cellTextY(y, 4, 6.5)), {
      lineBreak: false,
    });
  y += 5;

  const CT_ICO = 4.0;
  embedIcon(doc, icons.phoneContact, LEFT, y + 0.5, CT_ICO);
  doc
    .font(FONT_BOLD, 9)
    .fillColor(C_ACCENT)
    .text(orderData.user_phone, mm(LEFT + CT_ICO + 1.5), mm(cellTextY(y, 5, 9)), {
      lineBreak: false,
    });
  y += 5;

  embedIcon(doc, icons.envelope, LEFT, y + 0.5, CT_ICO);
  doc
    .font(FONT_REGULAR, 8.5)
    .fillColor(C_BLACK)
    .text(orderData.user_email, mm(LEFT + CT_ICO + 1.5), mm(cellTextY(y, 4, 8.5)), {
      lineBreak: false,
    });
  y += 5;

  // Address — up to 4 comma-separated parts (legacy L346-355).
  const addrParts = orderData.address.split(",").map((p) => p.trim());
  while (addrParts.length < 4) addrParts.push("");
  doc.font(FONT_REGULAR, 8).fillColor(C_LABEL);
  addrParts.slice(0, 4).forEach((part, i) => {
    doc.text(part + (i < 3 && part ? "," : ""), mm(LEFT), mm(cellTextY(y, 4, 8)), {
      lineBreak: false,
    });
    y += 4;
  });

  y += 3;
  solidLine(doc, y, LEFT, RIGHT);
  y += 5;

  // ═══════════════════════════════════════════════════════════════════════
  // SECTION 4 — DELIVERY PARTNER (legacy L361-402)
  // ═══════════════════════════════════════════════════════════════════════

  const boxH = 20;
  doc
    .lineWidth(mm(0.4))
    .rect(mm(LEFT), mm(y), mm(W), mm(boxH))
    .fillAndStroke(C_WHITE, C_BORDER);

  doc
    .font(FONT_BOLD, 6.5)
    .fillColor(C_LABEL)
    .text("DELIVERY PARTNER", mm(LEFT + 3), mm(cellTextY(y + 2, 4, 6.5)), {
      lineBreak: false,
    });

  // Scooter icon, 7mm, vertically centred in the box.
  const SCOOTER_SIZE = 7.0;
  embedIcon(
    doc,
    icons.scooter,
    LEFT + 3,
    y + (boxH - SCOOTER_SIZE) / 2 + 1,
    SCOOTER_SIZE
  );

  // Name + phone offset right of the icon.
  const nameX = LEFT + 3 + SCOOTER_SIZE + 2;
  doc
    .font(FONT_BOLD, 11)
    .fillColor(C_BLACK)
    .text(orderData.boy_name, mm(nameX), mm(cellTextY(y + 7, 5, 11)), {
      lineBreak: false,
    });

  const PHONE_ICO_SIZE = 3.5;
  embedIcon(doc, icons.phone, nameX, y + 13.5, PHONE_ICO_SIZE);
  doc
    .font(FONT_REGULAR, 8.5)
    .fillColor(C_ACCENT)
    .text(orderData.boy_phone, mm(nameX + PHONE_ICO_SIZE + 1.0), mm(cellTextY(y + 13, 4, 8.5)), {
      lineBreak: false,
    });

  y += boxH + 6;

  // ═══════════════════════════════════════════════════════════════════════
  // SECTION 5 — ITEMS TABLE (legacy L404-498)
  // ═══════════════════════════════════════════════════════════════════════

  const items = parseItems(orderData.items_string);
  y = tableHeader(doc, y);

  const GIFT_SIZE = 3.8;
  const ROW_H = 9;

  items.forEach((item, idx) => {
    const rowNum = idx + 1;

    // Overflow guard (legacy L416-420): new page + fresh table header.
    if (y + ROW_H > PAGE_BOTTOM) {
      doc.addPage();
      y = 15;
      y = tableHeader(doc, y);
    }

    // Alternating row fill (even rows, legacy L425-427).
    if (rowNum % 2 === 0) {
      doc.rect(mm(LEFT), mm(y), mm(W), mm(ROW_H)).fill(C_ROW_ALT);
    }

    // Row bottom line.
    doc
      .lineWidth(mm(0.2))
      .strokeColor(C_BORDER)
      .moveTo(mm(LEFT), mm(y + ROW_H))
      .lineTo(mm(RIGHT), mm(y + ROW_H))
      .stroke();

    // # column.
    doc
      .font(FONT_REGULAR, 8)
      .fillColor(C_LABEL)
      .text(String(rowNum), mm(LEFT), mm(cellTextY(y + (ROW_H - 6) / 2, 6, 8)), {
        width: mm(COL[0]),
        align: "center",
        lineBreak: false,
      });

    // Item name — bold when paid, plain when free (legacy L437-442).
    const nx = LEFT + COL[0];
    doc
      .font(item.is_free ? FONT_REGULAR : FONT_BOLD, 8.5)
      .fillColor(C_BLACK)
      .text(item.name, mm(nx + 1), mm(cellTextY(y + (ROW_H - 6) / 2, 6, 8.5)), {
        width: mm(COL[1] - 2),
        lineBreak: false,
      });

    // Rate column: FREE badge (gift icon + text, or green-pill fallback)
    // for free items; right-aligned rate string otherwise (legacy L444-480).
    let x = LEFT + COL[0] + COL[1];
    if (item.is_free) {
      if (icons.gift) {
        // Legacy centred "icon + gap + text" in the Rate column.  Note the
        // legacy code mixed pt (string width) with mm (icon/gap); normalised
        // to mm here so the badge is truly centred, per the legacy comment.
        doc.font(FONT_BOLD, 7);
        const freeTextWmm = doc.widthOfString("FREE") / MM_TO_PT;
        const totalBadgeW = GIFT_SIZE + 1.0 + freeTextWmm;
        const giftX = x + COL[2] - totalBadgeW;
        const giftY = y + (ROW_H - GIFT_SIZE) / 2;

        embedIcon(doc, icons.gift, giftX, giftY, GIFT_SIZE);
        doc
          .font(FONT_BOLD, 7)
          .fillColor(C_GREEN)
          .text("FREE", mm(giftX + GIFT_SIZE + 1.0), mm(cellTextY(y + (ROW_H - 5) / 2, 5, 7)), {
            lineBreak: false,
          });
      } else {
        // Fallback: green pill centred in the Rate column (legacy L464-475).
        const pillW = 16;
        const pillH = 5;
        const pillX = x + (COL[2] - pillW) / 2;
        const pillY = y + (ROW_H - pillH) / 2;
        doc
          .lineWidth(mm(0.3))
          .rect(mm(pillX), mm(pillY), mm(pillW), mm(pillH))
          .fillAndStroke(C_GREEN_BG, C_GREEN);
        doc
          .font(FONT_BOLD, 6.5)
          .fillColor(C_GREEN)
          .text("FREE", mm(pillX), mm(cellTextY(pillY, pillH, 6.5)), {
            width: mm(pillW),
            align: "center",
            lineBreak: false,
          });
      }
    } else {
      doc
        .font(FONT_REGULAR, 8)
        .fillColor(C_BLACK)
        .text(item.rate_str, mm(x), mm(cellTextY(y + (ROW_H - 6) / 2, 6, 8)), {
          width: mm(COL[2]),
          align: "right",
          lineBreak: false,
        });
    }

    // Qty column.
    x += COL[2];
    doc
      .font(FONT_REGULAR, 8)
      .fillColor(C_BLACK)
      .text(item.qty_str, mm(x), mm(cellTextY(y + (ROW_H - 6) / 2, 6, 8)), {
        width: mm(COL[3]),
        align: "right",
        lineBreak: false,
      });

    // Amount column — green for free, accent for paid (legacy L489-494).
    x += COL[3];
    doc
      .font(FONT_BOLD, 8.5)
      .fillColor(item.is_free ? C_GREEN : C_ACCENT)
      .text(item.amount_str, mm(x), mm(cellTextY(y + (ROW_H - 6) / 2, 6, 8.5)), {
        width: mm(COL[4]),
        align: "right",
        lineBreak: false,
      });

    y += ROW_H;
  });

  y += 4;

  // ═══════════════════════════════════════════════════════════════════════
  // SECTION 6 — TOTALS (legacy L500-528)
  // ═══════════════════════════════════════════════════════════════════════

  if (y + 35 > PAGE_BOTTOM) {
    doc.addPage();
    y = 20;
  }

  const total = orderData.total;

  /** Legacy `_trow` (bold=false at both call sites): label + right value. */
  const trow = (label: string, value: string, vcol: string = C_BLACK): void => {
    doc.font(FONT_REGULAR, 9).fillColor(C_LABEL).text(label, mm(LEFT), mm(cellTextY(y, 6, 9)), {
      width: mm(W - 40),
      lineBreak: false,
    });
    doc
      .font(FONT_REGULAR, 9)
      .fillColor(vcol)
      .text(value, mm(RIGHT - 40), mm(cellTextY(y, 6, 9)), {
        width: mm(40),
        align: "right",
        lineBreak: false,
      });
    y += 6;
  };

  trow("Subtotal", `\u20B9${total.toFixed(2)}`); // ₹
  trow("Delivery Charges", "FREE", C_GREEN);

  y += 1;
  solidLine(doc, y, LEFT, RIGHT, C_BORDER, 0.4);
  y += 3;

  // Total Paid row — bold 12pt (legacy L524-528, 7mm-high cells).
  doc.font(FONT_BOLD, 12).fillColor(C_BLACK).text("Total Paid", mm(LEFT), mm(cellTextY(y, 7, 12)), {
    width: mm(W - 40),
    lineBreak: false,
  });
  doc
    .fillColor(C_ACCENT)
    .text(`\u20B9${total.toFixed(2)}`, mm(RIGHT - 40), mm(cellTextY(y, 7, 12)), {
      width: mm(40),
      align: "right",
      lineBreak: false,
    });
  y += 7 + 6; // cell height + legacy get_y() + 6

  // ═══════════════════════════════════════════════════════════════════════
  // SECTION 7 — FOOTER (legacy L530-556)
  // ═══════════════════════════════════════════════════════════════════════

  if (y + 22 > PAGE_BOTTOM) {
    doc.addPage();
    y = 20;
  }

  dashedLine(doc, y, LEFT, RIGHT);
  y += 5;

  // Legacy multi_cell(W, 4.5, ...) centres each line in its 4.5mm band; two
  // explicit single-line texts reproduce that exactly (pdfkit's own line
  // pitch is not 4.5mm).
  doc.font(FONT_REGULAR, 8).fillColor(C_LABEL);
  doc.text("Thank you for shopping with FreshPicks!", mm(LEFT), mm(cellTextY(y, 4.5, 8)), {
    width: mm(W),
    align: "center",
    lineBreak: false,
  });
  doc.text(
    "This is a computer-generated receipt. No signature required.",
    mm(LEFT),
    mm(cellTextY(y + 4.5, 4.5, 8)),
    { width: mm(W), align: "center", lineBreak: false }
  );
  y += 2 * 4.5 + 3; // legacy multi_cell 2 lines × 4.5mm, then +3

  doc
    .font(FONT_REGULAR, 6.5)
    .fillColor(C_LABEL)
    .text(
      `Receipt ID: ${orderData.order_id}   Generated: ${orderData.timestamp.slice(0, 10)}`,
      mm(LEFT),
      mm(cellTextY(y, 4, 6.5)),
      { width: mm(W), align: "center", lineBreak: false }
    );
  y += 4 + 5; // legacy cell height 4, then +5

  dashedLine(doc, y, LEFT, RIGHT);

  // ── Collect the document into a Buffer (canonical pdfkit pattern) ───────
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    doc.on("data", (chunk: Uint8Array) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}
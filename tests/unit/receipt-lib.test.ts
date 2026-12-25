/**
 * Unit tests for the PDF receipt generation library (Module 9 — plan Step 4).
 *
 * Coverage (plan Step 4 test spec):
 * - %PDF magic byte on every generated document
 * - embedded-image check: legacy PNG icons embed as /Subtype /Image XObjects
 *   when present under public/receipt-icons/ (a bare "/Image" substring is
 *   NOT a valid marker: pdfkit always emits the ProcSet array
 *   [/PDF /Text /ImageB /ImageC /ImageI], verified empirically)
 * - missing-icon resilience: generation never crashes when an icon file is
 *   absent (free items fall back to the green pill)
 * - parser hardening: malformed item rows skipped, bad timestamps rendered
 *   verbatim, invalid prices fail closed (legacy float() parity → route 500)
 * - overflow path: a large item list exercises manual page breaks
 *
 * Fonts/icons resolve from public/ under the repo root (vitest cwd), so the
 * default options exercise the real shipped assets.
 */

import path from "path";
import { describe, it, expect } from "vitest";

import { generateReceiptBuffer, type ReceiptData } from "@/server/receipt/receipt";

/** Deterministic non-existent icon dir — exercises the missing-icon path. */
const MISSING_ICONS_DIR = path.join(
  process.cwd(),
  "public",
  "receipt-icons-definitely-missing"
);

function makeOrderData(overrides: Partial<ReceiptData> = {}): ReceiptData {
  return {
    order_id: "O1001",
    user_id: "U1001",
    full_name: "Test User",
    user_phone: "+91 98765 43210",
    user_email: "test.user@example.com",
    address: "Flat 201, Sunrise Apartments, MG Road, Chennai - 600001",
    slot: "07:00 AM - 09:00 AM",
    status: "Order Placed",
    timestamp: "2026-12-25 14:05:09",
    boy_name: "Ravi Kumar",
    boy_phone: "+91 91234 56780",
    total: 250.5,
    items_string: "V101:Tomato:1000:40,VF102:Freebie:250:0",
    ...overrides,
  };
}

describe("generateReceiptBuffer — PDF envelope", () => {
  it("returns a non-empty Buffer with %PDF magic bytes", async () => {
    const buf = await generateReceiptBuffer(makeOrderData());

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(0);
    expect(buf.slice(0, 4).toString("latin1")).toBe("%PDF");
  });

  it("embeds the legacy icons as image XObjects when present", async () => {
    // Default iconsDir = public/receipt-icons (six byte-identical legacy PNGs).
    const buf = await generateReceiptBuffer(makeOrderData());

    // Image XObject dictionaries are plain PDF structure (only their pixel
    // streams are compressed), so /Subtype /Image is a reliable marker.
    expect(buf.toString("latin1")).toContain("/Subtype /Image");
  });

  it("still generates a valid PDF when every icon is missing (gift-pill fallback)", async () => {
    const buf = await generateReceiptBuffer(makeOrderData(), {
      iconsDir: MISSING_ICONS_DIR,
    });

    expect(buf.slice(0, 4).toString("latin1")).toBe("%PDF");
    // No icons → no image XObjects at all (legacy _embed_icon no-op parity).
    // Note: pdfkit's page resources always declare the ProcSet array
    // [/PDF /Text /ImageB /ImageC /ImageI], so a bare "/Image" substring
    // check is unsound — the XObject dictionary and resource entry are the
    // true markers (empirically verified against pdfkit 0.21.0).
    const text = buf.toString("latin1");
    expect(text).not.toContain("/Subtype /Image");
    expect(text).not.toContain("/XObject");
  });
});

describe("generateReceiptBuffer — status variants", () => {
  const STATUSES = [
    "Order Placed",
    "Out for Delivery",
    "Delivered",
    "Cancelled",
  ] as const;

  it.each(STATUSES)("renders status %s without crashing", async (status) => {
    const buf = await generateReceiptBuffer(makeOrderData({ status }));
    expect(buf.slice(0, 4).toString("latin1")).toBe("%PDF");
  });
});

describe("generateReceiptBuffer — parser hardening", () => {
  it("renders an unparseable timestamp verbatim (legacy except-parity)", async () => {
    const buf = await generateReceiptBuffer(
      makeOrderData({ timestamp: "not-a-timestamp" })
    );
    expect(buf.slice(0, 4).toString("latin1")).toBe("%PDF");
  });

  it("accepts the 3-segment item fallback (id used as name)", async () => {
    const buf = await generateReceiptBuffer(
      makeOrderData({ items_string: "V301:500:30" })
    );
    expect(buf.slice(0, 4).toString("latin1")).toBe("%PDF");
  });

  it("skips malformed item rows instead of crashing", async () => {
    const buf = await generateReceiptBuffer(
      makeOrderData({
        // 1-segment row, 2-segment row, empty-id row, stray extra colon
        // (legacy parity: segs[0..3] used, extras ignored), plus a valid
        // 4-segment row.  NOTE: a 3-segment row with a non-numeric price is
        // NOT skipped — it is the fail-closed invalid-price path, covered
        // by its own test below.
        items_string:
          "BADROW,A:B,:empty:id:9:9,V201:Ok:500:20,V202:Extra:100:10:ignored",
      })
    );
    expect(buf.slice(0, 4).toString("latin1")).toBe("%PDF");
  });

  it("handles an empty items_string", async () => {
    const buf = await generateReceiptBuffer(makeOrderData({ items_string: "" }));
    expect(buf.slice(0, 4).toString("latin1")).toBe("%PDF");
  });

  it("rejects on an invalid item price (legacy float() parity → route 500)", async () => {
    await expect(
      generateReceiptBuffer(makeOrderData({ items_string: "V101:Tomato:1000:abc" }))
    ).rejects.toThrow(/Invalid item price/);
  });
});

describe("generateReceiptBuffer — overflow path", () => {
  it("renders 60 items (forces manual page breaks) without crashing", async () => {
    // 60 paid rows × 9mm forces the items-table page-break guard (legacy
    // PAGE_BOTTOM checks in sections 5/6/7).
    const rows = Array.from(
      { length: 60 },
      (_, i) => `V9${String(i).padStart(2, "0")}:Item ${i}:1000:10`
    ).join(",");

    const buf = await generateReceiptBuffer(
      makeOrderData({ items_string: rows, total: 600 })
    );
    expect(buf.slice(0, 4).toString("latin1")).toBe("%PDF");
    // Multiple pages → several /Type /Page objects.
    const pages = buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;
    expect(pages).toBeGreaterThan(1);
  });
});
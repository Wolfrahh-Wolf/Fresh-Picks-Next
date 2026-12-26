# Static Asset Inventory (`public/`)

This directory holds the site's static assets. It was copied 1:1 (byte-identical, structure preserved) from the legacy Flask app's `static/` folder (`legacy-fresh-picks/static/`) during the Flask → Next.js migration. In Next.js, everything under `public/` is served at the site root, so legacy paths such as `/css/dark-theme.css`, `/icons/icon_gift.png`, and `/product_images/V1001.jpeg` keep working unchanged. (The legacy `js/ui-helpers.js` + `js/receipt.js` scripts were removed as dead code — zero references in the Next app; UI helpers live in React components, receipts are server-generated PDFs per ADR-0002.)

Purpose notes are inferred from file names and known legacy usage; they are factual but not verified against every call site.

## Root

| File | Size (bytes) | Purpose |
|---|---:|---|
| `favicon.ico` | 287 | Browser tab icon (legacy version, served with `?v=FAVICON_VERSION` cache-busting) |
| `favicon.svg` | 419 | Vector favicon |

## `css/`

| File | Size (bytes) | Purpose |
|---|---:|---|
| `bootstrap-icons.min.css` | 85,879 | Bootstrap Icons v1.11.3 stylesheet (vendored from the npm package; MIT license header included) |
| `bootstrap.min.css` | 232,953 | Bootstrap 5 core stylesheet (vendored locally during M1 security hardening) |
| `dark-theme.css` | 15,750 | Dark-theme stylesheet |

## `css/fonts/`

| File | Size (bytes) | Purpose |
|---|---:|---|
| `bootstrap-icons.woff2` | 130,396 | Bootstrap Icons icon font (woff2) — referenced by `bootstrap-icons.min.css` via relative `fonts/...` URLs |
| `bootstrap-icons.woff` | 176,032 | Bootstrap Icons icon font (woff fallback) — same relative reference |

## `fonts/`

| File | Size (bytes) | Purpose |
|---|---:|---|
| `DejaVuSans.ttf` | 757,076 | Regular weight — font of the legacy PDF receipt engine; required by the new app's PDF generator |
| `DejaVuSans-Bold.ttf` | 705,684 | Bold weight — font of the legacy PDF receipt engine; required by the new app's PDF generator |

## `icons/`

| File | Size (bytes) | Purpose |
|---|---:|---|
| `icon_scooter.png` | 1,630 | UI icon — scooter (delivery) |
| `icon_phone.png` | 1,092 | UI icon — phone |
| `icon_phone_contact.png` | 5,427 | UI icon — phone/contact |
| `icon_gift.png` | 803 | UI icon — gift (freebie items) |
| `icon_basket.png` | 1,630 | UI icon — shopping basket (cart) |
| `icon_envelope.png` | 5,910 | UI icon — envelope (mail) |

## `images/`

| File | Size (bytes) | Purpose |
|---|---:|---|
| `logo.png` | 1,630 | Site logo |

## `product_images/`

| File | Size (bytes) | Purpose |
|---|---:|---|
| `V1001.jpeg` – `V1048.jpeg` (48 files) | see below | Product images; filename mirrors the product ID (e.g. `V1001.jpeg` → product `V1001`) |
| `VF1001.jpeg` | 311,411 | Product image for freebie item `VF1001` (`VF` = freebie); byte size identical to `V1013.jpeg` |
| `VF1002.jpeg` | 330,990 | Product image for freebie item `VF1002` (`VF` = freebie); byte size identical to `V1012.jpeg` |

### Per-file sizes — `product_images/`

| File | Size (bytes) |
|---|---:|
| `V1001.jpeg` | 229,483 |
| `V1002.jpeg` | 148,680 |
| `V1003.jpeg` | 207,688 |
| `V1004.jpeg` | 117,884 |
| `V1005.jpeg` | 150,088 |
| `V1006.jpeg` | 154,665 |
| `V1007.jpeg` | 240,484 |
| `V1008.jpeg` | 125,649 |
| `V1009.jpeg` | 266,733 |
| `V1010.jpeg` | 137,549 |
| `V1011.jpeg` | 186,784 |
| `V1012.jpeg` | 330,990 |
| `V1013.jpeg` | 311,411 |
| `V1014.jpeg` | 168,257 |
| `V1015.jpeg` | 154,838 |
| `V1016.jpeg` | 439,703 |
| `V1017.jpeg` | 161,907 |
| `V1018.jpeg` | 140,451 |
| `V1019.jpeg` | 147,754 |
| `V1020.jpeg` | 136,677 |
| `V1021.jpeg` | 146,958 |
| `V1022.jpeg` | 301,772 |
| `V1023.jpeg` | 173,258 |
| `V1024.jpeg` | 230,943 |
| `V1025.jpeg` | 153,436 |
| `V1026.jpeg` | 291,625 |
| `V1027.jpeg` | 178,634 |
| `V1028.jpeg` | 158,406 |
| `V1029.jpeg` | 170,017 |
| `V1030.jpeg` | 240,658 |
| `V1031.jpeg` | 155,919 |
| `V1032.jpeg` | 186,010 |
| `V1033.jpeg` | 293,376 |
| `V1034.jpeg` | 338,388 |
| `V1035.jpeg` | 144,718 |
| `V1036.jpeg` | 165,222 |
| `V1037.jpeg` | 193,722 |
| `V1038.jpeg` | 158,722 |
| `V1039.jpeg` | 122,336 |
| `V1040.jpeg` | 140,296 |
| `V1041.jpeg` | 255,221 |
| `V1042.jpeg` | 156,809 |
| `V1043.jpeg` | 142,306 |
| `V1044.jpeg` | 161,380 |
| `V1045.jpeg` | 260,260 |
| `V1046.jpeg` | 139,243 |
| `V1047.jpeg` | 134,554 |
| `V1048.jpeg` | 140,887 |
| `VF1001.jpeg` | 311,411 |
| `VF1002.jpeg` | 330,990 |

## `screenshots/`

| File | Size (bytes) | Purpose |
|---|---:|---|
| `landing.png` | 197,305 | Marketing screenshot — landing page |
| `cart.png` | 399,307 | Marketing screenshot — cart |
| `shop.png` | 2,449,785 | Marketing screenshot — shop |
| `portals.png` | 374,398 | Marketing screenshot — user/admin portals |
| `features.png` | 222,175 | Marketing screenshot — features |
| `user_dash.png` | 411,327 | Marketing screenshot — user dashboard |
| `orders.png` | 378,271 | Marketing screenshot — orders (user) |
| `admin_dash.png` | 413,780 | Marketing screenshot — admin dashboard |
| `admin_orders.png` | 468,085 | Marketing screenshot — admin orders |
| `admin_analytics.png` | 444,027 | Marketing screenshot — admin analytics |

## Totals

| Directory | Files |
|---|---:|
| (root) | 2 |
| `css/` | 1 |
| `fonts/` | 2 |
| `icons/` | 6 |
| `images/` | 1 |
| `product_images/` | 50 |
| `screenshots/` | 10 |
| **Total** | **72** |

**Total: 72 files, 17,191,538 bytes** (this file, `ASSETS.md`, is not counted above — it was added after the copy).

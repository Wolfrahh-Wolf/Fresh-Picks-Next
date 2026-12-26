# UI Legacy-Replica Map — Fresh Picks (legacy Flask → Next.js) — SCOPE-ADJUSTED 2026-12-25

> Provenance: produced by `explore` (session ses_d5395e2a3ffetzpjIiacrgo4NF, 2026-12-25; ~75 read/grep/glob ops across both trees), persisted verbatim by the coordinator (explore toolset is read-only). Task: `.agents/tasks/ui-legacy-replica-audit.md`.

**Path convention:** relative to `D:\CodeBase\Fresh-Picks-Next-New\`. Legacy tree READ-ONLY (nested `.git` untouched; its AGENTS.md informational only).
**Scope ruling (verbatim, 2026-12-25):** *"Note, some of the missing pages will be made in next modules, please ignore them."* → missing pages OUT; existing-pages parity + CSS architecture + AGENTS.md note IN; `/admin/orders` = brief factual verdict only; link fate = plan-review decision.

## 1. Route ↔ Template Map (both directions)

Legacy routes: `legacy-fresh-picks/app/main_routes.py` L616–698. Legacy templates on disk: 17 page templates + 4 email templates (`templates/emails/`: password_reset, otp_register, otp_password_change, otp_cancel_order — not routes/pages; Next counterpart `src/templates/emails` exists per audit record; email parity out of page-audit scope). Next route inventory: 13 `page.tsx` (glob-verified).

| Legacy route | Legacy template | Next route | Next files | Verdict |
|---|---|---|---|---|
| `/` | `index.html` (810 L) | `/` | `src/app/page.tsx` (732 L) | EXISTS — icon parity ✓, styles missing (D-1), icon entity bug (D-24) |
| `/presentation` | `presentation.html` | `/presentation` | `src/app/presentation/page.tsx` (54 L) | EXISTS — unstyled + content-simplified (D-2) |
| `/login/<role>` | `login.html` | `/login/[role]` | `src/app/login/[role]/page.tsx` (215 L) | EXISTS — flow changed (D-8, API-intentional) |
| `/register` | `register.html` | `/register` | `src/app/register/page.tsx` (261 L) | EXISTS — OTP 4→6 digit intentional (`docs/API-CONTRACTS.md:118`) |
| `/dashboard` | `user_home.html` (257 L) | `/dashboard` | `src/app/dashboard/page.tsx` (218 L) | EXISTS — **confirmed present** (ruling asked); content/icon drift (D-9) |
| `/profile` | `profile.html` | `/profile` | `src/app/profile/page.tsx` | EXISTS — edit model changed (D-10) |
| `/security` | `security.html` | `/settings/security` | `src/app/settings/security/page.tsx` | EXISTS — route renamed; strength bar + icons lost (D-7) |
| `/reset-password` | `reset_password.html` | `/reset-password` | `src/app/reset-password/page.tsx` (168 L) | EXISTS — strength bar + icons lost (D-6) |
| `/shop` | `shop.html` (1391 L) | `/shop` | `shop/page.tsx` + `ShopPageClient.tsx` (689 L) | STRONG PARITY (icons/CSS/progress bar 1:1) |
| `/cart` | `cart.html` | `/cart` | `cart/page.tsx` + `CartPageClient.tsx` + 6 components | REBUILT inline (D-11, D-5) |
| `/orders` | `user_orders.html` | `/orders` | `orders/page.tsx` + `OrdersPageClient.tsx` | STRONG PARITY (best-ported family) |
| `/admin/inventory` | `admin_inventory.html` | `/admin/inventory` | `admin/inventory/page.tsx` + `AdminInventoryClient.tsx` | PARTIAL — editing missing (D-3); page EXISTS so in scope |
| `/admin/dashboard` | `admin_dash.html` (356 L) | — | — | **MISSING — future module (out of scope per user ruling 2026-12-25)** |
| `/admin/users` | `admin_users.html` (~500 L) | — | — | **MISSING — future module (out of scope per user ruling 2026-12-25)** |
| `/admin/orders` | `admin_orders.html` (1070 L) | — | — | **MISSING — future module (out of scope per user ruling 2026-12-25)**; verdict §5 |
| `/admin/analytics` | `admin_analytics.html` (1300+ L) | — | — | **MISSING — future module (out of scope per user ruling 2026-12-25)** |
| (none — JS logout) | — | `/logout` | `src/app/logout/page.tsx` | Next-only page |

**Actual missing set confirmed (ruling asked):** exactly the 4 admin templates. `user_home`→`/dashboard` and `index`→`/` both EXIST in Next. E2E coverage: shop/auth/profile/orders/checkout/session specs exist; none for landing/presentation/admin.

## 2. Page-Family Inventory (6 dimensions — EXISTING pages only)

### 2.1 Landing `/` — icon parity ✓, CSS missing, one wrong icon entity
- **Icons: FULL PARITY.** Every `bi-*` class in legacy `index.html` (46 usages: basket3-fill L377, rocket-takeoff L390, chevron-double-down L396, key/key-fill L417/420+733/736, shield-lock L488, cart-check L513, window-stack L539, 10 feat-icons L544–593, diagram-3-fill L610, diagram-2 L615/618, arrow-repeat L627/630, cloud-fill L650, server L655, cpu-fill L658/715, database(-fill) L667/670, cloud-upload L679, cloud-arrow-up-fill L682, send(-fill) L691/694, incognito L721/724, envelope-paper(-fill) L750/753, envelope-check(-fill) L762/765, credit-card(-fill) L774/777, file-earmark-pdf(-fill) L786/789, person-plus L805) has a 1:1 counterpart in `src/app/page.tsx` (L20–726, list-verified both directions).
- **Portal cards: structural parity ✓** — portal-card/portal-icon/card-title/card-text/badges (bg-danger "Staff Only" `page.tsx:209-214` ↔ `index.html:484-485`; bg-success "Customer" L247-252 ↔ L509-510, both `#1E1E1E !important`)/btn-full+bi buttons (L216-222/254-260 ↔ L487-489/512-514)/onclick+role+tabIndex+key handlers (L194-200/232-238 ↔ L473-476/498-501). Classes styled: `globals.css:195` (.portal-card), `:208` (.portal-icon), `:253` (.btn-full).
- **D-24 (NEW):** user portal icon `&#128756;` (`page.tsx:241`) = U+1F6F4 🛴 SCOOTER ≠ legacy 🛒 (`index.html:503`, U+1F6D2 = `&#128722;`). Admin portal `&#128737;` (L203) = U+1F6E1 🛡 = legacy 🛡️ base glyph (VS16 absent — visually equivalent).
- **Styles: ~25 `lp-*` classes undefined anywhere** (`page.tsx:18-463+`; grep 0 defs in globals.css/src-css/public-css) → D-1 HIGH. Legacy source block `index.html:9-357` (lp-float L30, lp-bounce L128, lp-eng-card accent variants incl. `#e67e22`/`#8b5cf6` L311–321, responsive L345–357). Animations lp-float/lp-bounce unported.
- Fonts: parity (`globals.css:16` = legacy `static/css/dark-theme.css:51-52`).

### 2.2 Presentation `/presentation`
- `presentation/page.tsx:22-33`: `presentation-*` classes undefined (grep 0) → D-2 HIGH. Only 2 of ~35 legacy bi icons kept (basket3-fill L24, rocket-takeoff L33); ~33 dropped (pres-icon set, unified-card, DSA/engineering sections — `presentation.html:214-427`) = content simplification; confirm DESIGN.md S2/OQ-7 intent covers icon reduction. Legacy styles `presentation.html:8-204` incl. `@keyframes float` L38 unported.

### 2.3 Auth family (login / register / reset-password / security)
- Legacy page classes `auth-wrapper/auth-card/auth-header` (login.html:8-38, 440px card; register.html:7-38, 520px), `reset-wrapper/reset-card` + 4-tier strength bar (`reset_password.html:33-57`, JS L166-204), security 4-segment bar (`security.html:118-129`) — **none ported** (grep 0 in all Next CSS).
- Next rebuilds inline with hardcoded hex: login card 420px `#252526/#3e3e42/#007acc` (`login/[role]/page.tsx:45-47`); register OTP input `#2d2d30/#3e3e42` (`register/page.tsx:222`); security success `#28a745` (`settings/security/page.tsx:192`).
- **Icons dropped across the family (grep: zero `bi-*` in login/register/reset-password pages; security keeps only bi-check-circle L192):** login loses 🛡️/🛒 role emoji (L72) + bi-person/bi-lock/bi-box-arrow-in-right/bi-key/bi-arrow-left/bi-shield-lock (L104-159); register loses ~15 label/button icons (L66-264); reset loses bi-lock/lock-fill/key/arrow-left/check-circle (L81-128); security loses ~12 (L11-270).
- Login flow: legacy single-step → Next two-step OTP (`page.tsx:7-9,35,133` → `/api/auth/verify-otp`, login branch exists: `verify-otp/route.ts:7,187`; `API-CONTRACTS.md:54,96-101`) — intentional, API-driven. Register OTP 4→6 digit intentional (`API-CONTRACTS.md:118`); resend kept (`register/page.tsx:231`).
- States: login/register have error+loading states; reset/security lack live strength validation.

### 2.4 Dashboard `/dashboard`
- Legacy `user_home.html`: welcome-banner+fade-in (L29), bi-hand-wave (L33 — **broken legacy icon**, D-18), Online badge bi-circle-fill (L39), subtitle (L36), 3 stat cards emoji 🛒📦👤 + coloured borders (L47-88), Account Information (L94-149: bi-person-circle/bi-person/bi-box-arrow-right), Quick Actions bi-lightning-charge (L155) + red Security card bi-shield-lock-fill/bi-arrow-right (L162-186) + Sign Out card (L191-210), live fetch (L224-241), logout (L244-254).
- Next: welcome-banner ✓ (styled `public/css/dark-theme.css:366`), **3 bi icons only** (bi-shop/bi-box-seam/bi-person-circle L113/130/147 = emoji swap), hardcoded hex (L70-208), added loading spinner (L68-76) + error alert (L81-85) — legacy has neither (server-rendered). **Dropped:** Online badge, subtitle, bi-lightning-charge, Security card (+icons), bi-person, bi-box-arrow-right, stat-card hover. Logout → `/login/user` (L65) vs legacy → `/` (L252). **UPDATE 2026-12-26 (UI-3 screenshot verification — STALE ENTRY):** tester pixel-adjudication found all listed "Dropped" items PRESENT in the current app/capture (`screenshots/11-dashboard.png`; legacy `user_dash.png` is itself cropped at EMAIL — `user_home.html:132/140` confirms Account Status + View Full Profile) — this entry no longer reflects the app; do not seed findings from it.

### 2.5 Shop `/shop` — strong parity (confirmed at icon level)
- CSS: all key classes in globals.css (category-pill :493, veg-card :534, card-img-wrap :553 hover-zoom :571, inv-img-placeholder :575, card-tag-badge :586, oos-overlay :601, validity-chip :627, veg-card-body :619, qty-btn :640, custom-gram-input :664, spinner-lg :873, cat-section-header/title/count :698/:721/:729, cat-chevron :739, cat-grid-wrap :749, input-group-text :889, toast-show :867; responsive :769-844 ↔ shop.html:345-374/582-584).
- Icons: **full parity** — CAT_ICONS identical (`ShopPageClient.tsx:39-47` ↔ `shop.html:792-800`: bi-circle/leaf/tree/flower2/egg/grid-1x2/apple/subtract/asterisk); bi-grid pill, bi-tag, bi-chevron-down, bi-basket, bi-cart3, bi-info-circle, bi-search, bi-x-circle, bi-exclamation-triangle-fill, check/x-circle-fill toasts, bi-cart-plus, bi-box-seam, bi-calendar2-check all 1:1. Micro-additive: bi-tags in category section header (`ShopPageClient.tsx:476`; legacy header has no icon).
- Min-order progress bar parity (`ShopPageClient.tsx:297-328` ↔ `shop.html:627,770,1444`). Product images: `/product_images/{veg_id}.jpeg` (`ShopPageClient.tsx:498`, served via `src/app/product_images/[filename]/route.ts` + `proxy.ts:38`) ↔ legacy `/static/product_images/{veg_id}.jpeg` (`shop.html:1048`); 50 files mirrored both sides (V1001–V1048, VF1001–VF1002; `.jpeg` glob-verified).

### 2.6 Cart `/cart` — rebuilt, zero icon parity
- Legacy `cart.html` uses ~24 distinct bi icons (arrow-left, cart3, clock-history, list-ul, gift/gift-fill, receipt, arrow-right, truck, check-circle-fill slot-checks ×3, eye, file-earmark-text, basket3-fill, shield-check, envelope-check, download, basket, exclamation-triangle(-fill), arrow-repeat, x-circle, trash3, info-circle-fill, chevron-down — L478–1887).
- **Next cart components contain ZERO `bi-*` classes** (src-wide grep: no cart file appears) — emoji/text substitutes: 🎉 (`CartProgress.tsx:32`), slot emoji 🌅☀️🌙 kept (`CheckoutFlow.tsx:192-194`), veg dot (`CartItemRow.tsx:81-92`), steppers kept (L113-173).
- Lost structurally: sticky summary (`cart.html:169`), toast system (L88-124), step-pill bar (L48-84), unconfirmed badge (L221). `cart-progress-pulse`/fpPulse (L41/45/1262) → renamed `fp-pulse-green` (`globals.css:415`, `docs/DESIGN.md:397-398`) but applied nowhere (D-14).
- **D-5:** `checkout-spinner` border+spin exist ONLY in orphaned `src/css/dark-theme.css:110-122`; inline sets width/height only (`CheckoutFlow.tsx:356,365`) → spinner invisible in payment/verifying steps. Razorpay wizard 4-step, SDK `checkout.razorpay.com` (L92), theme #007acc (L178).

### 2.7 Orders `/orders` — strong parity (best-ported family)
- `globals.css:935-1217` faithfully ports `user_orders.html:131-290` (order-track-card/header/body :941/:953, status-art :991, tracker-step/dot :1040-1075, deliveredPulse :1090 ↔ legacy :244, pulseDot :1110 ↔ :257, fp-invoice-table :1142+; scoping comment :937).
- Icons: **full parity** — TRACKER_STEPS identical (`OrdersPageClient.tsx:125-127` ↔ `user_orders.html:385-387`: bi-receipt/bi-bicycle/bi-house-check), done→bi-check-lg logic identical (L514 ↔ L433), plus bi-clock/bi-currency-rupee/bi-list-ul/bi-download/bi-x-circle/bi-box-seam/bi-exclamation-circle/bi-shield-lock/bi-arrow-repeat/bi-x/check-circle-fill 1:1; additive bi-envelope Email Receipt button (L684, documented deviation).
- Six documented deviations `OrdersPageClient.tsx:11-28` (API order, React modals, empty state, date format, additive receipt button, no parallel profile fetch). STATUS_META emojis 🛒🛵✅❌ + badge hex (L90-99). welcome-banner (L752).

### 2.8 Profile
- Legacy per-field inline pencil edit (`pf-edit-btn/pf-inline-edit/pf-save-btn/pf-cancel-btn`, `profile.html:6-67`, applied L129-165, JS L334-337) + ~10 bi icons (pencil-fill ×8, person-circle, person-badge, shield-lock*, arrow-*, house, x-circle, check-lg) — **none ported** (grep 0).
- Next: whole-form edit toggle (`profile/page.tsx:27-35`), GET `/api/users/me` + PATCH (`:9`). Structural change (D-10); functionality preserved. Zero icons.

### 2.9 Security `/settings/security`
- Legacy: red bi-shield-lock-fill heading (L19), role-aware subtitle (L24), 4-segment strength bar (L118-129), 2-step → OTP modal (mono otp-field L244-248, L194-248), ~13 bi icons.
- Next: 3-step state machine (`page.tsx:27`), logout card (OQ-2, L14), only bi-check-circle success icon (L192). Strength bar lost (D-7); route renamed.

### 2.10 Admin inventory (EXISTS — in scope)
- Legacy: two-column `inv-layout/inv-sidebar` (L13-33), sidebar icons (bi-boxes/gift/basket3/grid-fill/tag/search), **editable cells + PATCH** `/api/products/<veg_id>` + `/api/promo-items/<vf_id>` (L590-592, L988-1086), stock-bar re-render, quick-add `bi-plus-circle` (L885/958), load via `/api/admin/inventory` (L611-619), product images (L823).
- Next: server-fetch (`admin/inventory/page.tsx:31-68`, revalidate 60) → `AdminInventoryClient.tsx` **read-only** (header L8 claims editable cells — false, D-23; L271 "Ready for future editable-cell save toasts"). Kept icons: search/gift/inbox/exclamation-triangle-fill; swaps: bi-boxes→bi-box-seam (L83), bi-tag→bi-tags (L113); sidebar + quick-add absent. Product-image path parity ✓.

### 2.11 Shared chrome
- `layout.tsx`: bootstrap.min.css (:23) → bootstrap-icons.min.css (:29) → dark-theme.css (:33), skip-link (:43), footer bi-basket3-fill (:52 ↔ base.html:199), bundle defer (:69 ↔ base.html:213), favicons public/favicon.svg+ico exist but without legacy `?v=` (D-17; base.html:21-22). No next/font — system stacks (parity).
- `Navbar.tsx` (212 L): legacy navbar icons all kept 1:1 (basket3-fill brand :54, shop :81, cart3 :86, box-seam :96, receipt :101, people :106, bar-chart-line :111, speedometer2 :130, person-circle :144, box-seam :153, box-arrow-right :176, box-arrow-in-right :190, person-plus :199 ↔ base.html:83-172) + additive bi-gear Settings link (:160-166 → /settings/security; legacy has no Settings nav item) + a11y aria-hidden. **Forward links to missing pages: :100 /admin/orders, :105 /admin/users, :110 /admin/analytics, :126 /admin/dashboard** (fate = plan review; §5).
- Root `page.tsx` "Administrative Controls" cards: /admin/dashboard (:348), /admin/inventory (:359), /admin/orders (:370), /admin/users (:381), /admin/analytics (:392) — 4 of 5 point to missing pages (fate = plan review).

## 3. Divergence List (existing pages; IDs stable vs prior draft)

| # | Class | Severity | Finding | Evidence |
|---|---|---|---|---|
| D-1 | typography/colour/animation | **HIGH** | ~25 `lp-*` landing styles never ported; hero/features/engineering render unstyled (icons themselves fully ported) | `page.tsx:18+`; `index.html:9-357`; 0 defs any Next CSS |
| D-2 | typography/animation/structure | **HIGH** | `presentation-*` never ported; ~33/35 legacy icons dropped (content simplification — confirm intent) | `presentation/page.tsx:22-33`; `presentation.html:8-204,214-427` |
| D-3 | structural (feature) | **HIGH** | Admin-inventory editing absent (read-only); sidebar not ported; boxes→box-seam / tag→tags swaps; quick-add absent | `admin_inventory.html:988-1086` vs `AdminInventoryClient.tsx:83,113,271` |
| ~~D-4~~ | — | **REMOVED** | Out of scope per ruling 2026-12-25 (missing pages = future modules). Forward-link facts → §5; fate = plan review | — |
| D-5 | state gap | MEDIUM | `checkout-spinner` invisible — styles only in orphaned CSS | `src/css/dark-theme.css:110-122`; `CheckoutFlow.tsx:356,365` |
| D-6 | state gap | MEDIUM | Reset-password strength bar lost + all 5 legacy bi icons dropped | `reset_password.html:33-57,81-128` vs page |
| D-7 | state gap | MEDIUM | Security strength bar lost + ~12 bi icons dropped | `security.html:118-129` vs page |
| D-8 | structural (intentional) | MEDIUM | Login rebuild: 2-step OTP (API-intentional); role emoji + 6 bi icons dropped; card 440→420px; register ~15 icons dropped | `login.html:72,104-159`; `register.html:66-264` vs Next pages |
| D-9 | icons/structure | MEDIUM | Dashboard emoji→bi swap; Online badge/subtitle/Security card/lightning-charge/person/box-arrow-right dropped; hardcoded hex | `user_home.html:36-40,47-88,155-210` vs `dashboard/page.tsx:89-214` |
| D-10 | structural | MEDIUM | Profile inline per-field edit → form toggle; ~10 bi icons dropped | `profile.html:6-67,129-165` vs `profile/page.tsx:27-35` |
| ~~D-11~~ | structural | **RESOLVED** | Cart rebuilt: sticky summary/toast/step-pill/unconfirmed-badge lost; **zero bi icons vs ~24 legacy** (emoji/text substitutes) — **CLOSED 2026-12-25**: UI-1 (`772d79d`) restored the cart replica across all six parity dimensions; UI-2 (`ec422bc`) revived the review step (STATE 3 invoice-preview) + `cart-unconfirmed-badge` verbatim + DP-9 `#pageTitle` swap; residual slot-step gaps (cart.html:627-681) tracked separately — user decision pending | `cart.html:88-124,169,48-84,221,478-1887` vs cart components |
| D-12 | colour drift | MEDIUM | Hardcoded hex instead of CSS vars (dashboard/login/register/profile/security); values match tokens — drift risk | `dashboard/page.tsx:70-208`; `login:45-47`; `register:222`; `security:192` |
| D-13 | colour drift | MEDIUM | `--text-muted` a11y fix (#9e9e9e) claimed in comment, NOT applied (actual #858585 = legacy) | `globals.css:473-475` vs `:11` |
| D-24 | **icons (NEW)** | MEDIUM | **User Portal icon entity wrong: `&#128756;` = U+1F6F4 🛴 SCOOTER vs legacy 🛒 U+1F6D2 (`&#128722;`)** — front-door icon swap; admin portal 🛡 base glyph OK (VS16 absent, no-op) | `page.tsx:241` vs `index.html:503`; websearch-confirmed U+1F6F4=SCOOTER |
| D-14 | animation gap | LOW | `fp-pulse-green` defined but unused; cart pulse lost | `globals.css:415`; `cart.html:45,1262`; `CartProgress.tsx:32` |
| D-15 | CSS hygiene | LOW | Duplicate `@keyframes spin` | `globals.css:361`+`:882` |
| D-16 | CSS hygiene | LOW | Two `:root` schemes (`--bg-primary` vs `--bg-main`; same values) | `globals.css:2-21`; `public/css/dark-theme.css:28-48` |
| D-17 | asset drift | LOW | Favicon files present; legacy `?v=` cache-bust dropped | `layout.tsx:38,40` vs `base.html:21-22` |
| D-18 | icon fix (not gap) | LOW | `bi-hand-wave` absent from font 1.11.3 — legacy rendered blank (bug); both sides same version (`base.html:17` CDN = vendored) so never rendered in legacy either; Next correctly omits | `user_home.html:33`; 0 grep matches |
| D-19 | animation gap | LOW | stat-card-link hover lost | `user_home.html:49` vs `dashboard/page.tsx:101-153` |
| D-20 | visual detail | LOW | slot-card.selected glow + order-confirmed shadow lost (inline borders cover selection) | `src/css/dark-theme.css:99-102,125-128` (orphaned) |
| D-21 | dead code | LOW | Orphaned `src/css/dark-theme.css` (129 L, unimported) | only `layout.tsx:33` links public copy |
| D-22 | dead code | LOW | `public/js/ui-helpers.js` + `receipt.js` unreferenced from src/ | prior grep |
| D-23 | docs drift | LOW | `AdminInventoryClient.tsx:8` comment claims editable cells that don't exist | vs `:271` |

## 3b. Icon / Asset Audit — Existing Pages (ruling point 3)

**Font availability (closure):** legacy loads `bootstrap-icons@1.11.3` from jsDelivr (`base.html:17`); Next vendored the same version (`public/css/bootstrap-icons.min.css`, npm dep). Therefore every icon legacy rendered with a glyph exists in Next's font. The only font-level absence is `bi-hand-wave` (0 grep matches — legacy bug, D-18). No other font gaps.

**Usage-level audit (legacy → Next):**

| Page family | Legacy icons | Next status | Verdict |
|---|---|---|---|
| Landing | 46 usages / ~40 distinct | all ported 1:1 + portal emoji spans | ✓ parity **except D-24 scooter entity** |
| Presentation | ~35 | 2 kept (basket3-fill, rocket-takeoff) | ✗ ~33 dropped (D-2) |
| Login | 6 bi + 🛡️/🛒 emoji | 0 | ✗ all dropped (D-8) |
| Register | ~15 | 0 | ✗ all dropped |
| Reset-password | 5 | 0 | ✗ all dropped (D-6) |
| Profile | ~10 | 0 | ✗ all dropped (D-10) |
| Security | ~13 | 1 (check-circle success) | ✗ ~12 dropped (D-7) |
| Dashboard | 8 bi (1 broken) + 3 emoji | 3 bi (swapped) | ✗ swap + drops (D-9); hand-wave N/A (D-18) |
| Shop | ~22 | ~22, CAT_ICONS identical | ✓ parity (+bi-tags header micro-add) |
| Cart | ~24 | 0 bi (emoji/text) | ✗ all dropped (D-11) |
| Orders | ~16 | ~17 (parity + additive envelope) | ✓ parity |
| Admin inventory | ~16 | 6 kept + 2 swaps; sidebar absent | partial (D-3) |
| Navbar/footer | 13 + footer | all kept + additive bi-gear Settings | ✓ parity + additive |

**Images/logos/fonts:** product images ✓ parity (`.jpeg` naming both sides; route-served in Next; 50 mirrored files). Favicons ✓ files present (`public/favicon.svg`+`.ico`), `?v=` dropped (D-17). Logo: `logo.png` present both sides but unused in live UI (legacy brand = bi-basket3-fill; only commented ref `cart.html:1438`) ✓. Fonts ✓ parity (system-stack tokens; DejaVu pair PDF-engine-only; emails Arial both sides).

## 4. CSS Architecture Facts

- **Load order** (`layout.tsx`): globals.css imported at build (:2); `<head>` links: bootstrap.min.css (:23) → bootstrap-icons.min.css (:29) → dark-theme.css (:33). All local (DESIGN.md rule 5, no CDN) (:19,25,67). Bundle JS deferred (:69). No next/font.
- **`src/app/globals.css` (1217 L):** tokens (:2-21), reset/typography (:26-45), a11y additions legacy lacks (skip-link, reduced-motion — OQ-6), portal (:195/:208/:253), shop/inventory (:493-889), orders block (:935-1217, leak-prevention comment :937). Keyframes: spin ×2, fadeIn, pulse, slideInRight, fp-pulse-green (unused), deliveredPulse, pulseDot. **Absent:** lp-*, presentation-*, auth-*, pf-*, strength-*, cart-progress-*.
- **`public/css/dark-theme.css` (530 L):** faithful legacy port — --bg-main scheme (:28-48), welcome-banner (:366), fade-in (:485), fp-pulse-green (:519), utilities.
- **`src/css/dark-theme.css` (129 L):** ORPHANED — cart hooks (:22-79), reduced-motion (:83-90), slot-card/checkout-step/**checkout-spinner**/order-confirmed (:95-128). Only real consequence: D-5.
- **Bootstrap customisation:** none beyond vendored files; `scripts/download-bootstrap.mjs` = no-op placeholder (npm deps bootstrap 5.3.2 / bootstrap-icons 1.11.3); population mechanism of public/css+public/js bootstrap files **unverified** (likely manual copy).
- **Legacy contrast:** CDN Bootstrap/icons + per-template `{% block extra_head %}` style blocks + one global dark-theme.css. Next globalised shop/orders/portal but **never the landing/presentation/auth/profile blocks** — root cause of D-1/D-2/D-6/D-7/D-10.

## 5. `/admin/orders` — Factual Verdict (≤5 lines, per ruling)

1. **(a) Record-vs-disk:** the M9 record's **SUPERSEDED Dec-19 section** lists the admin-orders page + 8 admin API routes as M9 deliverables (`module-9-orders-cancel-receipts.md:159,226-238,249,312-340` — explicitly marked "wrong tree; do NOT verify against these"); the **approved PD-1 scope** defers admin orders to M10 (L13–16, L110, gate 2026-12-24), and delivery evidence shows Step-6 commit `a0754ee` = exactly 4 files, no admin/orders (L377–379). Disk has no page → contradiction exists only if the superseded section is read as current; the page was never built in this tree.
2. **(b) API surface:** zero admin-order routes — `src/app/api/admin/` contains only `inventory/route.ts` (33-route glob); order-related routes are user-facing (`/api/orders/*`, `/api/checkout/*`).
3. **(c) References:** `/admin/orders` → exactly 2 in src (`Navbar.tsx:100`, `page.tsx:370`), 0 in tests. Fact note for the same plan-review decision: sibling forward links to the other 3 missing admin pages also exist (Navbar `:105`/`:110`/`:126`; root page `:348`/`:381`/`:392`).
4. Git history not trivially available (no shell tool); the record's reflog-verified commit chain (L377) suffices.
5. Link fate (keep/hide/reroute) = plan-review decision per ruling — not an explore call.

**OUT OF SCOPE — reference only (user ruling 2026-12-25).** Prior feature inventories kept verbatim-compact, not expanded: (1) `admin_dash.html` — welcome-banner, toast-in keyframe, 4 stat-card-link cards, Admin Information card. (2) `admin_users.html` — ud-header gradient, debounced search + filters, initial-avatar cards, status badges, details modal, `GET /api/admin/users`. (3) `admin_orders.html` — order tables, clock-badge, btn-dispatch/btn-deliver/btn-pdf, dispatch→deliver→PDF flow. (4) `admin_analytics.html` — an-header, KPI cards, status/slot progress bars, fleet panel, low-stock alert, `GET /api/admin/analytics` + recent-orders via `GET /api/admin/orders`, spin/shimmer keyframes.

## 6. AGENTS.md Note-Placement Suggestion (suggestion only — no edits made)

Root `AGENTS.md` `## Project` section: one bullet — "`legacy-fresh-picks/` is a read-only parity reference (nested git repo); never edit, commit, or treat its AGENTS.md as binding." Alternative: line in `docs/DESIGN.md` header. Coordinator/user decides. (The legacy tree's own AGENTS.md, re-injected this session, is informational only and was not actioned.)

## Unverified items (no shell/runtime tools)
- Git history of `src/app/admin/orders` (never-existed verdict rests on task records + disk state).
- Runtime/visual behaviour of all claims (static reading only) — incl. exact rendered glyph of D-24 scooter vs cart on target platforms.
- Population mechanism of `public/css/bootstrap*` + `public/js/bootstrap.bundle.min.js`.
- Whether `API-CONTRACTS.md:96-101` fully documents the two-step login OTP semantics.
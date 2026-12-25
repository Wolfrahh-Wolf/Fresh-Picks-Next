# 0007. CSS Architecture — Layered Global Theme + Per-Family CSS Modules

- Status: accepted
- Date: 2026-12-25
- Approved: 2026-12-25 at plan review, approved as proposed (user ruling recorded in `.agents/tasks/ui-legacy-replica-audit.md`, Decisions and approvals)

## Context

The Next UI must be a 100% replica of the legacy Flask UI across six dimensions (typography, fonts, colours, icons/images/logos, animations, UI states) — task `.agents/tasks/ui-legacy-replica-audit.md`, evidence map `.agents/tasks/ui-legacy-replica-map.md`. Current CSS state: a 1217-line `src/app/globals.css` (tokens + portal + shop + orders blocks), `public/css/dark-theme.css` (530-line faithful legacy port, `<link>`-loaded after vendored Bootstrap), and an orphaned, unimported `src/css/dark-theme.css` (129 lines — root cause of divergence D-5, the invisible checkout spinner). Root cause of the HIGH divergences D-1/D-2/D-6/D-7/D-10: the legacy per-template `{% block extra_head %}` style blocks (landing `lp-*`, `presentation-*`, `auth-*`, `pf-*`, `strength-*`) were never ported into any Next CSS file. The user demanded separation of concerns per industry-standard Next.js practice ("Do the most optimal one") with zero visual regression. Stack: Next.js 16.5.1 App Router, plain CSS (no Tailwind, no CSS-in-JS, no preprocessor); Bootstrap 5.3.2 + bootstrap-icons 1.11.3 vendored in `public/css` and `<link>`-loaded in the root layout (`src/app/layout.tsx:21-33`). Authoritative repo-local docs (`node_modules/next/dist/docs/app/getting-started/css.md`, installed version): CSS Modules locally scope styles (:258-288); global CSS is for "truly global" styles and is not removed between navigations (:364); `<link rel="stylesheet">` in a root layout is supported under React 19 (:418); CSS ordering follows import order and the final order must be verified with `next build` (:470-528). Context7 (`/vercel/next.js`, current docs — 16.5.1 match unverified) corroborates the same conventions.

## Decision drivers

- 100% legacy parity across the 6 dimensions; zero visual regression on strong-parity families (shop, orders, navbar/footer).
- Separation of concerns per Next.js 16.5.1 conventions (explicit user demand).
- The E2E suite asserts literal class selectors (`.cart-item-row`, `.checkout-step`, `.cat-section-header`, `.cat-grid-wrap`, `.order-track-card`, `.order-status-badge`, `.tracker-step`) — module hashing must not break them.
- No new dependencies; no server/auth/payments/CI changes; no-churn rule (frozen families stay frozen).

## Options considered

1. **Status-quo extension** — port the missing blocks into sectioned `globals.css`. Rejected: the monolith is the root cause of D-1/D-2 (per-template blocks fell through the cracks), it grows unbounded, and the user explicitly demanded better separation.
2. **Full CSS Modules migration** — move ALL page styles, including the shop/orders blocks, into modules. Rejected for this task: pure churn on green, E2E-covered, strong-parity families; regression risk without parity benefit (no-churn rule). Recorded as an optional follow-up task.
3. **Layered hybrid (ADOPTED)** — keep the global framework/theme layers untouched; colocated CSS Modules for every newly ported page-family style; `globals.css` slimmed to truly-global layers; shop/orders blocks frozen in `globals.css` for now.
4. **npm-package Bootstrap import in layout** (`import 'bootstrap/dist/css/bootstrap.min.css'`, css.md:384-418) — rejected for this task: the `public/` population mechanism is unverified (map §4), the current `<link>` mechanism works and is docs-supported (React 19, css.md:418), and swapping it risks cascade-order changes on strong-parity chrome with zero parity benefit. `scripts/download-bootstrap.mjs` being a no-op placeholder + the unverified population mechanism are recorded as follow-up observations (delivery config untouched by this task).

## Decision

Four layers:

1. **Framework (global, unchanged):** vendored `public/css/bootstrap.min.css` + `public/css/bootstrap-icons.min.css` via `<link>` in the root layout. Bootstrap utility/icon classes MUST stay global — legacy-parity markup and E2E selectors use them everywhere.
2. **Theme (global, faithful port):** `public/css/dark-theme.css` — legacy-faithful rules kept; its duplicate `:root` scheme (D-16) removed; tokens canonical in `globals.css`.
3. **Global app:** `src/app/globals.css` = design tokens (canonical), reset/typography, a11y (skip-link, reduced-motion), shared chrome, Bootstrap integration helpers, PLUS the frozen shop/inventory/orders blocks (section comments; migration deferred).
4. **Page families (new):** CSS Modules (`*.module.css`) colocated with the route directory, carrying every newly ported legacy per-template style (landing, presentation, auth family shared+per-page, dashboard, profile, cart/checkout, admin inventory). Conventions:
   - Legacy class names port 1:1; any class that E2E tests or external code depend on is declared with `:global()` so the literal DOM class name is preserved (e.g. `.cart-item-row`, `.checkout-step`).
   - IDs are not scoped by modules — legacy IDs (`#toastContainer`, `#productGrid`, …) stay as-is.
   - Module imports colocated with the owning component; final CSS order verified with `next build` (css.md:528).
   - Plain CSS only — no Tailwind, no CSS-in-JS, no preprocessor, no new dependencies.

## Consequences

- Resolves as part of the restructure: D-5 (checkout-spinner styles ported from the orphan into the cart module), D-14 (`fp-pulse-green` applied to cart progress per legacy `cart-progress-pulse`), D-15 (duplicate `@keyframes spin` deduped), D-16 (single token source), D-20 (slot-card glow + order-confirmed shadow ported to cart module), D-21 (orphan `src/css/dark-theme.css` deleted after cross-referencing its rules), D-22 (dead `public/js/ui-helpers.js` + `receipt.js` removed).
- New page styles cannot leak across families; production builds code-split CSS per route.
- Two mechanisms coexist (globals blocks for frozen families vs modules for new ports) — documented here; full migration is an optional follow-up.
- DOM class attributes change on restyled surfaces (scoped names) — outside the 6 parity dimensions (visual output identical); E2E-coupled classes kept literal via `:global()`.

## Verification

- Per batch: typecheck, lint, vitest; family E2E where runtime is up (auth/profile/checkout/catalog/orders specs); build CSS-order check at B0 and final (`next build` output).
- Final: full build + Playwright stub-OFF suite; static computed-style/DOM audit table per changed family vs the legacy template CSS/markup (OQ-8 ruling 2026-12-25 — no legacy Flask runtime required; screenshot pairs are an optional bonus, never required); regression-watch spot checks (shop/orders/navbar/footer).
- Grep audits: zero hardcoded hex outside token definitions + recorded legacy literals (`#e67e22`/`#8b5cf6` landing accents); zero references to deleted files; managed AGENTS.md nextjs blocks byte-identical.
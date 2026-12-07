# 0002. pdfkit for order receipts over @react-pdf/renderer

- Status: accepted (2026-12-07, M3 plan gate)
- Date: 2026-12-04

## Context
Completed orders need a downloadable PDF receipt (customer order pages and admin order detail). Generation is purely server-side: a single-page text/table document with order number, line items, totals, and payment reference. `docs/TECH-STACK.md` locks `pdfkit 0.21.0`.

## Decision drivers
- Runs in plain Node with no browser runtime or WASM; small dependency tree; streams directly to a `Buffer`/response.
- No native binaries (consistent with the non-root alpine image, same driver as ADR 0001).
- The document is static and simple: no need for a declarative layout system.
- Font: **DejaVu TTF embedded via fontkit** (FR-023), committed to the repo (permissively licensed); no network font fetch at request time.

## Options considered
1. **@react-pdf/renderer** — rejected: it bundles pdfkit 0.21.0 itself, so it adds a React runtime and a layout/font-subsetting pipeline on top of the exact same PDF engine, for a path that only ever renders one static page.
2. **Headless Chrome / print-to-PDF** — rejected: adds a heavyweight runtime dependency and a slow, flaky render path for a text document.
3. **pdfkit** — selected: pure JS, stream-based, trivial to unit-test by asserting on the emitted PDF bytes.

## Decision
Use **pdfkit 0.21.0** behind a `ReceiptService` in `src/server/receipt` that renders the receipt from the order aggregate (fetched with the same eager query the order detail page uses, avoiding N+1 per N14/N19) and returns `application/pdf` bytes. The HTTP surface — `GET /api/orders/[id]/receipt` (owner/admin only, FR-023) and `POST /api/orders/[id]/receipt/email` (FR-024) — is defined in `docs/API-CONTRACTS.md`; authorization (order owner or admin) is enforced in the service, not the route handler. The email variant attaches the rendered PDF to a mailer message and **surfaces mailer failures to the caller** (no silent success, N26/F4).

## Consequences
- Positive: small, stable dependency; generation is a pure function of the order aggregate, trivially stubbable in tests.
- Positive: embedded TTF makes output deterministic across environments.
- Negative: layout is imperative (manual coordinates/flow) — acceptable for one fixed document; if the receipt grows complex, revisit.
- Negative: font file adds a few MB to the image (committed asset, not a build-time fetch).

## Verification
- Unit test: `ReceiptService` output starts with the `%PDF` magic bytes and contains the order number and each line item's name.
- Integration test: `GET` the receipt endpoint as owner and as admin (200), as another customer (403/404 per `docs/API-CONTRACTS.md`).
- E2E (Playwright): order detail page "Download receipt" yields a valid PDF file in the browser.

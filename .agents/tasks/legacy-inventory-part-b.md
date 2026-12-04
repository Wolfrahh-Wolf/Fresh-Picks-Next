# Legacy Inventory — Part B (config, scripts, migrations, tests, static, deployment, defect audit)

Source: read-only explore of `legacy-fresh-picks/` (Flask), 2026-12-04. Companion to Part A (`.agents/tasks/legacy-inventory-part-a.md`).
All 7 areas complete; only **static byte-sizes PARTIAL** (read-only sandbox had no fs stats) — implementer will compute real sizes when copying to `public/`.

## Area 1 — Configuration (COMPLETE)

| Source | Lines | Notes |
|---|---|---|
| `app/config.py` | 119 | `Config` base + dev/test/prod subclasses; `load_dotenv()` at import (l.14) |
| `.env.example` | 33 | 15 names documented (see gaps below) |
| `app/mail_service.py` l.21–32 | — | Reads `os.environ` **at import time** — second source of truth vs config (see N10) |

Env names consumed by `app/config.py` beyond the root config: `RAZORPAY_WEBHOOK_SECRET` (l.40), `FAVICON_VERSION` (l.51), `PASSWORD_RESET_TTL_MINUTES` def 15 (l.54), `REDIS_URL` (l.57), `MAILER_PROVIDER` smtp\|resend (l.64), `RESEND_API_KEY`/`RESEND_FROM` (l.65–66); constants `CACHE_DEFAULT_TIMEOUT=60`, `CACHE_KEY_PREFIX="fp"`.
- `SESSION_COOKIE_SECURE=True` unconditionally (l.26); dev bypass only via `FLASK_DEBUG=1|true` (`app/__init__.py:31`).
- `validate_config` hard-requires 6: `SECRET_KEY`, `SQLALCHEMY_DATABASE_URI`, `RAZORPAY_KEY_ID/SECRET`, `SMTP_EMAIL/APP_PASSWORD`.
- **Gap vs `.env.example`:** missing `RAZORPAY_WEBHOOK_SECRET`, `MAILER_PROVIDER`, `RESEND_API_KEY`, `RESEND_FROM`, `FAVICON_VERSION` (N12).

Full env name set (names only): SECRET_KEY, SQLALCHEMY_DATABASE_URI, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, SMTP_EMAIL, SMTP_APP_PASSWORD, SMTP_HOST, SMTP_PORT, SENDER_NAME, MAILER_PROVIDER, RESEND_API_KEY, RESEND_FROM, REDIS_URL, DATABASE_URL, DIRECT_URL, FAVICON_VERSION, OTP_TTL_MINUTES, PASSWORD_RESET_TTL_MINUTES, FLASK_DEBUG, PORT, ALEMBIC_ENV.

## Area 2 — Scripts (COMPLETE)

| File | Lines | Purpose | Flags |
|---|---|---|---|
| `scripts/redact.py` | 23 | Generic string-replace CLI | Exits 0 on missing file (silent no-op) |
| `scripts/rewrite-sendgrid-key.py` | 65 | `git filter-branch` on branch `test`; `subprocess` with `shell=True`; targets `docs/security-audit-checkout.md` | **Hardcoded live SendGrid key at l.12** (N6); rewrites branch history |
| `scripts/filter-sendgrid.sh` | 18 | Filter-branch helper | **Hardcoded key at l.3** (N6) |
| `scripts/tree-filter.sh` | 9 | Tree-rewrite helper | **Hardcoded key at l.3** (N6); external path `D:/CodeBase/Fresh-Picks-Deploy/scripts/redact.py` at l.8 (N29) |

- All three key-bearing files are git-history-rewriting utilities that still contain the secret they were meant to remove.
- `seed.py` (Part A F12): hardcoded pbkdf2 hashes + real PII — regenerate seed data for the new app.
- `flush_db.py`: wipes tables (ID-collision trigger, cf. F13).
- `generate_receipt.py`: root copy shadows `app/generate_receipt.py` (F8).

## Area 3 — Migrations (COMPLETE)

| Revision | Change |
|---|---|
| `7d2cabba4728` (base) | Full initial schema (all 9 tables) |
| `6242fe0cc8cd` | `orders.razorpay_payment_id` + unique `uq_orders_razorpay_payment_id` |
| `4691536daafa` (**HEAD**) | `users.reset_token_hash` String(128) + `reset_token_expires` + non-unique `ix_users_reset_token` |

- `migrations/env.py`: URL resolved from `app.config.config_by_name` via `ALEMBIC_ENV` (default `development`); fallback `sqlite:///freshpicks.db`.
- **N13 (medium):** `alembic.ini:8` `script_location = D:/CodeBase/Fresh-Picks-Deploy/migrations` — external absolute path to *another repo*; `alembic` CLI breaks on any fresh clone/CI.
- Chain is linear, no merges.

## Area 4 — Tests (COMPLETE)

| File | Lines | Covers |
|---|---|---|
| `tests/conftest.py` | 58 | Autouse env-clear; TestingConfig + in-memory SQLite app fixture |
| `tests/test_app_factory.py` | 76 | Factory bootstrapping |
| `tests/test_config.py` | 111 | Config values / `validate_config` |
| `tests/test_logging.py` | 23 | Logging setup |
| `tests/test_models.py` | 382 | CRUD + `to_dict` for all 9 models |
| `tests/test_password_reset.py` | 537 | AR-01…AR-15 + session invalidation |
| `tests/test_routes.py` | 134 | Health, products, cart smoke |
| `tests/test_security.py` | 52 | Basic security assertions |
| Root `test_api.py` | 11 | Print-only script, no assertions |
| Root `test_db.py` | 8 | Connectivity script, mislabelled "Supabase" |
| Root `test_mail.py` | 222 | Manual send script — **hardcoded real recipient at l.27 (PII, N30)**; l.170 builds bogus from-address from key segment |

- Coverage gap: **no tests for checkout/verify, webhook, admin APIs, receipt endpoints, or the OTP send path.**
- Hygiene: `conftest.py:44` unused `_db.engine_options`; l.19–21 duplicate RAZORPAY setenvs; `test_password_reset.py:30–32` dead query.

## Area 5 — Static Assets (names COMPLETE, sizes PARTIAL)

| Dir | Count | Contents |
|---|---|---|
| `static/css/` | 1 | `dark-theme.css` |
| `static/fonts/` | 2 | `DejaVuSans.ttf`, `DejaVuSans-Bold.ttf` (PDF engine deps, `app/generate_receipt.py:17-21`) |
| `static/icons/` | 6 | `icon_scooter`, `icon_phone`, `icon_phone_contact`, `icon_gift`, `icon_basket`, `icon_envelope` (`.png`) |
| `static/images/` | 1 | `logo.png` |
| `static/js/` | 2 | `ui-helpers.js`, `receipt.js` |
| `static/product_images/` | 50 | `V1001–V1048.jpeg` (48) + `VF1001/VF1002.jpeg` (freebies) — names mirror product IDs |
| `static/screenshots/` | 10 | Marketing PNGs (landing, cart, shop, portals, features, user_dash, orders, admin_dash, admin_orders, admin_analytics) |
| `static/` root | 2 | `favicon.ico`, `favicon.svg` (served with `?v=FAVICON_VERSION`) |

- Total 74 files. Freebie image names `VF1001/VF1002` match hardcoded IDs injected at checkout (`main_routes.py:1508-1511`).
- Byte sizes to be computed by implementer during copy to `public/` (for `public/ASSETS.md`).

## Area 6 — Deployment (COMPLETE)

| File | Key facts |
|---|---|
| `gunicorn.conf.py` | 2 workers × 4 threads, **no `preload_app`** → module state is per-process |
| `render.yaml` | Python service, `pip install -r requirements.txt`, start `gunicorn -c gunicorn.conf.py app:app`; Redis service (free plan, empty `ipAllowList`) |

- Declared envVars: `APP_SECRET_KEY`, `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `RAZORPAY_KEY_ID/SECRET`, `SMTP_EMAIL/APP_PASSWORD`, `SENDGRID_API_KEY`, `FLASK_DEBUG="false"`.
- **N11 (medium):** still missing `RAZORPAY_WEBHOOK_SECRET`, `MAILER_PROVIDER`, `RESEND_API_KEY`, `RESEND_FROM`, `FAVICON_VERSION` (in addition to F10's `SMTP_HOST/PORT`, `SENDER_NAME`, `OTP_TTL_MINUTES`) → webhook signature verification disabled in prod (`app/webhook_routes.py:22-30, 62-64`).
- Interaction: 2 workers break the in-process SSE listener list (N2) and duplicate the `_warm_cache` work per worker.

## Area 7 — New-Defect Audit (N1–N30, beyond F1–F14)

| # | Sev | Finding | Location |
|---|---|---|---|
| N1 | **high** | **Receipt IDOR:** download endpoint authenticates but never checks ownership; `_build_receipt_pdf` renders any `order_id` → any logged-in user can pull any order's PDF (name, phone, email, address). Sibling email endpoint *does* check (l.1923) | `main_routes.py:1890-1907`, `547-559` |
| N2 | **high** | **SSE stream per-worker:** `_order_listeners` is module-global `SimpleQueue` list; with 2 gunicorn workers, orders created in worker A never reach admin streams attached to worker B → stale dashboard | `main_routes.py:1605-1610, 1673-1686` |
| N3 | **high** | **Brute-forceable OTP:** 4-digit code (`randbelow(10000)`), verify has no attempt counter, non-constant-time compare; the *only* limiter in the app is password-reset-request (l.884) — all OTP send/verify + login are unlimited | `main_routes.py:275-276, 388-396, 884` |
| N4 | **high** | **Plaintext OTP written to log** on every flow start | `main_routes.py:350-353` |
| N5 | **high** | **Plaintext OTP stored in DB** (`String(10)`) | `models.py:236`; write `main_routes.py:340` |
| N6 | **high** | **Live SendGrid key hardcoded in 3 script files** (values not reproduced; rotate + purge history) | `scripts/rewrite-sendgrid-key.py:12`, `filter-sendgrid.sh:3`, `tree-filter.sh:3` |
| N7 | medium | **Password hash inside OTP payload** persisted in DB (registration) | `main_routes.py:346, 789-796` |
| N8 | medium | **Session invalidation inconsistent:** password *change* never increments `session_version` (reset-confirm does, l.976) → old sessions survive a change | `main_routes.py:1099-1137` vs `976` |
| N9 | medium | **Oversell:** no stock check on cart add or at checkout; stock only decremented, clamped at 0 | `main_routes.py:1237-1265, 1495-1556, 1556` |
| N10 | medium | **Mail config snapshotted from `os.environ` at import** (bypasses app.config; two sources of truth) + placeholder fallback sender `noreply@yourdomain.com` | `mail_service.py:21-32, 129` |
| N11 | medium | **render.yaml env omissions** (5 names — see Area 6) | `render.yaml:7-27` |
| N12 | medium | **`.env.example` omissions** (same 5 names) | `.env.example:1-33` vs `config.py:40, 51, 64-66` |
| N13 | medium | **`alembic.ini` points at external repo** — migrations unrunnable on fresh clone | `alembic.ini:8` |
| N14 | medium | **N+1:** `_enrich_order` does one DeliveryBoy query per order inside every admin list endpoint | `main_routes.py:583-594, 1654, 1665, 1850` |
| N15 | low | Per-request DB lookup in `before_request` session-version check (registered twice, cf. Part A) | `main_routes.py:85-97, 434-440, 454` |
| N16 | low | Delivery-boy assignment read-modify-write race; `last_assigned` committed **before** the order commit (orphan update on failure) | `main_routes.py:1404-1413` |
| N17 | low | Unvalidated `int()`/`float()` casts on JSON → unhandled `ValueError` 500s | `main_routes.py:1172-1174, 1202, 1239, 1286` |
| N18 | low | Profile PATCH: no email format or uniqueness validation | `main_routes.py:1021-1047` |
| N19 | low | Full-table OTP `DELETE`+`commit` on **every** OTP lookup | `main_routes.py:253-260, 366` |
| N20 | low | Analytics revenue sums **all** orders incl. cancelled | `main_routes.py:2037` |
| N21 | low | `db.create_all()` at startup (both entrypoints) races the alembic head → drift risk | `app/__init__.py:93`; `app.py:27` |
| N22 | low | ORM objects pickled into Redis (`_warm_cache` caches live `Order` instances; flask-caching default serializer) | `app/__init__.py:144-149`, `cache.py` |
| N23 | low | `DevelopmentConfig.SENDGRID_API_KEY = "dev-key"` default masks missing config | `config.py:73` |
| N24 | low | Dead code `_apply_freebies` (never called); freebie IDs `VF1001/VF1002` hardcoded in checkout | `main_routes.py:1325-1347, 1508-1511` |
| N25 | low | Cancellation never restores stock (user-OTP, admin, and webhook-failed paths) | `main_routes.py:1810-1811, 1831-1832`; `webhook_routes.py:136-149` |
| N26 | low | Receipt-mail failure swallowed post-commit: `receipt_err` set but never returned; user gets order with no receipt and no error | `main_routes.py:1567-1588` |
| N27 | low | Admin endpoints cached without session in key → a 403 response can be served to an admin for the TTL | `main_routes.py:1144, 1839, 2027` |
| N28 | low | Log file written into repo dir (ephemeral on Render); `ColoredFormatter` mutates `record.levelname` (cross-handler side effect) | `logging_setup.py:67-74, 40` |
| N29 | low | Hardcoded external absolute path (other repo) | `scripts/tree-filter.sh:8` |
| N30 | low | Test hygiene: real recipient PII in repo; bogus from-address built from key segment; dead query; unused fixture var; duplicate setenvs | `test_mail.py:27, 170`; `tests/test_password_reset.py:30-32`; `tests/conftest.py:44, 19-21` |

**Migration-relevant hot spots:** N1/N2/N8/N9/N10 are the ones a Next.js port must re-design (server actions/RSC auth, shared Redis pub-sub for live updates, uniform session invalidation, transactional stock check, single config source).

## Coverage statement
- **COMPLETE:** config, scripts, migrations, tests, deployment, defect audit (full `main_routes.py` 1–2076, all `app/*.py`, scripts, migrations, render/gunicorn).
- **PARTIAL:** static byte sizes (74 files) — will be computed by implementer during the `public/` copy.

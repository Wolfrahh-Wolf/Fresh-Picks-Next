# Legacy Inventory — Part A (routes, models, flows, UI, background, integrations, docs)

Source: read-only explore of `legacy-fresh-picks/` (Flask). Report by explore agent, 2026-12-04.
Read-only; no files changed. Feeds the migration plan (task: `.agents/tasks/flask-to-nextjs-migration.md`).

## 1. ROUTES
Blueprints: `main` (url_prefix=`''` — all pages + API), `webhook` (Razorpay). Entry `app.py` → `create_app(Config)`; dev `0.0.0.0:5000`, prod gunicorn `app:app` :8000.
SSE: `/api/admin/orders/stream` — per-listener `SimpleQueue`, 25 s keepalive, admin-only. CSRF: 18 JSON POST/PATCH routes are `@csrf.exempt`; webhook exempt (HMAC instead).

| # | Method | Path | BP | Auth | Purpose |
|---|---|---|---|---|---|
| 1 | GET | `/health` | main | public | Health/status/version (JSON) |
| 2 | GET | `/` | main | public | Landing page |
| 3 | GET | `/presentation` | main | public | Presentation page |
| 4 | GET | `/login/<role>` | main | public | Login form (role=user\|admin, default user) |
| 5 | GET | `/register` | main | public | Registration form |
| 6 | GET | `/dashboard` | main | user* | User home shell |
| 7 | GET | `/admin/dashboard` | main | admin* | Admin dashboard shell (SSE + toasts) |
| 8 | GET | `/profile` | main | user* | Profile page |
| 9 | GET | `/settings/security` | main | user* | Security settings page |
| 10 | GET | `/reset-password` | main | public | Password-reset form |
| 11 | GET | `/shop` | main | user* | Shop/browse page |
| 12 | GET | `/cart` | main | user* | Cart page |
| 13 | GET | `/orders` | main | user* | User order history |
| 14 | GET | `/admin/inventory` | main | admin* | Inventory management page |
| 15 | GET | `/admin/users` | main | admin* | User management page |
| 16 | GET | `/admin/orders` | main | admin* | Order management page |
| 17 | GET | `/admin/analytics` | main | admin* | Analytics page |
| 18 | GET | `/product_images/<filename>` | main | public | Serve product image (`static/product_images`) |
| 19 | POST | `/api/auth/login` | main | public | Authenticate user/admin → session |
| 20 | POST | `/api/auth/logout` | main | any | Clear session |
| 21 | POST | `/api/auth/register` | main | public | Start registration; send OTP email |
| 22 | POST | `/api/auth/register/verify` | main | public | Verify OTP → create user |
| 23 | POST | `/api/auth/register/resend-otp` | main | public | Resend registration OTP |
| 24 | POST | `/api/auth/password-reset/request` | main | public | Send reset email (no enumeration; 3/hr/email) |
| 25 | POST | `/api/auth/password-reset/confirm` | main | public | Reset password via token (15 min) |
| 26 | GET | `/api/admin/me` | main | admin | Current admin info |
| 27 | GET | `/api/users/me` | main | user | Current user profile |
| 28 | PATCH | `/api/users/me` | main | user | Update one profile field |
| 29 | POST | `/api/users/me/password/send-otp` | main | any | Start password-change OTP |
| 30 | POST | `/api/users/me/password/resend-otp` | main | any | Resend password-change OTP |
| 31 | PATCH | `/api/users/me/password` | main | any | Change password (old+new+OTP) |
| 32 | GET | `/api/admin/inventory` | main | admin | All products + free items (cache 60 s) |
| 33 | GET | `/api/products` | main | public | All products (cache 60 s) |
| 34 | PATCH | `/api/products/<veg_id>` | main | admin | Update stock/price/validity |
| 35 | PATCH | `/api/promo-items/<vf_id>` | main | admin | Update free-item stock |
| 36 | POST | `/api/cart/items` | main | user | Add/update cart item (409 if checkout pending) |
| 37 | GET | `/api/cart` | main | user | Cart items + total |
| 38 | PATCH | `/api/cart/items/<item_id>` | main | user | Update cart item qty |
| 39 | DELETE | `/api/cart/items/<item_id>` | main | user | Remove cart item |
| 40 | POST | `/api/checkout/razorpay-order` | main | user | Create Razorpay order (session 15 min) |
| 41 | POST | `/api/checkout/verify` | main | user | Verify signature+amount → create order |
| 42 | GET | `/api/orders` | main | user | User's orders (newest first) |
| 43 | GET | `/api/admin/orders/page-data` | main | admin | Slot-sorted enriched orders |
| 44 | GET | `/api/admin/orders` | main | admin | All orders (newest first) |
| 45 | GET | `/api/admin/orders/stream` | main | admin | SSE live new-order stream |
| 46 | PATCH | `/api/admin/orders/<order_id>/status` | main | admin | Set order status |
| 47 | POST | `/api/admin/orders/promote-slot` | main | admin | Promote orders to earlier slots |
| 48 | POST | `/api/orders/<order_id>/cancel/send-otp` | main | user | Start cancel-order OTP |
| 49 | POST | `/api/orders/<order_id>/cancel/verify` | main | user | Verify OTP → cancel order |
| 50 | DELETE | `/api/admin/orders/<order_id>` | main | admin | Delete order |
| 51 | GET | `/api/admin/orders/active` | main | admin | Active orders (cache 30 s) |
| 52 | POST | `/api/admin/cache/clear` | main | admin | Invalidate all cache keys |
| 53 | PATCH | `/api/admin/orders/<order_id>/agent` | main | admin | Assign delivery agent |
| 54 | GET | `/api/orders/<order_id>/receipt` | main | user/admin | Download PDF receipt |
| 55 | POST | `/api/orders/<order_id>/receipt/email` | main | user | Email receipt PDF (see F4) |
| 56 | GET | `/api/admin/users` | main | admin | List users |
| 57 | GET | `/api/admin/users/search` | main | admin | Search users |
| 58 | GET | `/api/admin/users/<user_id>` | main | admin | User detail |
| 59 | GET | `/api/admin/analytics` | main | admin | Analytics (cache 120 s) |
| 60 | POST | `/api/webhook/razorpay` | webhook | HMAC | Razorpay payment events (HMAC-SHA256) |

* No server-side gate on any page route — access enforced only by client JS (Finding F1). Auth legend: `public`=no session; `user`=logged-in user; `admin`=`session.role=="admin"`; `any`=any logged-in session.

## 2. MODELS (`app/models.py` — complete, 9 models)
| Model | Table | PK scheme | Notable fields / constraints |
|---|---|---|---|
| User | `users` | `U1001+` | username unique, email, password (pbkdf2), `session_version`, `reset_token_hash`+`reset_token_expires` |
| Admin | `admins` | `A1001+` | admin_name, username unique, email, password, `session_version` |
| Product | `products` | `V1001+` | `stock_g`, `price_per_1000g`, `validity_days` |
| FreeItem | `free_items` | `VF1001+` | `min_trigger_amt`, `free_qty_g`, `stock_g` |
| DeliveryBoy | `delivery_boys` | `D1001+` | `is_active`, `last_assigned` (boy = active, oldest `last_assigned`) |
| Order | `orders` | `ORD1001+` | `razorpay_payment_id` unique, status, slot, `total_amount`, FK user, FK delivery_boy |
| OrderItem | `order_items` | auto | FK order, `item_id` (veg/vf), `price_at_order` snapshot, qty, `is_free`, cascade + delete-orphan |
| CartItem | `cart_items` | auto | unique (`user_id`,`item_id`), qty |
| OTPVerification | `otp_verifications` | auto | `client_token`, `flow_key`, `full_key` unique, `expires_at`/`created_at` (float epoch), payload text |

## 3. USER FLOWS
- **Auth**: `POST /api/auth/login {username,password,role}` → session (user_id, role, username, `session_version`); `/logout` clears; version mismatch → 401 + session clear.
- **Register (OTP)**: register → OTP email (TTL 10 min) → verify → user created (U####); `resend-otp`; rate-limited.
- **Password reset**: request (email, no enumeration, 3/hr) → itsdangerous token (15 min) → confirm → set password, `session_version`++ (invalidates all sessions).
- **Password change (logged in)**: send-otp → resend-otp → PATCH old+new+otp; supports user and admin.
- **Shop → Cart → Checkout**: `/api/products` (public) → add/patch/delete cart (cart locked while checkout pending, 409) → `razorpay-order` (session `pending_rzp_order`, 15 min) → pay → `verify` (signature + amount cross-check) → order created (ORD####), stock decremented, freebies added if total ≥ ₹500.
- **Cancel order**: send-otp → verify → status `Cancelled`.
- **Receipts**: GET `/receipt` (FPDF2 PDF download), POST `/receipt/email` (via mail_service).
- **Admin**: order status / promote-slot / assign-agent / delete, inventory edits, user list/search/detail, analytics, cache clear, live SSE toasts.

## 4. UI
- 17 page templates (`templates/`, incl. `base.html`) + 4 email templates (`templates/emails/`: otp_register, otp_password_change, otp_cancel_order, password_reset).
- Stack: Bootstrap 5.3.2 + bootstrap-icons 1.11.3 (jsDelivr CDN); custom dark theme `static/css/dark-theme.css` (VS Code palette: bg `#1E1E1E`, accent `#007ACC`); vanilla JS in templates + `static/js/ui-helpers.js`, `receipt.js`.
- `base.html`: session-aware navbar from `localStorage` (user_id/role); logout intercept → `POST /api/auth/logout`; `{% block extra_scripts %}`.
- Only SSE consumer: `admin_dash.html:340` `new EventSource("/api/admin/orders/stream")` → order toast.
- Static: css, fonts (DejaVuSans ×2), `images/logo.png`, icons ×6, `product_images/` (served via route 18), screenshots ×11, favicon.

## 5. BACKGROUND BEHAVIOUR
- No scheduler/cron/background workers anywhere (zero grep hits for scheduler/apscheduler/threading/background_task).
- Startup: `db.create_all()` + cache warm-up of 4 keys (products 60 s, admin/inventory 60 s, orders/active 30 s, analytics 120 s).
- Module-level `app = create_app()` (`app/__init__.py:184`) → each gunicorn worker warms cache on (re)start; `max_requests=1000±50` forces periodic worker recycling.
- Cache: Redis (`REDIS_URL`) else in-proc `SimpleCache` (TTL 300, per-process → inconsistent across workers); write-through invalidation on stock/status changes.
- Expired OTP rows purged lazily (`_purge_expired_otps` on send), not by cron.
- gunicorn: 2 gthread workers × 4 threads, bind `0.0.0.0:$PORT:8000`, timeout 120.

## 6. INTEGRATIONS
| System | How used | Env var names (no values) |
|---|---|---|
| Razorpay | SDK lazy wrapper (`extensions.rzp_client`); checkout order, signature verify, webhook HMAC-SHA256 | RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET |
| Mail | Dual provider: Flask-Mail SMTP or Resend REST; `mail_service.send_otp_email`/`send_email` | MAILER_PROVIDER, SMTP_EMAIL, SMTP_APP_PASSWORD, SMTP_HOST, SMTP_PORT, SENDER_NAME, RESEND_API_KEY, RESEND_FROM |
| PostgreSQL | SQLAlchemy ORM; Alembic ×3 migrations | DATABASE_URL (pooler 6543), DIRECT_URL (5432, migrations) |
| Redis | Response cache (with in-proc fallback) | REDIS_URL |
| PDF | FPDF2 (`generate_receipt`) + DejaVu fonts | (none) |
| Deploy | Render (`render.yaml`): web `fresh-picks` (gunicorn) + free Redis `fresh-picks-redis` | (dashboard-set; see F10) |

## 7. LEGACY DOCS (`legacy-fresh-picks/docs/`)
| Doc | One-line summary |
|---|---|
| `PRD.md` | Empty scaffold (draft) — section headers only, no content |
| `ARCHITECTURE.md` | Draft — monolithic Flask on Render; Postgres+Redis+dual mail; password-reset trust boundary + quality targets |
| `DB.md` | Draft — Postgres/Supabase; 9 entities; table schemas |
| `DESIGN.md` | Draft — security-first + Bootstrap 5 dark theme + a11y principles; IA; password-reset flow |
| `API-CONTRACTS.md` | Draft — `/api/` conventions, SUCCESS/ERROR JSON, session auth, per-endpoint contracts |
| `MEMORY.md` | Durable facts: Render cold start ~30 s; checkout session 15 min; verify amount cross-check; no linter; (stale) "no pytest"; OTP 10 min; double app-create pitfall |
| `TASKS.md` | Index of tasks 001–007; all done except 007 password-reset (planned) |
| `security-audit-checkout.md` | 2026-11-27 Razorpay audit (OWASP/API Top 10) — critical: committed `.env` with live credentials |
| `adr/0000-template.md` | ADR template |
| `adr/0001-password-reset-token.md` | ADR (proposed) — itsdangerous-signed, single-use, 15-min TTL token; no account enumeration |

## Findings (Part A)
- **F1 (high)**: All 12 protected page routes (rows 6–9, 11–17) are `render_template` with **no server-side auth gate**; access enforced only by client JS (`base.html` localStorage). Data APIs are properly gated, but the HTML shell + inline context is reachable unauthenticated.
- **F2 (medium)**: `_check_session_version` is **defined twice** (L48, L407) and **registered twice** (`@bp.before_request` L47 + `bp.before_request(...)` L454) → both run per request. First is scoped to `/api/` only and 401s on missing account; second covers **all** paths (exempts login only) and passes missing accounts. Divergent, redundant.
- **F3 (low)**: Receipt download gate `if "user_id" not in session and session.get("role") != "admin"` is nonstandard (lets an admin-role session without `user_id` through); ownership is enforced downstream, so impact is limited but the expression is confusing.
- **F4 (high)**: `api_email_receipt` (row 55) references module-scope `app`, which is **not defined** in `main_routes.py` (only `current_app` is used elsewhere) → likely `NameError` at runtime.
- **F5 (high)**: Webhook `payment.succeeded` is an idempotent no-op (amount mismatch only logs); order creation depends entirely on the client calling `/api/checkout/verify`. If the client dies after payment, no order is created (only logged "for reconciliation").
- **F6 (note)**: Webhook `payment.failed` sets status `Cancelled` when order is still `Order Placed` (intended, but can cancel an order a user is still attempting to pay).
- **F7 (high, historical)**: Security audit reports a **committed `.env` with live credentials** (Razorpay test keys, SMTP app password, SendGrid key, `APP_SECRET_KEY`). No `.env` in current tree (only `.env.example`); values presumed to persist in git history.
- **F8 (medium)**: Root-level `models.py` (old User w/ SHA-256, no OTP/reset cols), `config.py`, `generate_receipt.py` **shadow** the `app/` versions — import risk if any tooling loads root modules; not authoritative.
- **F9 (low)**: SendGrid is a **dead dependency** (requirements.txt, `.env.example`, `render.yaml`, `scripts/rewrite-sendgrid-key.py`, `scripts/filter-sendgrid.sh`); mail code uses only SMTP/Resend.
- **F10 (medium)**: `render.yaml` env list **omits** RAZORPAY_WEBHOOK_SECRET, MAILER_PROVIDER, RESEND_API_KEY/FROM, SMTP_HOST/PORT, SENDER_NAME, OTP_TTL_MINUTES, PASSWORD_RESET_TTL_MINUTES, FAVICON_VERSION (assumed dashboard-set; missing webhook secret ⇒ webhooks silently rejected).
- **F11 (low)**: Doc/code mismatch — `MEMORY.md` claims "no pytest," but `tests/` holds 7 pytest modules (pytest 9.2.0, py3.14 `__pycache__`).
- **F12 (high)**: `seed.py` contains **hardcoded pbkdf2 hashes + real PII** (emails/phones) — do not print or migrate values; regenerate seed data.
- **F13 (medium)**: ID generation = `1001 + count(model)` → **collision risk after deletions** (e.g., `flush_db.py`, admin user/order deletes).
- **F14 (low)**: `/product_images/<filename>` serves from `static/product_images` via `send_from_directory` with no explicit extension/type check.

## Unchecked (low importance)
- `scripts/redact.py`, `scripts/tree-filter.sh`; root `test_api.py`/`test_db.py`/`test_mail.py`; `tests/` module internals (presence verified only); `static/product_images/` and `static/screenshots/` contents.

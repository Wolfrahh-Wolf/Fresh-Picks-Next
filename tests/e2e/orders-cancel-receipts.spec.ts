import { test, expect, type APIRequestContext } from "@playwright/test";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import postgres from "postgres";
import Redis from "ioredis";

/**
 * Module 9 live-runtime E2E — closes the 8 PARTIAL verdicts from the
 * accepted verification (task .agents/tasks/module-9-orders-cancel-receipts.md):
 *
 * - item 4  (AC-1.4 / AC-2.5): live HTTP auth matrix on /api/orders* —
 *   logged-out 401 JSON via proxy, stale-session 401, foreign-user 403,
 *   unknown-order 404, owner-filtered list, admin-allowed cancel flow.
 * - item 7  (AC-2.7): real-Redis 3/hr cancel-OTP rate limit → 4th send 429.
 * - item 12 (AC-3.11 / AC-3.12): flow-cookie guards, wrong-OTP attempts
 *   increment, attempts>=5 → 429, expiry → 400, single-use consumption
 *   (record DELETED on success; second verify restores nothing).
 * - item 13 (AC-3.13): verify-time re-check — status mutated between
 *   send and verify → 400; ownership mutated → 403.
 * - item 14 (AC-3.14 / N25): real-DB transaction — exact stock deltas
 *   (products + free_items), exactly-once restore (second cancel
 *   restores nothing; guard face keeps the OTP record).
 * - item 18 (AC-4.16 / AC-4.18): receipt download — %PDF magic bytes,
 *   Content-Type application/pdf, Content-Disposition attachment
 *   filename="{order_id}_{user_id}.pdf", owner-or-admin gate.
 * - item 23 (AC-6.23): live /orders render — STATUS_META badges, 3-step
 *   tracker, the four actions (View Items / Receipt / Email Receipt /
 *   Cancel Order), and the 📦 zero-orders empty state (REQUIRED per the
 *   superseded "Mirror legacy" decision).
 * - item 24 (AC-6.24): logged-out /orders → 307 /login/user via proxy.
 *
 * Techniques (harness precedents):
 * - Seeding: direct postgres INSERTs (global-setup.ts / session-version.
 *   spec.ts pattern). Fixture ids are non-numeric shapes, outside the
 *   ^U[0-9]+$ / ^A[0-9]+$ max-scans in src/lib/ids.
 * - Auth: forged fp_session cookie (base64url JSON + HMAC-SHA256 hex with
 *   SESSION_HMAC_SECRET from .env — auth.setup.ts pattern). The project's
 *   storageState would otherwise leak the setup user's cookie into every
 *   `browser.newContext()` AND the `request` fixture (official Playwright
 *   docs: contexts from the built-in browser fixture inherit `use` options;
 *   "Cookies from the configured storageState are sent with matching
 *   requests"), so the describe below overrides storageState to empty and
 *   logged-out tests simply omit the cookie header.
 * - OTP knowledge: after a real send-otp, decode the fp_flow cookie's
 *   client token, then OVERWRITE the otp_verifications row's hash/salt
 *   with a known code+salt (hashOtp = hex(SHA-256(salt + ":" + code)),
 *   src/lib/otp.ts L59-62). Never reads a plaintext OTP from the app.
 * - Redis: client PINNED to redis://localhost:6380 (docker-compose.dev.yml
 *   host port). Do NOT read process.env.REDIS_URL — global-setup's
 *   Object.assign overwrites it with the .env value, which points at the
 *   forbidden prod Redis container.
 * - Mailer: run with MAILER_PROVIDER=stub (recipe in the task file) —
 *   sendOtpCancelOrderEmail failures are non-fatal anyway (send-otp
 *   route L169-177). RAZORPAY_STUB stays UNSET; this spec never touches
 *   a Razorpay route.
 */

// ── Load .env BEFORE any module-level code ─────────────────────────
// Same parser as auth.setup.ts / global-setup.ts / session-version.spec.

function loadEnv(): Record<string, string> {
  const envPath = path.resolve(__dirname, "..", "..", ".env");
  const envFile = fs.readFileSync(envPath, "utf-8");
  const env: Record<string, string> = {};
  for (const line of envFile.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.substring(0, eqIndex).trim();
    let value = trimmed.substring(eqIndex + 1).trim();
    value = value.replace(/^["']|["']$/g, "");
    value = value.replace(/\r$/, "");
    env[key] = value;
  }
  return env;
}
const env = loadEnv();
Object.assign(process.env, env);

// ── DB pool — honors DATABASE_URL (Dockerized-dev recipe), falls back to
//    the .env POSTGRES_* connection. Mirrors auth.setup.ts. ──────────

const db = postgres(
  process.env.DATABASE_URL ??
    `postgresql://${env.POSTGRES_USER}:${env.POSTGRES_PASSWORD}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}/${env.POSTGRES_DB}`,
  { max: 3 }
);

// ── Redis client — PINNED to the dev-stack host port (see header). ───
const redisClient = new Redis("redis://localhost:6380", {
  maxRetriesPerRequest: 1,
  retryStrategy: () => null, // fail fast when the dev Redis is down
});

// ── Fixtures ─────────────────────────────────────────────────────────
// Non-numeric id shapes stay outside the app's max-scans in src/lib/ids
// (same rationale as global-setup.ts's U-E2E-001).

const USER_A = "U-E2E-OC-A"; // order owner (A)
const USER_B = "U-E2E-OC-B"; // foreign user (B)
const USER_C = "U-E2E-OC-C"; // zero-orders user (empty state)
const ADMIN_ID = "A-E2E-OC-01"; // admin fixture

const EMAIL_A = "e2e-oc-a@freshpicks.test";
const EMAIL_B = "e2e-oc-b@freshpicks.test";
const EMAIL_ADMIN = "e2e-oc-admin@freshpicks.test";

const VEG_1 = "V-E2E-OC-01"; // stock 5000, ₹40.00/1000g
const VEG_2 = "V-E2E-OC-02"; // stock 3000, ₹60.00/1000g
const FREE_1 = "VF-E2E-OC-01"; // stock 1000, free_qty_g 100

const ORDER_IDS = [
  "O-E2E-OC-01", // A, Order Placed, Morning — item 12 single-use happy path
  "O-E2E-OC-02", // A, Order Placed, Evening — item 13 status mutation
  "O-E2E-OC-03", // B, Order Placed, Morning  — item 4 foreign 403
  "O-E2E-OC-04", // A, Delivered, Morning     — item 18 receipt + page tracker
  "O-E2E-OC-05", // A, Order Placed, Evening  — item 7 rate limit + admin
  "O-E2E-OC-06", // A, Order Placed, Morning  — item 14 exactly-once
  "O-E2E-OC-07", // A, Order Placed, Morning  — item 13 ownership mutation
] as const;

const RATE_KEY_A = `otp-send:cancel_order:${EMAIL_A}`;
const RATE_KEY_B = `otp-send:cancel_order:${EMAIL_B}`;
const RATE_KEY_ADMIN = `otp-send:cancel_order:${EMAIL_ADMIN}`;
const SESS_KEYS = [
  `sess:ver:users:${USER_A}`,
  `sess:ver:users:${USER_B}`,
  `sess:ver:users:${USER_C}`,
  `sess:ver:admins:${ADMIN_ID}`,
];

const STALE_VERSION = 5; // differs from the fixture rows' DB version (0)
const KNOWN_CODE = "654321";
const KNOWN_SALT = "0123456789abcdef0123456789abcdef"; // 32 hex = varchar(32)

// ── Helpers ──────────────────────────────────────────────────────────

/**
 * Forged session cookie — mirrors tests/e2e/auth.setup.ts (base64url
 * payload + HMAC-SHA256 hex over the b64, NO domain label). The secret is
 * read from .env at runtime and stays in memory only.
 */
function forgeSessionCookie(
  subjectId: string,
  role: "user" | "admin",
  sessionVersion: number
): string {
  const secret = process.env.SESSION_HMAC_SECRET || "a".repeat(64);
  const payload = {
    subject_id: subjectId,
    role,
    session_version: sessionVersion,
    exp: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
  };
  const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const hmac = crypto
    .createHmac("sha256", secret)
    .update(b64)
    .digest("hex");
  return `${b64}.${hmac}`;
}

/** Full Cookie header value for an authenticated fixture subject. */
function cookieFor(
  subjectId: string,
  role: "user" | "admin",
  sessionVersion = 0
): string {
  return `fp_session=${forgeSessionCookie(subjectId, role, sessionVersion)}`;
}

/** Extract the fp_flow cookie VALUE from a Set-Cookie header. */
function extractFlowValue(setCookie: string | undefined): string | null {
  if (!setCookie) return null;
  const marker = "fp_flow=";
  const idx = setCookie.indexOf(marker);
  if (idx === -1) return null;
  return setCookie.slice(idx + marker.length).split(";")[0];
}

/**
 * Decode the client token out of a raw fp_flow cookie value.
 * Format: `${base64url(token:expiryISO)}.${hmacHex}` (flow-cookie.ts) —
 * the token is the part before the FIRST ":" of the decoded payload.
 */
function decodeFlowToken(flowValue: string): string {
  const b64 = flowValue.split(".")[0];
  const payload = Buffer.from(b64, "base64url").toString("utf-8");
  const sep = payload.indexOf(":");
  return sep === -1 ? payload : payload.slice(0, sep);
}

/**
 * Decode the role out of a forged fp_session cookie. The payload is
 * base64url JSON (session.ts shape), so a literal substring search on the
 * cookie would never match — decode the first "."-separated segment.
 */
function roleOfSessionCookie(cookie: string): "user" | "admin" {
  const value = cookie.split("fp_session=")[1] ?? "";
  const b64 = value.split(".")[0];
  try {
    const payload = JSON.parse(
      Buffer.from(b64, "base64url").toString("utf-8")
    ) as { role?: string };
    return payload.role === "admin" ? "admin" : "user";
  } catch {
    return "user";
  }
}

/** Flip the last hex char of the HMAC segment → signature mismatch. */
function tamperFlowValue(flowValue: string): string {
  const dot = flowValue.lastIndexOf(".");
  const head = flowValue.slice(0, dot + 1);
  const mac = flowValue.slice(dot + 1);
  const flipped = mac.slice(0, -1) + (mac.endsWith("0") ? "1" : "0");
  return head + flipped;
}

/** hex(SHA-256(salt + ":" + code)) — mirrors hashOtp (otp.ts L59-62). */
function knownOtpHash(code: string, salt: string): string {
  return crypto
    .createHash("sha256")
    .update(`${salt}:${code}`)
    .digest("hex");
}

/** Overwrite the OTP row for `fullKey` with a known code+salt. */
async function overwriteOtpRecord(
  fullKey: string,
  code: string,
  salt: string
): Promise<void> {
  await db`
    UPDATE otp_verifications
    SET otp_hash = ${knownOtpHash(code, salt)}, otp_salt = ${salt}
    WHERE full_key = ${fullKey}
  `;
}

async function otpRecordCount(fullKey: string): Promise<number> {
  const rows = (await db`
    SELECT count(*)::int AS n FROM otp_verifications WHERE full_key = ${fullKey}
  `) as unknown as Array<{ n: number }>;
  return Number(rows[0]?.n ?? 0);
}

async function otpAttempts(fullKey: string): Promise<number> {
  const rows = (await db`
    SELECT attempts FROM otp_verifications WHERE full_key = ${fullKey}
  `) as unknown as Array<{ attempts: number }>;
  return Number(rows[0]?.attempts ?? -1);
}

async function productStock(vegId: string): Promise<number> {
  const rows = (await db`
    SELECT stock_g FROM products WHERE veg_id = ${vegId}
  `) as unknown as Array<{ stock_g: number }>;
  return Number(rows[0]?.stock_g ?? NaN);
}

async function freeItemStock(vfId: string): Promise<number> {
  const rows = (await db`
    SELECT stock_g FROM free_items WHERE vf_id = ${vfId}
  `) as unknown as Array<{ stock_g: number }>;
  return Number(rows[0]?.stock_g ?? NaN);
}

async function orderStatus(orderId: string): Promise<string> {
  const rows = (await db`
    SELECT status FROM orders WHERE order_id = ${orderId}
  `) as unknown as Array<{ status: string }>;
  return String(rows[0]?.status ?? "");
}

/** POST cancel/send-otp with an explicit cookie header. */
async function sendCancelOtp(
  request: APIRequestContext,
  orderId: string,
  cookie: string
): Promise<{
  status: number;
  body: Record<string, unknown> | null;
  flowValue: string | null;
}> {
  const res = await request.post(
    `/api/orders/${orderId}/cancel/send-otp`,
    { headers: { cookie } }
  );
  return {
    status: res.status(),
    body: (await res.json().catch(() => null)) as Record<string, unknown> | null,
    flowValue: extractFlowValue(res.headers()["set-cookie"]),
  };
}

/** POST cancel/verify with an explicit session (+ optional flow) cookie.
 *  `sessionCookie` is the FULL cookie string from cookieFor() (already
 *  carries the `fp_session=` prefix) — do not prefix again. */
async function verifyCancel(
  request: APIRequestContext,
  orderId: string,
  sessionCookie: string,
  flowValue: string | null,
  otp: string
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const cookie = flowValue
    ? `${sessionCookie}; fp_flow=${flowValue}`
    : sessionCookie;
  const res = await request.post(`/api/orders/${orderId}/cancel/verify`, {
    headers: { cookie },
    data: { otp },
  });
  return {
    status: res.status(),
    body: (await res.json().catch(() => null)) as Record<string, unknown> | null,
  };
}

/** Send-otp → decode token → overwrite the row with the known code. */
async function startKnownOtpFlow(
  request: APIRequestContext,
  orderId: string,
  cookie: string
): Promise<string> {
  const sent = await sendCancelOtp(request, orderId, cookie);
  expect(sent.status).toBe(200);
  expect(sent.flowValue).toBeTruthy();
  const token = decodeFlowToken(sent.flowValue as string);
  const role = roleOfSessionCookie(cookie);
  const fullKey = `${token}:cancel_order:${role}:${orderId}`;
  await overwriteOtpRecord(fullKey, KNOWN_CODE, KNOWN_SALT);
  return sent.flowValue as string;
}

test.describe.configure({ mode: "serial" });

test.describe("Module 9 — orders cancel / receipt / My Orders page", () => {
  // The chromium project configures storageState (tests/e2e/.auth/user.json),
  // and Playwright applies it to EVERY context created through the built-in
  // `browser` fixture and to the `request` fixture. Every test here forges
  // its own session cookies, so start all contexts and the request fixture
  // with an EMPTY storage state — otherwise "logged-out" tests would
  // silently authenticate as the shared setup user (run #1 item-24 failure:
  // the setup user's cookie leaked in and /orders rendered instead of
  // redirecting).
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeAll(async () => {
    // Idempotent: clear any rows left by a crashed previous run.
    for (const orderId of ORDER_IDS) {
      await db`DELETE FROM order_items WHERE order_id = ${orderId}`;
      await db`DELETE FROM orders WHERE order_id = ${orderId}`;
    }
    await db`
      DELETE FROM otp_verifications
      WHERE purpose = 'cancel_order'
        AND (recipient = ${EMAIL_A} OR recipient = ${EMAIL_B} OR recipient = ${EMAIL_ADMIN})
    `;
    await db`DELETE FROM cart_items WHERE user_id IN (${USER_A}, ${USER_B}, ${USER_C})`;
    await db`DELETE FROM users WHERE user_id = ${USER_A}`;
    await db`DELETE FROM users WHERE user_id = ${USER_B}`;
    await db`DELETE FROM users WHERE user_id = ${USER_C}`;
    await db`DELETE FROM admins WHERE admin_id = ${ADMIN_ID}`;
    await db`DELETE FROM products WHERE veg_id = ${VEG_1}`;
    await db`DELETE FROM products WHERE veg_id = ${VEG_2}`;
    await db`DELETE FROM free_items WHERE vf_id = ${FREE_1}`;
    await redisClient.del(RATE_KEY_A, RATE_KEY_B, RATE_KEY_ADMIN, ...SESS_KEYS);

    const bcrypt = (await import("bcrypt")).default;
    const hashedPassword = await bcrypt.hash("TestPass123!", 12);

    // users — columns exactly as src/db/schema.ts users.
    await db`
      INSERT INTO users (
        user_id, username, password, full_name, email, phone, address,
        session_version
      ) VALUES
        (${USER_A}, 'e2e-oc-a', ${hashedPassword}, 'E2E OC User A',
         ${EMAIL_A}, '9876510001', '1 OC Street, Test Area, 110003', 0),
        (${USER_B}, 'e2e-oc-b', ${hashedPassword}, 'E2E OC User B',
         ${EMAIL_B}, '9876510002', '2 OC Street, Test Area, 110004', 0),
        (${USER_C}, 'e2e-oc-c', ${hashedPassword}, 'E2E OC User C',
         'e2e-oc-c@freshpicks.test', '9876510003', '3 OC Street, Test Area, 110005', 0)
    `;

    // admins — columns exactly as src/db/schema.ts admins.
    await db`
      INSERT INTO admins (
        admin_id, username, password, admin_name, email, session_version
      ) VALUES (${ADMIN_ID}, 'e2e-oc-admin', ${hashedPassword},
                'E2E OC Admin', ${EMAIL_ADMIN}, 0)
    `;

    // products / free_items — stock baselines for the restore deltas.
    await db`
      INSERT INTO products (veg_id, category, name, stock_g, price_per_1000g)
      VALUES
        (${VEG_1}, 'E2E OC Category', 'E2E OC Veg One', 5000, 40.00),
        (${VEG_2}, 'E2E OC Category', 'E2E OC Veg Two', 3000, 60.00)
    `;
    await db`
      INSERT INTO free_items (vf_id, name, stock_g, free_qty_g)
      VALUES (${FREE_1}, 'E2E OC Freebie', 1000, 100)
    `;

    // orders — totals = Σ(qty_g × price_at_order)/1000 over non-free items.
    await db`
      INSERT INTO orders (
        order_id, user_id, total_amount, delivery_slot, delivery_boy_id, status
      ) VALUES
        ('O-E2E-OC-01', ${USER_A}, 20.00, 'Morning',   NULL, 'Order Placed'),
        ('O-E2E-OC-02', ${USER_A}, 12.00, 'Evening',   NULL, 'Order Placed'),
        ('O-E2E-OC-03', ${USER_B}, 30.00, 'Morning',   NULL, 'Order Placed'),
        ('O-E2E-OC-04', ${USER_A}, 10.00, 'Morning',   NULL, 'Delivered'),
        ('O-E2E-OC-05', ${USER_A}, 18.00, 'Evening',   NULL, 'Order Placed'),
        ('O-E2E-OC-06', ${USER_A},  8.00, 'Morning',   NULL, 'Order Placed'),
        ('O-E2E-OC-07', ${USER_A}, 15.00, 'Morning',   NULL, 'Order Placed')
    `;

    // order_items — no FK on item_id (schema.ts L148-168).
    await db`
      INSERT INTO order_items (order_id, item_id, name, qty_g, price_at_order, is_free)
      VALUES
        ('O-E2E-OC-01', ${VEG_1},   'E2E OC Veg One',   500, 40.00, FALSE),
        ('O-E2E-OC-01', ${FREE_1}, 'E2E OC Freebie',   100,  0.00, TRUE),
        ('O-E2E-OC-02', ${VEG_2},   'E2E OC Veg Two',   200, 60.00, FALSE),
        ('O-E2E-OC-03', ${VEG_2},   'E2E OC Veg Two',   500, 60.00, FALSE),
        ('O-E2E-OC-04', ${VEG_1},   'E2E OC Veg One',   250, 40.00, FALSE),
        ('O-E2E-OC-05', ${VEG_2},   'E2E OC Veg Two',   300, 60.00, FALSE),
        ('O-E2E-OC-06', ${VEG_1},   'E2E OC Veg One',   200, 40.00, FALSE),
        ('O-E2E-OC-06', ${FREE_1}, 'E2E OC Freebie',    50,  0.00, TRUE),
        ('O-E2E-OC-07', ${VEG_2},   'E2E OC Veg Two',   250, 60.00, FALSE)
    `;
  });

  test.afterAll(async () => {
    try {
      // FK-safe children-first (order_items → orders → users), then the
      // standalone fixtures. Mirrors global-teardown.ts ordering.
      for (const orderId of ORDER_IDS) {
        await db`DELETE FROM order_items WHERE order_id = ${orderId}`;
        await db`DELETE FROM orders WHERE order_id = ${orderId}`;
      }
      await db`
        DELETE FROM otp_verifications
        WHERE purpose = 'cancel_order'
          AND (recipient = ${EMAIL_A} OR recipient = ${EMAIL_B} OR recipient = ${EMAIL_ADMIN})
      `;
      await db`DELETE FROM cart_items WHERE user_id = ${USER_A}`;
      await db`DELETE FROM cart_items WHERE user_id = ${USER_B}`;
      await db`DELETE FROM cart_items WHERE user_id = ${USER_C}`;
      await db`DELETE FROM users WHERE user_id = ${USER_A}`;
      await db`DELETE FROM users WHERE user_id = ${USER_B}`;
      await db`DELETE FROM users WHERE user_id = ${USER_C}`;
      await db`DELETE FROM admins WHERE admin_id = ${ADMIN_ID}`;
      await db`DELETE FROM products WHERE veg_id = ${VEG_1}`;
      await db`DELETE FROM products WHERE veg_id = ${VEG_2}`;
      await db`DELETE FROM free_items WHERE vf_id = ${FREE_1}`;
      await redisClient.del(RATE_KEY_A, RATE_KEY_B, RATE_KEY_ADMIN, ...SESS_KEYS);
      console.log("[orders-cancel-receipts] Fixtures removed (FK-safe).");
    } catch (err) {
      console.error(
        "[orders-cancel-receipts] Cleanup failed (non-fatal):",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      await redisClient.quit().catch(() => undefined);
      await db.end();
    }
  });

  // ── item 23 (AC-6.23) — live /orders render. Runs FIRST so the card
  //    statuses are pristine (later tests mutate orders 01/02/06/07). ──

  test("item 23 (AC-6.23) — /orders renders badges, 3-step tracker and the four actions", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    try {
      await context.addCookies([
        {
          name: "fp_session",
          value: forgeSessionCookie(USER_A, "user", 0),
          domain: "localhost",
          path: "/",
          expires: Math.floor(Date.now() / 1000) + 4 * 60 * 60,
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ]);
      const page = await context.newPage();
      await page.goto("http://localhost:3000/orders");

      await expect(
        page.getByRole("heading", { name: "My Orders" })
      ).toBeVisible();

      // Six cards for user A (orders 01,02,04,05,06,07 — 03 belongs to B).
      await expect(
        page.locator("#ordersContainer .order-track-card")
      ).toHaveCount(6);

      // STATUS_META badge — Delivered (✅ art, green badge).
      const card04 = page.locator("#user-card-O-E2E-OC-04");
      await expect(card04).toBeVisible();
      await expect(card04.locator(".order-status-badge")).toHaveText(
        "Delivered"
      );
      // 3-step tracker — Delivered slotIndex 3 → all three steps done.
      await expect(card04.locator(".tracker-step")).toHaveCount(3);
      await expect(card04.locator(".tracker-step.done")).toHaveCount(3);
      // Actions on a Delivered card: View Items / Receipt / Email Receipt,
      // but NO Cancel Order (only Order Placed is cancellable). exact:true
      // keeps "Receipt" from substring-matching "Email Receipt".
      await expect(
        card04.getByRole("button", { name: "View Items", exact: true })
      ).toBeVisible();
      await expect(
        card04.getByRole("button", { name: "Receipt", exact: true })
      ).toBeVisible();
      await expect(
        card04.getByRole("button", { name: "Email Receipt", exact: true })
      ).toBeVisible();
      await expect(
        card04.getByRole("button", { name: "Cancel Order", exact: true })
      ).toHaveCount(0);

      // STATUS_META badge — Order Placed (🛒 art, blue badge) + slot badge
      // + grand total + tracker step 0 active.
      const card01 = page.locator("#user-card-O-E2E-OC-01");
      await expect(card01.locator(".order-status-badge")).toHaveText(
        "Order Placed"
      );
      await expect(card01.locator(".tracker-step.active")).toHaveCount(1);
      await expect(card01.locator(".tracker-step.done")).toHaveCount(0);
      await expect(
        card01.locator("span.badge", { hasText: "Morning" })
      ).toBeVisible();
      await expect(card01.getByText("₹20.00")).toBeVisible();
      // The four actions — Cancel Order present for Order Placed.
      await expect(
        card01.getByRole("button", { name: "View Items", exact: true })
      ).toBeVisible();
      await expect(
        card01.getByRole("button", { name: "Receipt", exact: true })
      ).toBeVisible();
      await expect(
        card01.getByRole("button", { name: "Email Receipt", exact: true })
      ).toBeVisible();
      await expect(
        card01.getByRole("button", { name: "Cancel Order", exact: true })
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("item 23 (AC-6.23) — zero-orders user sees the 📦 empty state", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    try {
      await context.addCookies([
        {
          name: "fp_session",
          value: forgeSessionCookie(USER_C, "user", 0),
          domain: "localhost",
          path: "/",
          expires: Math.floor(Date.now() / 1000) + 4 * 60 * 60,
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ]);
      const page = await context.newPage();
      await page.goto("http://localhost:3000/orders");

      await expect(page.getByText("📦")).toBeVisible();
      await expect(
        page.getByText(/You haven.t placed any orders yet/)
      ).toBeVisible();
      await expect(page.getByRole("link", { name: /Browse products/ })).toHaveAttribute(
        "href",
        "/shop"
      );
    } finally {
      await context.close();
    }
  });

  // ── item 24 (AC-6.24) — proxy-gated page route ────────────────────

  test("item 24 (AC-6.24) — logged-out /orders redirects to /login/user", async ({
    browser,
  }) => {
    // Explicit empty storage state (belt-and-braces on top of the
    // describe-level test.use): NO cookies, so the proxy must 307 to
    // /login/user.
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    try {
      const page = await context.newPage();
      await page.goto("http://localhost:3000/orders");
      await expect(page).toHaveURL(/\/login\/user/);
    } finally {
      await context.close();
    }
  });

  // ── item 4 (AC-1.4) — logged-out API matrix via the proxy ─────────

  test("item 4 (AC-1.4) — logged-out /api/orders* gets the proxy 401 JSON", async ({
    request,
  }) => {
    // The describe-level storageState override empties the `request`
    // fixture's cookie jar — omitting the cookie header is a genuine
    // logged-out call.

    let res = await request.get("/api/orders");
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Not logged in",
    });

    res = await request.post("/api/orders/O-E2E-OC-01/cancel/send-otp", {
      data: { order_id: "O-E2E-OC-01" },
    });
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Not logged in",
    });

    res = await request.get("/api/orders/O-E2E-OC-04/receipt");
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Not logged in",
    });
  });

  test("item 4 (AC-1.4) — stale session cookie is rejected with 401 on orders routes", async ({
    request,
  }) => {
    const cookie = cookieFor(USER_A, "user", STALE_VERSION);

    let res = await request.get("/api/orders", { headers: { cookie } });
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Session expired. Please log in again.",
    });

    res = await request.post("/api/orders/O-E2E-OC-05/cancel/send-otp", {
      headers: { cookie },
      data: { order_id: "O-E2E-OC-05" },
    });
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Session expired. Please log in again.",
    });
  });

  // ── item 4 (AC-2.5 / AC-1.1) — foreign 403, unknown 404, owner list ─

  test("item 4 (AC-2.5/AC-1.1) — foreign user 403, unknown order 404, owner-filtered list", async ({
    request,
  }) => {
    const cookieA = cookieFor(USER_A, "user", 0);
    const cookieB = cookieFor(USER_B, "user", 0);

    // Foreign order (B's order 03) via A's session → 403 ownership guard
    // (cancel-service fail-closed ordering: 404 → 403 → 400).
    let res = await request.post(
      "/api/orders/O-E2E-OC-03/cancel/send-otp",
      { headers: { cookie: cookieA }, data: { order_id: "O-E2E-OC-03" } }
    );
    expect(res.status()).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order does not belong to this user",
    });

    // Foreign receipt (AC-4.16 — closes the legacy IDOR) → 403.
    res = await request.get("/api/orders/O-E2E-OC-03/receipt", {
      headers: { cookie: cookieA },
    });
    expect(res.status()).toBe(403);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order does not belong to this user",
    });

    // Unknown order → 404 (guard runs BEFORE the rate limit, so no Redis
    // key is touched by this probe).
    res = await request.post("/api/orders/O-E2E-OC-999/cancel/send-otp", {
      headers: { cookie: cookieA },
      data: { order_id: "O-E2E-OC-999" },
    });
    expect(res.status()).toBe(404);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order not found",
    });

    // Owner CAN start the flow on their own order (B on order 03) —
    // proves the 403 above is ownership, not a blanket block.
    await redisClient.del(RATE_KEY_B);
    try {
      const sent = await sendCancelOtp(request, "O-E2E-OC-03", cookieB);
      expect(sent.status).toBe(200);
      expect(sent.body).toEqual({
        status: "SUCCESS",
        message: "Cancellation OTP sent successfully",
        user_email: EMAIL_B,
      });
      expect(sent.flowValue).toBeTruthy();
    } finally {
      await redisClient.del(RATE_KEY_B);
    }

    // GET /api/orders — owner-only list (AC-1.1): A sees exactly their 6
    // fixture orders; B's order 03 never appears.
    const listRes = await request.get("/api/orders", {
      headers: { cookie: cookieA },
    });
    expect(listRes.status()).toBe(200);
    const listBody = (await listRes.json()) as {
      status: string;
      orders: Array<{ order_id: string; user_id: string }>;
    };
    expect(listBody.status).toBe("SUCCESS");
    expect(listBody.orders).toHaveLength(6);
    expect(listBody.orders.every((o) => o.user_id === USER_A)).toBe(true);
    expect(listBody.orders.some((o) => o.order_id === "O-E2E-OC-03")).toBe(
      false
    );
  });

  // ── item 7 (AC-2.7) — real-Redis rate limit ───────────────────────

  test("item 7 (AC-2.7) — cancel-OTP sends are rate-limited to 3/hr per email (real Redis)", async ({
    request,
  }) => {
    const cookieA = cookieFor(USER_A, "user", 0);
    await redisClient.del(RATE_KEY_A); // fresh window
    try {
      // Sends 1-3 succeed with the contract-exact success shape.
      for (let i = 1; i <= 3; i += 1) {
        const sent = await sendCancelOtp(request, "O-E2E-OC-05", cookieA);
        expect(sent.status, `send #${i}`).toBe(200);
        expect(sent.body).toEqual({
          status: "SUCCESS",
          message: "Cancellation OTP sent successfully",
          user_email: EMAIL_A,
        });
        expect(sent.flowValue, `send #${i} sets fp_flow`).toBeTruthy();
      }

      // Send #4 → 429 (INCR'd counter 4 > max 3, rate-limit.ts L55-57).
      const fourth = await sendCancelOtp(request, "O-E2E-OC-05", cookieA);
      expect(fourth.status).toBe(429);
      expect(fourth.body).toEqual({
        status: "ERROR",
        message: "Too many OTP requests. Try again in 1 hour.",
      });

      // Live Redis evidence: counter = 4 with a live TTL (1-hour window).
      const counter = await redisClient.get(RATE_KEY_A);
      expect(counter).toBe("4");
      const ttl = await redisClient.ttl(RATE_KEY_A);
      expect(ttl).toBeGreaterThan(0);

      // Live DB evidence: exactly 3 OTP rows were stored (the 4th send
      // was rejected BEFORE generation/storage, send-otp route L146-151).
      const rows = (await db`
        SELECT count(*)::int AS n FROM otp_verifications
        WHERE purpose = 'cancel_order'
          AND reference = 'O-E2E-OC-05'
          AND recipient = ${EMAIL_A}
      `) as unknown as Array<{ n: number }>;
      expect(Number(rows[0]?.n ?? 0)).toBe(3);
    } finally {
      // Restore the fresh window for later tests in this file.
      await redisClient.del(RATE_KEY_A);
    }
  });

  // ── item 4 (AC-2.5) — admin allowed ───────────────────────────────

  test("item 4 (AC-2.5) — admin may start the cancel flow; OTP recipient is the admin's own email", async ({
    request,
  }) => {
    const cookieAdmin = cookieFor(ADMIN_ID, "admin", 0);
    await redisClient.del(RATE_KEY_ADMIN);
    try {
      const sent = await sendCancelOtp(request, "O-E2E-OC-05", cookieAdmin);
      expect(sent.status).toBe(200);
      // Contract L397/L403: admin acts on ANY order; the OTP goes to the
      // admin's OWN email (not the customer's).
      expect(sent.body).toEqual({
        status: "SUCCESS",
        message: "Cancellation OTP sent successfully",
        user_email: EMAIL_ADMIN,
      });
      expect(sent.flowValue).toBeTruthy();
    } finally {
      await redisClient.del(RATE_KEY_ADMIN);
    }
  });

  // ── item 12 (AC-3.11 / AC-3.12) — OTP single-use lifecycle ────────

  test("item 12 (AC-3.11/3.12) — flow-cookie guards, attempts cap, expiry and single-use consumption", async ({
    request,
  }) => {
    const cookieA = cookieFor(USER_A, "user", 0);
    await redisClient.del(RATE_KEY_A);

    // Real send-otp on order 01, then make the OTP knowable.
    const sent = await sendCancelOtp(request, "O-E2E-OC-01", cookieA);
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({
      status: "SUCCESS",
      message: "Cancellation OTP sent successfully",
      user_email: EMAIL_A,
    });
    const flowValue = sent.flowValue as string;
    expect(flowValue).toBeTruthy();
    const token = decodeFlowToken(flowValue);
    const fullKey = `${token}:cancel_order:user:O-E2E-OC-01`;
    await overwriteOtpRecord(fullKey, KNOWN_CODE, KNOWN_SALT);

    // AC-3.11: missing flow cookie → 401.
    let v = await verifyCancel(request, "O-E2E-OC-01", cookieA, null, KNOWN_CODE);
    expect(v.status).toBe(401);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "Missing flow cookie. Please request a new OTP.",
    });

    // AC-3.11: tampered (invalid) flow cookie → 401.
    v = await verifyCancel(
      request,
      "O-E2E-OC-01",
      cookieA,
      tamperFlowValue(flowValue),
      KNOWN_CODE
    );
    expect(v.status).toBe(401);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "Invalid flow cookie. Please start over.",
    });

    // AC-3.12: wrong code → 400 + attempts incremented.
    v = await verifyCancel(request, "O-E2E-OC-01", cookieA, flowValue, "111111");
    expect(v.status).toBe(400);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "Incorrect OTP. Please try again.",
    });
    expect(await otpAttempts(fullKey)).toBe(1);

    // AC-3.12: attempts >= 5 → 429 (checked before the hash compare).
    await db`UPDATE otp_verifications SET attempts = 5 WHERE full_key = ${fullKey}`;
    v = await verifyCancel(request, "O-E2E-OC-01", cookieA, flowValue, KNOWN_CODE);
    expect(v.status).toBe(429);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "Too many attempts. Please request a new OTP.",
    });

    // AC-3.12: expiry — record exists but expires_at is in the past → 400.
    await db`
      UPDATE otp_verifications
      SET attempts = 0, expires_at = now() - interval '5 minutes'
      WHERE full_key = ${fullKey}
    `;
    v = await verifyCancel(request, "O-E2E-OC-01", cookieA, flowValue, KNOWN_CODE);
    expect(v.status).toBe(400);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "OTP expired or not found. Please request a new OTP.",
    });
    expect(await otpRecordCount(fullKey)).toBe(1); // not consumed by a 400

    // Happy path — restore expiry, verify with the known code → 200.
    await db`
      UPDATE otp_verifications
      SET expires_at = now() + interval '10 minutes'
      WHERE full_key = ${fullKey}
    `;
    const stockVegBefore = await productStock(VEG_1);
    const stockFreeBefore = await freeItemStock(FREE_1);
    expect(stockVegBefore).toBe(5000);
    expect(stockFreeBefore).toBe(1000);

    v = await verifyCancel(request, "O-E2E-OC-01", cookieA, flowValue, KNOWN_CODE);
    expect(v.status).toBe(200);
    expect(v.body).toEqual({ status: "SUCCESS", message: "Order cancelled" });

    // AC-3.12: record DELETED on success + status flipped + stock restored.
    expect(await otpRecordCount(fullKey)).toBe(0);
    expect(await orderStatus("O-E2E-OC-01")).toBe("Cancelled");
    expect(await productStock(VEG_1)).toBe(5500);
    expect(await freeItemStock(FREE_1)).toBe(1100);

    // Single-use: the SAME flow cookie cannot verify twice — the record
    // is gone, so the second verify 400s and restores nothing.
    v = await verifyCancel(request, "O-E2E-OC-01", cookieA, flowValue, KNOWN_CODE);
    expect(v.status).toBe(400);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "OTP expired or not found. Please request a new OTP.",
    });
    expect(await productStock(VEG_1)).toBe(5500);
    expect(await freeItemStock(FREE_1)).toBe(1100);
  });

  // ── item 13 (AC-3.13) — verify-time re-check of status + ownership ──

  test("item 13 (AC-3.13) — mutations between send and verify are re-checked (status 400, ownership 403)", async ({
    request,
  }) => {
    const cookieA = cookieFor(USER_A, "user", 0);
    await redisClient.del(RATE_KEY_A);

    // (a) Status mutated Order Placed → Out for Delivery after send-otp.
    const flow02 = await startKnownOtpFlow(request, "O-E2E-OC-02", cookieA);
    const token02 = decodeFlowToken(flow02);
    const fullKey02 = `${token02}:cancel_order:user:O-E2E-OC-02`;
    await db`
      UPDATE orders SET status = 'Out for Delivery'
      WHERE order_id = 'O-E2E-OC-02'
    `;
    const stockVeg2Before = await productStock(VEG_2);

    let v = await verifyCancel(request, "O-E2E-OC-02", cookieA, flow02, KNOWN_CODE);
    expect(v.status).toBe(400);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "Only Order Placed orders can be cancelled",
    });
    // No restore happened, and the OTP record was NOT consumed (the
    // guard fails before the consumption delete).
    expect(await productStock(VEG_2)).toBe(stockVeg2Before);
    expect(await otpRecordCount(fullKey02)).toBe(1);

    // (b) Ownership mutated A → B after send-otp.
    const flow07 = await startKnownOtpFlow(request, "O-E2E-OC-07", cookieA);
    const token07 = decodeFlowToken(flow07);
    const fullKey07 = `${token07}:cancel_order:user:O-E2E-OC-07`;
    await db`
      UPDATE orders SET user_id = ${USER_B}
      WHERE order_id = 'O-E2E-OC-07'
    `;

    v = await verifyCancel(request, "O-E2E-OC-07", cookieA, flow07, KNOWN_CODE);
    expect(v.status).toBe(403);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "Order does not belong to this user",
    });
    expect(await otpRecordCount(fullKey07)).toBe(1);
  });

  // ── item 14 (AC-3.14 / N25) — transaction atomicity + exactly-once ──

  test("item 14 (AC-3.14/N25) — exact stock deltas in one transaction; second cancel restores nothing", async ({
    request,
  }) => {
    const cookieA = cookieFor(USER_A, "user", 0);
    await redisClient.del(RATE_KEY_A);

    // Deltas, not absolutes — order 01's cancel (item 12 test) already
    // moved the VEG_1/FREE_1 baselines.
    const vegBefore = await productStock(VEG_1);
    const freeBefore = await freeItemStock(FREE_1);

    // (1) First cancel — 200, exact inverse deltas, status flipped.
    const flow06 = await startKnownOtpFlow(request, "O-E2E-OC-06", cookieA);
    const token06 = decodeFlowToken(flow06);
    const fullKey06 = `${token06}:cancel_order:user:O-E2E-OC-06`;

    let v = await verifyCancel(request, "O-E2E-OC-06", cookieA, flow06, KNOWN_CODE);
    expect(v.status).toBe(200);
    expect(v.body).toEqual({ status: "SUCCESS", message: "Order cancelled" });
    expect(await orderStatus("O-E2E-OC-06")).toBe("Cancelled");
    // Order 06 items: VEG_1 ×200 (non-free) + FREE_1 ×50 (free).
    expect(await productStock(VEG_1)).toBe(vegBefore + 200);
    expect(await freeItemStock(FREE_1)).toBe(freeBefore + 50);
    expect(await otpRecordCount(fullKey06)).toBe(0); // consumed

    // (2) Same flow cookie again — record consumed → 400, NO second
    //     restore (exactly-once).
    v = await verifyCancel(request, "O-E2E-OC-06", cookieA, flow06, KNOWN_CODE);
    expect(v.status).toBe(400);
    expect(v.body).toEqual({
      status: "ERROR",
      message: "OTP expired or not found. Please request a new OTP.",
    });
    expect(await productStock(VEG_1)).toBe(vegBefore + 200);
    expect(await freeItemStock(FREE_1)).toBe(freeBefore + 50);

    // (3) Fresh send-otp on the already-Cancelled order — the status
    //     guard (cancel-service 404→403→400) runs BEFORE the rate limit
    //     and OTP issuance (send-otp route L91 vs L136), so the N25
    //     friendly face 400s at send time: NO OTP record is created and
    //     stock stays at the exactly-once restore. (The verify-time race
    //     face — guard fails after a valid OTP, record stays — is item
    //     13(a)'s mutation case above.)
    const freshSend = await sendCancelOtp(request, "O-E2E-OC-06", cookieA);
    expect(freshSend.status).toBe(400);
    expect(freshSend.body).toEqual({
      status: "ERROR",
      message: "Only Order Placed orders can be cancelled",
    });
    expect(await productStock(VEG_1)).toBe(vegBefore + 200);
    expect(await freeItemStock(FREE_1)).toBe(freeBefore + 50);
    const rows06 = (await db`
      SELECT count(*)::int AS n FROM otp_verifications
      WHERE purpose = 'cancel_order' AND reference = 'O-E2E-OC-06'
    `) as unknown as Array<{ n: number }>;
    expect(Number(rows06[0]?.n ?? 0)).toBe(0); // first flow consumed; guard-created none
  });

  // ── item 18 (AC-4.16 / AC-4.18) — receipt download ────────────────

  test("item 18 (AC-4.18) — receipt returns %PDF magic with the attachment filename; admin allowed; unknown 404", async ({
    request,
  }) => {
    const cookieA = cookieFor(USER_A, "user", 0);
    const cookieAdmin = cookieFor(ADMIN_ID, "admin", 0);

    // Owner download — headers + magic bytes (ADR-0002 test requirement).
    let res = await request.get("/api/orders/O-E2E-OC-04/receipt", {
      headers: { cookie: cookieA },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/pdf");
    expect(res.headers()["content-disposition"]).toBe(
      'attachment; filename="O-E2E-OC-04_U-E2E-OC-A.pdf"'
    );
    const body = await res.body();
    expect(body.subarray(0, 4).toString("latin1")).toBe("%PDF");

    // Admin allowed (AC-4.16) — same order, filename still carries the
    // OWNER's id (receipt-service maps the order's user).
    res = await request.get("/api/orders/O-E2E-OC-04/receipt", {
      headers: { cookie: cookieAdmin },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toBe(
      'attachment; filename="O-E2E-OC-04_U-E2E-OC-A.pdf"'
    );
    expect((await res.body()).subarray(0, 4).toString("latin1")).toBe("%PDF");

    // Unknown order → 404 (receipt-service: 404 BEFORE ownership 403).
    res = await request.get("/api/orders/O-E2E-OC-999/receipt", {
      headers: { cookie: cookieA },
    });
    expect(res.status()).toBe(404);
    expect(await res.json()).toEqual({
      status: "ERROR",
      message: "Order not found",
    });
  });
});
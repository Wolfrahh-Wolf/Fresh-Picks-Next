/**
 * E2E: per-request session_version validation on the FU3 gap routes
 * (commit 2b) — mirrors ADR-0004 § Verification with the repo's live-dev
 * recipe (dev Postgres :5433 + dev Redis :6380 via shell-exported env).
 *
 * Coverage:
 * - Stale customer cookie → 401 on all five customer gap routes
 *   (cart GET, cart/items POST, cart/items/[item_id] PATCH,
 *   razorpay-order POST, verify POST) — including the two Razorpay routes,
 *   which must 401 BEFORE any Razorpay call (zero real API traffic).
 * - Stale admin cookie (passes the role gate) → 401 on all three admin
 *   gap routes (admin/inventory GET, products/[veg_id] PATCH,
 *   promo-items/[vf_id] PATCH).
 * - Bump-invalidation flow: current cookie 200 + cache key populated →
 *   SQL bump + DEL (the bump hook's EFFECT; the hook call itself is pinned
 *   by the 2a unit tests) → stale cookie 401 immediately → key refilled
 *   with the NEW version → fresh-version cookie 200.
 *
 * Fixture isolation: dedicated U-E2E-SV-001 / A-E2E-SV-001 rows — never
 * touches U-E2E-001 or the shared storageState. Serial mode + idempotent
 * beforeAll keep this deterministic under the repo's workers=1 local run
 * (CI workers=2 would otherwise split a file's tests across workers).
 *
 * Redis: the client below pins redis://localhost:6380 (the
 * docker-compose.dev.yml host port). Do NOT read process.env.REDIS_URL
 * here — global-setup's Object.assign overwrites it with the .env value,
 * which points at the forbidden prod Redis container.
 */

import { test, expect } from "@playwright/test";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import postgres from "postgres";
import Redis from "ioredis";

// ── Load .env BEFORE any module-level code ─────────────────────────
// Same parser as auth.setup.ts / global-setup.ts. Note: .env carries
// REDIS_URL (forbidden prod port) — the Redis client below deliberately
// ignores process.env.REDIS_URL and pins the dev port.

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
//    the .env POSTGRES_* connection. Mirrors auth.setup.ts. .env carries
//    no DATABASE_URL key, so a shell-exported DATABASE_URL survives the
//    Object.assign above.

const db = postgres(
  process.env.DATABASE_URL ??
    `postgresql://${env.POSTGRES_USER}:${env.POSTGRES_PASSWORD}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}/${env.POSTGRES_DB}`,
  { max: 3 }
);

// ── Redis client — PINNED to the dev-stack host port (see header). ────
const redisClient = new Redis("redis://localhost:6380", {
  maxRetriesPerRequest: 1,
  retryStrategy: () => null, // fail fast when the dev Redis is down
});

// ── Fixtures ─────────────────────────────────────────────────────────
// Non-numeric id shapes stay outside the app's ^U[0-9]+$ max-scan in
// src/lib/ids (same rationale as global-setup.ts's U-E2E-001).

const SV_USER_ID = "U-E2E-SV-001";
const SV_ADMIN_ID = "A-E2E-SV-001";
const STALE_VERSION = 5; // differs from any fixture row's DB version
const EXPIRED_MESSAGE = "Session expired. Please log in again.";
const USER_KEY = `sess:ver:users:${SV_USER_ID}`;
const ADMIN_KEY = `sess:ver:admins:${SV_ADMIN_ID}`;

/**
 * Build a forged session cookie string that the app will accept.
 * Mirrors tests/e2e/auth.setup.ts (base64url payload + HMAC-SHA256 hex),
 * parameterized by role. The secret is read from .env at runtime and
 * stays in memory only — never logged, never printed.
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

async function deleteFixtures() {
  // FK-safe: this spec never creates orders (the Razorpay legs 401 before
  // any Razorpay/order work), so nothing references the fixture rows.
  await db`DELETE FROM cart_items WHERE user_id = ${SV_USER_ID}`;
  await db`DELETE FROM users WHERE user_id = ${SV_USER_ID}`;
  await db`DELETE FROM admins WHERE admin_id = ${SV_ADMIN_ID}`;
  await redisClient.del(USER_KEY, ADMIN_KEY).catch(() => undefined);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  // Idempotent: clear any rows left by a crashed previous run, then insert
  // fresh fixtures at session_version 0.
  await deleteFixtures();

  const bcrypt = (await import("bcrypt")).default;
  const hashedPassword = await bcrypt.hash("TestPass123!", 12);

  // Columns exactly as src/db/schema.ts users (shape mirrors global-setup).
  await db`
    INSERT INTO users (
      user_id, username, password, full_name, email, phone, address,
      session_version
    ) VALUES (
      ${SV_USER_ID}, 'e2e-sv-user', ${hashedPassword}, 'E2E SV User',
      'e2e-sv-user@freshpicks.test', '9876500011',
      '1 SV Street, Test Area, 110002', 0
    )
  `;

  // admins columns exactly as src/db/schema.ts admins. The password hash
  // is never used (auth here is via the forged cookie).
  await db`
    INSERT INTO admins (
      admin_id, username, password, admin_name, email, session_version
    ) VALUES (
      ${SV_ADMIN_ID}, 'e2e-sv-admin', ${hashedPassword}, 'E2E SV Admin',
      'e2e-sv-admin@freshpicks.test', 0
    )
  `;
});

test.afterAll(async () => {
  try {
    await deleteFixtures();
  } finally {
    await redisClient.quit().catch(() => undefined);
    await db.end();
  }
});

// ── Tests ────────────────────────────────────────────────────────────

test("stale customer cookie is rejected on all five customer gap routes", async ({
  request,
}) => {
  const headers = {
    cookie: `fp_session=${forgeSessionCookie(SV_USER_ID, "user", STALE_VERSION)}`,
  };

  // 1. GET /api/cart
  let res = await request.get("/api/cart", { headers });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });

  // 2. POST /api/cart/items — rejected before product/cart logic.
  res = await request.post("/api/cart/items", {
    headers,
    data: { veg_id: "V-E2E-SV-000", qty_g: 100 },
  });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });

  // 3. PATCH /api/cart/items/[item_id] — rejected before cart lookup.
  res = await request.patch("/api/cart/items/E2E-SV-NONE", {
    headers,
    data: { qty_g: 100 },
  });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });

  // 4. POST /api/checkout/razorpay-order — 401 BEFORE any Razorpay call
  //    (zero real Razorpay API traffic).
  res = await request.post("/api/checkout/razorpay-order", {
    headers,
    data: { delivery_slot: "Morning" },
  });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });

  // 5. POST /api/checkout/verify — 401 BEFORE any Razorpay verification.
  res = await request.post("/api/checkout/verify", {
    headers,
    data: {
      razorpay_order_id: "e2e-sv-order-1",
      razorpay_payment_id: "e2e-sv-pay-1",
      razorpay_signature: "e2e-sv-sig-1",
    },
  });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });
});

test("stale admin cookie is rejected on all three admin gap routes", async ({
  request,
}) => {
  const headers = {
    cookie: `fp_session=${forgeSessionCookie(SV_ADMIN_ID, "admin", STALE_VERSION)}`,
  };

  // 1. GET /api/admin/inventory — role gate passes, version check fails.
  let res = await request.get("/api/admin/inventory", { headers });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });

  // 2. PATCH /api/products/[veg_id] — rejected before body parse / UPDATE.
  res = await request.patch("/api/products/V-E2E-SV-000", {
    headers,
    data: { stock_g: 100 },
  });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });

  // 3. PATCH /api/promo-items/[vf_id] — rejected before body parse / UPDATE.
  res = await request.patch("/api/promo-items/F-E2E-SV-000", {
    headers,
    data: { stock_g: 100 },
  });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });
});

test("bump invalidation: stale 401 immediately, cache refills, fresh cookie passes", async ({
  request,
}) => {
  // 1. Read the fixture user's CURRENT DB version.
  const versionRows = (await db`
    SELECT session_version FROM users WHERE user_id = ${SV_USER_ID}
  `) as unknown as Array<{ session_version: number }>;
  const currentVersion = versionRows[0].session_version;

  // 2. Current-version cookie → 200 (populates the cache key on MISS).
  const freshHeaders = {
    cookie: `fp_session=${forgeSessionCookie(SV_USER_ID, "user", currentVersion)}`,
  };
  let res = await request.get("/api/cart", { headers: freshHeaders });
  expect(res.status()).toBe(200);

  // 3. Cache key exists with the current version.
  expect(await redisClient.get(USER_KEY)).toBe(String(currentVersion));

  // 4. Simulate a bump hook's EFFECT: SQL bump + DEL. (The hook call
  //    itself is pinned by the 2a unit tests on every bump route.)
  await db`
    UPDATE users SET session_version = session_version + 1
    WHERE user_id = ${SV_USER_ID}
  `;
  await redisClient.del(USER_KEY);

  // 5. The old-version cookie is now stale → 401 IMMEDIATELY.
  res = await request.get("/api/cart", { headers: freshHeaders });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({
    status: "ERROR",
    message: EXPIRED_MESSAGE,
  });

  // 6. The mismatch path refilled the key with the NEW DB version.
  expect(await redisClient.get(USER_KEY)).toBe(String(currentVersion + 1));

  // 7. A fresh cookie carrying the new version passes again.
  const reloggedHeaders = {
    cookie: `fp_session=${forgeSessionCookie(
      SV_USER_ID,
      "user",
      currentVersion + 1
    )}`,
  };
  res = await request.get("/api/cart", { headers: reloggedHeaders });
  expect(res.status()).toBe(200);
});
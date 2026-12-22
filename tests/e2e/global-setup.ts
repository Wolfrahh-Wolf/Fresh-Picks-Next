import type { FullConfig } from "@playwright/test";
import fs from "fs";
import path from "path";
import postgres from "postgres";

/**
 * Global setup: runs ONCE before all E2E tests (wired in
 * playwright.config.ts; the top-level webServer starts before it).
 *
 * Creates the dedicated E2E test user (e2e-test-user) so every run starts
 * from a known authenticated state. Idempotent: an existing user row is
 * left untouched — never mutated or replaced (the retained U-E2E-001
 * provisioning keeps its identity across runs).
 *
 * DB connection mirrors src/db env resolution: DATABASE_URL wins
 * (Dockerized-dev recipe), .env POSTGRES_* fallback (plain .env recipe) —
 * the same pattern auth.setup.ts uses. .env is loaded BEFORE the pool URL
 * is built; src/db resolves the URL at module-eval time, so a static
 * import here would bake the fallback before .env is visible to this file.
 */

// ── Load .env BEFORE the pool URL is resolved ─────────────────────────
// Same parser/pattern as auth.setup.ts. .env carries no DATABASE_URL key,
// so a shell-exported DATABASE_URL survives the Object.assign.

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

const db = postgres(
  process.env.DATABASE_URL ??
    `postgresql://${env.POSTGRES_USER}:${env.POSTGRES_PASSWORD}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}/${env.POSTGRES_DB}`,
  { max: 5 }
);

/**
 * Fixed fixture id — deliberate:
 * - seed precedent: src/db/seed.ts inserts explicit fixed user_ids;
 * - stable identity across teardown/recreate cycles (deterministic E2E
 *   debugging);
 * - the non-numeric shape stays outside the `^U[0-9]+$` numeric max-scan
 *   in src/lib/ids nextUserId (ids.ts documents foreign-shaped fixture
 *   rows), so seeding never perturbs the app's id sequence;
 * - matches the retained manual provisioning (U-E2E-001).
 */
const TEST_USER_ID = "U-E2E-001";

export default async function globalSetup(_config: FullConfig) {
  const username = "e2e-test-user";
  const password = "TestPass123!";
  const email = "e2e-test@freshpicks.test";
  const phone = "9876543210";
  const fullName = "E2E Test User";
  // users.address is a single varchar(256) in the current schema
  // (src/db/schema.ts — the old door/street/area/pincode columns, plus
  // is_active/is_verified/role/created_at/updated_at, do NOT exist there).
  // Shape mirrors seed.ts ("123, Main St, Chennai, 600001").
  const address = "1 Test Street, Test Area, 110001";

  try {
    // Idempotent: if the user already exists, leave it alone.
    const existing = await db`
      SELECT user_id FROM users WHERE username = ${username} LIMIT 1
    `;

    if (existing.length > 0) {
      console.log("[global-setup] Test user already exists, skipping creation");
      return;
    }

    // Hash the password using the same method as the app (bcrypt, cost 12
    // — src/lib/auth.ts). E2E auth uses a forged session cookie, so the
    // hash only matters for password-based flows.
    const bcrypt = (await import("bcrypt")).default;
    const hashedPassword = await bcrypt.hash(password, 12);

    // Create the test user — columns exactly as src/db/schema.ts users.
    await db`
      INSERT INTO users (
        user_id, username, password, full_name, email, phone, address,
        session_version
      ) VALUES (
        ${TEST_USER_ID}, ${username}, ${hashedPassword}, ${fullName},
        ${email}, ${phone}, ${address}, 0
      )
    `;

    console.log("[global-setup] Test user created:", username);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[global-setup] Failed to create test user:", message);
    // Fail the setup so tests don't run with broken auth
    throw err;
  } finally {
    // Close the pool so the runner process can exit — postgres.js keeps
    // idle sockets ref'd otherwise (README: teardown/cleanup).
    await db.end();
  }
}

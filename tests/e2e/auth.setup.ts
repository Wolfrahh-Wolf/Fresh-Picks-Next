/* eslint-disable react-hooks/rules-of-hooks */
import { test as base, expect } from "@playwright/test";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import postgres from "postgres";

/**
 * Auth setup — extends Playwright with a forged session cookie.
 *
 * The session cookie is built to match the app's session format so the
 * app treats it as a valid authenticated session without needing to
 * go through the login/OTP flow.
 *
 * The cookie is added directly to the browser context via addCookies().
 *
 * The forged session cookie uses the real SESSION_HMAC_SECRET from .env.
 */

// ── Load .env BEFORE any module-level code ─────────────────────────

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

// ── DB pool (hardcoded from .env) ────────────────────────────────────

const db = postgres(
  `postgresql://${env.POSTGRES_USER}:${env.POSTGRES_PASSWORD}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}/${env.POSTGRES_DB}`,
  { max: 5 }
);

/**
 * Build a forged session cookie string that the app will accept.
 */
function forgeSessionCookie(
  subjectId: string,
  sessionVersion: number
): string {
  const secret = process.env.SESSION_HMAC_SECRET || "a".repeat(64);

  const payload = {
    subject_id: subjectId,
    role: "user" as const,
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

export const test = base.extend({
  context: async ({ context }, use) => {
    // Get the user's user_id from the DB.
    // session_version is not in the DB yet (schema behind on migrations), default to 0.
    const userIdResult = await db`SELECT user_id FROM users WHERE username = 'e2e-test-user' LIMIT 1`;
    const userIdRows = userIdResult as unknown as Array<{ user_id: string }>;
    const userId = userIdRows[0]?.user_id ?? "e2e-test-user";
    const sessionVersion = 0;

    const sessionCookie = forgeSessionCookie(userId, sessionVersion);

    // Add the forged session cookie directly to the browser context.
    // This bypasses the login flow entirely.
    await context.addCookies([
      {
        name: "fp_session",
        value: sessionCookie,
        domain: "localhost",
        path: "/",
        expires: Math.floor(Date.now() / 1000) + 4 * 60 * 60,
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);

    // Verify the cookie was added
    const cookies = await context.cookies("http://localhost:3000");
    console.log("[SETUP] Cookies before use:", cookies.map((c) => c.name));

    // Also persist storageState for the chromium project.
    const outputPath = path.join(__dirname, ".auth", "user.json");
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(
      outputPath,
      JSON.stringify(
        {
          cookies: cookies,
          origins: [],
        },
        null,
        2
      )
    );

    await use(context);
  },
});

/**
 * Setup test: navigate to dashboard with the forged session cookie.
 * This runs in the "setup" Playwright project.
 */
test("authenticate e2e-test-user", async ({ page }) => {
  // Navigate directly to dashboard — the forged session cookie should work.
  await page.goto("http://localhost:3000/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);

  // Save storage state.
  await page.context().storageState({
    path: path.join(__dirname, ".auth", "user.json"),
  });

  console.log("[SETUP] Authenticated via forged cookie and saved storage state.");
});

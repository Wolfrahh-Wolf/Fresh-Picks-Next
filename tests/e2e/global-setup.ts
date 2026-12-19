import type { FullConfig } from "@playwright/test";
import pool from "../../src/db";

/**
 * Global setup: runs ONCE before all E2E tests.
 * Creates a dedicated test user (e2e-test-user) in the database so
 * all E2E tests can start from a known authenticated state.
 *
 * The test user is created only if it does not already exist.
 */

export default async function globalSetup(_config: FullConfig) {
  const username = "e2e-test-user";
  const password = "TestPass123!";
  const email = "e2e-test@freshpicks.test";
  const phone = "9876543210";
  const fullName = "E2E Test User";
  const door = "1";
  const street = "Test Street";
  const area = "Test Area";
  const pincode = "110001";

  try {
    // Check if user already exists
    const existing = await pool`
      SELECT user_id FROM users WHERE username = ${username} LIMIT 1
    `;

    if (existing.length > 0) {
      console.log("[global-setup] Test user already exists, skipping creation");
      return;
    }

    // Hash the password using the same method as the app
    const bcrypt = (await import("bcrypt")).default;
    const hashedPassword = await bcrypt.hash(password, 12);

    // Create the test user
    await pool`
      INSERT INTO users (
        username, password, full_name, email, phone,
        door, street, area, pincode,
        is_active, is_verified, role, session_version, created_at, updated_at
      ) VALUES (
        ${username}, ${hashedPassword}, ${fullName}, ${email}, ${phone},
        ${door}, ${street}, ${area}, ${pincode},
        true, true, 'user', 0, NOW(), NOW()
      )
    `;

    console.log("[global-setup] Test user created:", username);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[global-setup] Failed to create test user:", message);
    // Fail the setup so tests don't run with broken auth
    throw err;
  }
}

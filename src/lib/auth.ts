/**
 * Auth utilities — bcrypt password hashing (cost 12), session_version checks.
 *
 * Per SECURITY.md: bcrypt cost 12, async-only API, bcrypt.compare for verification.
 * Audit note: bcrypt.compare is NOT guaranteed timing-safe by the library;
 * we add an extra constant-time layer on re-derived hashes where needed.
 */

import bcrypt from "bcrypt";
import crypto from "node:crypto";

// ── Config ─────────────────────────────────────────────────────────────────

const BCRYPT_COST = 12;

// ── Password hashing ───────────────────────────────────────────────────────

/**
 * Hash a password with bcrypt at cost factor 12.
 * Returns the self-describing `$2b$<cost>$<salt><hash>` string.
 *
 * SECURITY.md § Password hashing — async only, never *Sync variants.
 */
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_COST);
}

/**
 * Verify a plaintext password against a stored bcrypt hash.
 * Returns true on match, false otherwise.
 *
 * SECURITY.md § Password hashing — bcrypt.compare returns boolean,
 * format mismatch returns false, nothing thrown to the client.
 */
export async function verifyPassword(
  plain: string,
  stored: string
): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, stored);
  } catch {
    return false;
  }
}

// ── Timing-safe compare (constant-time string) ─────────────────────────────

/**
 * Constant-time string comparison — prevents timing attacks on OTP/password
 * comparisons where we control both operands.
 */
export function timingSafeCompare(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) {
    crypto.timingSafeEqual(
      Buffer.alloc(a.length + b.length),
      Buffer.alloc(a.length + b.length)
    );
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * Check if a session_version matches the current DB value.
 * If versions differ → session is stale (user was logged out elsewhere).
 */
export function checkSessionVersion(
  sessionVersion: number,
  dbVersion: number
): boolean {
  return sessionVersion === dbVersion;
}

// ── Bcrypt cost ────────────────────────────────────────────────────────────

export const BCRYPT_COST_FACTOR = BCRYPT_COST;

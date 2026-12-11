/**
 * OTP management — generation, hashing, verification, TTL expiration.
 *
 * Per SECURITY.md:
 * - 6+ digit codes
 * - Stored only as salted hash: `otp_hash = hex(SHA-256(otp_salt || ":" || code))`
 * - Constant-time compare against stored hash
 * - 10-minute TTL (`DEFAULT_OTP_TTL_MINUTES`)
 * - 5 verify attempts per flow → 429
 * - 3 sends per hour per email (enforced in routes, not this module)
 * - Never stored plaintext, never logged
 */

import crypto from "node:crypto";

// ── Config ─────────────────────────────────────────────────────────────────

const OTP_DIGIT_COUNT = 6;
const DEFAULT_OTP_TTL_MINUTES = 10;
const MAX_VERIFY_ATTEMPTS = 5;

// ── Types ──────────────────────────────────────────────────────────────────

export interface OtpRecord {
  otp_hash: string;
  otp_salt: string;
  expires_at: Date;
  attempts: number;
  recipient: string;
}

export interface OtpVerificationResult {
  valid: boolean;
  reason?: "expired" | "attempts_exceeded" | "incorrect" | "not_found";
}

// ── OTP generation ─────────────────────────────────────────────────────────

/**
 * Generate a cryptographically secure 6-digit OTP.
 */
export function generateOtp(): string {
  // Generate 6 random digits (0-9)
  const bytes = crypto.randomBytes(4);
  const num = bytes.readUInt32BE(0) % 1_000_000;
  return num.toString().padStart(OTP_DIGIT_COUNT, "0");
}

/**
 * Generate a random per-code salt (32 hex chars = 16 bytes).
 */
export function generateSalt(): string {
  return crypto.randomBytes(16).toString("hex");
}

/**
 * Hash an OTP code: `hex(SHA-256(salt + ":" + code))`.
 */
export function hashOtp(code: string, salt: string): string {
  const data = `${salt}:${code}`;
  return crypto.createHash("sha256").update(data).digest("hex");
}

// ── Verification ───────────────────────────────────────────────────────────

/**
 * Verify an OTP code against a stored hash in constant time.
 * Returns true on match, false otherwise.
 */
export function verifyOtpCode(
  code: string,
  storedHash: string,
  salt: string
): boolean {
  const computed = hashOtp(code, salt);
  return timingSafeCompare(computed, storedHash);
}

/**
 * Timing-safe string comparison.
 */
function timingSafeCompare(a: string, b: string): boolean {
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

// ── TTL helpers ────────────────────────────────────────────────────────────

/**
 * Get the expiry date for an OTP (TTL minutes from now).
 */
export function getOtpExpiry(ttlMinutes = DEFAULT_OTP_TTL_MINUTES): Date {
  const expiry = new Date();
  expiry.setMinutes(expiry.getMinutes() + ttlMinutes);
  return expiry;
}

/**
 * Check if an OTP record has expired.
 */
export function isOtpExpired(expiresAt: Date): boolean {
  return new Date() > expiresAt;
}

/**
 * Check if verify attempts have been exhausted.
 */
export function hasAttemptsExceeded(attempts: number): boolean {
  return attempts >= MAX_VERIFY_ATTEMPTS;
}

export { DEFAULT_OTP_TTL_MINUTES, MAX_VERIFY_ATTEMPTS, OTP_DIGIT_COUNT };

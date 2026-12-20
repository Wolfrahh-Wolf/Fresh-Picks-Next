/**
 * Rate Limiting Service — Redis-backed windowed counters.
 *
 * Wrappers:
 *   - loginRateLimit(role, username, ip?) — 5 attempts per 15 min per account+IP
 *   - otpSendRateLimit(email, purpose) — 3 per hour per email
 *   - otpVerifyRateLimit() — no-op, enforcement via DB attempts counter
 *   - passwordResetRateLimit(email) — 3 per hour per email
 *
 * Redis down → fail closed: return { allowed: false, retryAfter: 300 } (5 min).
 * Uses the existing `redis` default export from `@/lib/redis`.
 */

import redis, { ensureConnected } from "./redis";

// ── Types ──────────────────────────────────────────────────────────────────

export interface RateLimitResult {
  allowed: boolean;
  retryAfter: number; // seconds until the window resets
  temporary?: boolean; // true when Redis is down (caller should return 503)
}

// ── Core ───────────────────────────────────────────────────────────────────

/**
 * Check a Redis-backed windowed counter.
 *
 * Strategy: use Redis INCR + EXPIRE to count requests within a time window.
 * On first request (key doesn't exist), set expiry for the window.
 * Redis down → fail closed.
 */
async function checkWindowCounter(
  key: string,
  maxAttempts: number,
  windowMs: number
): Promise<RateLimitResult> {
  try {
    await ensureConnected();

    const current = await redis.incr(key);
    if (current === 1) {
      // First request in this window — set TTL
      await redis.expire(key, Math.ceil(windowMs / 1000));
      return { allowed: true, retryAfter: 0 };
    }

    // Get remaining TTL to calculate retry-after
    const ttl = await redis.ttl(key);
    if (ttl <= 0) {
      // Window expired between incr and ttl — allow
      await redis.del(key);
      return { allowed: true, retryAfter: 0 };
    }

    if (current > maxAttempts) {
      return { allowed: false, retryAfter: ttl };
    }

    return { allowed: true, retryAfter: 0 };
  } catch {
    // Redis down → fail closed with temporary flag
    return { allowed: false, retryAfter: 300, temporary: true };
  }
}

/**
 * Reset a rate limit counter (for resend OTP flows).
 */
async function resetRateLimit(key: string): Promise<void> {
  try {
    await ensureConnected();
    await redis.del(key);
  } catch {
    // If Redis is down, the resend itself will fail closed
  }
  return;
}

// ── Wrapper APIs ───────────────────────────────────────────────────────────

/**
 * Login rate limit: 5 attempts per 15 minutes per account+IP.
 */
export async function loginRateLimit(
  role: string,
  username: string,
  ip?: string
): Promise<RateLimitResult> {
  return checkWindowCounter(
    `login:${role}:${username}:${ip ?? "no-ip"}`,
    5,
    15 * 60 * 1000 // 15 minutes
  );
}

/**
 * OTP send rate limit: 3 per hour per email+purpose.
 */
export async function otpSendRateLimit(email: string, purpose: string): Promise<RateLimitResult> {
  return checkWindowCounter(
    `otp-send:${purpose}:${email.toLowerCase()}`,
    3,
    60 * 60 * 1000 // 1 hour
  );
}

/**
 * OTP verify rate limit: 5 per flow (handled in DB via attempts column).
 * This wrapper exists for consistency; the actual enforcement is in the verify-otp route.
 */
export function otpVerifyRateLimit(): RateLimitResult {
  // OTP verification is rate-limited per-flow via the attempts column in the DB.
  // This wrapper always allows; the route checks the DB counter.
  return { allowed: true, retryAfter: 0 };
}

/**
 * Password reset rate limit: 3 per hour per email.
 */
export async function passwordResetRateLimit(email: string): Promise<RateLimitResult> {
  return checkWindowCounter(
    `reset:${email.toLowerCase()}`,
    3,
    60 * 60 * 1000 // 1 hour
  );
}

/**
 * Reset the rate limit counter for a specific key (used by resend OTP).
 */
export function resetRateLimitKey(key: string): void {
  void resetRateLimit(key);
}

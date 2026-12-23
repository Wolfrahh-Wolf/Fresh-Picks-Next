/**
 * Cache-backed per-request session_version check (ADR-0004 "Validation" +
 * FU3 decision D10 — the helper the ADR-0004 gap fix is built on).
 *
 * Every authenticated request carrying a session cookie must verify the
 * cookie's `session_version` against the DB's current value. A mismatch means
 * the account's version was bumped (login elsewhere, password change, reset)
 * → the route must answer 401 "Session expired. Please log in again."
 *
 * Cache design (FU3 § B2 — binding):
 * - Key schema: `sess:ver:<table>:<subject_id>` — e.g. `sess:ver:users:U0001`,
 *   `sess:ver:admins:A0001`. One entry per SUBJECT (not per cookie): one DEL
 *   per bump invalidates every cookie of that subject.
 * - Value: the current integer session_version as a plain string (NOT a
 *   per-cookie verdict).
 * - TTL: 60 seconds — matches the lib/cache.ts products/inventory convention.
 * - Bounded staleness: worst case ≤ 60s. The window arises only from the
 *   classic UPDATE→DEL race — a concurrent reader caches the pre-bump value
 *   between the UPDATE commit and the DEL hook, and its SETEX lands after the
 *   DEL. Normal-case invalidation is immediate via the DEL hook; the 60s TTL
 *   bounds the race window. Double-delete (DEL before + after UPDATE) narrows
 *   but does not eliminate the window — recorded as an option for
 *   security-auditor consideration, NOT planned.
 * - Fail-open to direct DB read (ADR-0004:28: "on cache miss/Redis failure the
 *   validation falls back to a direct DB read" — Redis is an acceleration, not
 *   a dependency). GET error → log + treat as miss → DB read → best-effort
 *   SETEX refill. Fail-closed (503) would let a Redis outage take down every
 *   authenticated route; the 401 guarantee is unchanged under fail-open
 *   because the check still runs against the DB source of truth. Mirrors the
 *   lib/cache.ts:8–10 failure philosophy (log + degrade, never throw into a
 *   route). Contrast lib/rate-limit.ts, which fails CLOSED — a bypassable
 *   limiter is itself the vulnerability; here the DB fallback preserves
 *   correctness.
 *
 * MANDATORY HOOK: every `session_version` UPDATE must call
 * `delSessionVersionKey(table, subjectId)` DIRECTLY after the UPDATE (the six
 * login / password-change / reset sites do; seed inserts need no hook — fresh
 * rows have version 0 and no sessions exist yet). If an admin-driven
 * session-invalidation endpoint is ever added, this hook is MANDATORY there
 * too.
 */

import type { SessionPayload } from "@/lib/session";
import pool from "@/db";
import redis, { ensureConnected } from "@/lib/redis";

// ── Config ──────────────────────────────────────────────────────────────────

/** Cache TTL in seconds (lib/cache.ts convention: products/inventory = 60). */
export const SESSION_VERSION_TTL_SECONDS = 60;

/** Tables carrying a session_version column that cookies reference. */
export type SessionTable = "users" | "admins";

// ── Key schema ──────────────────────────────────────────────────────────────

/** `sess:ver:<table>:<subject_id>` — in-repo prefix convention (cat:, rl:, …). */
export function sessionVersionKey(
  table: SessionTable,
  subjectId: string
): string {
  return `sess:ver:${table}:${subjectId}`;
}

// ── DB source of truth ──────────────────────────────────────────────────────

/**
 * Read the current session_version for a subject. Returns null when the row
 * is gone (deleted account) — a cookie for a missing subject is never current.
 *
 * Explicit per-table queries (no dynamic SQL); subject_id is always a
 * parameterized value.
 */
async function readDbVersion(
  table: SessionTable,
  subjectId: string
): Promise<number | null> {
  if (table === "users") {
    const rows = await pool`SELECT session_version FROM users WHERE user_id = ${subjectId}`;
    const typed = rows as unknown as Array<{ session_version: number }>;
    return typed[0]?.session_version ?? null;
  }
  const rows = await pool`SELECT session_version FROM admins WHERE admin_id = ${subjectId}`;
  const typed = rows as unknown as Array<{ session_version: number }>;
  return typed[0]?.session_version ?? null;
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Per-request check: does the cookie's session_version still match the DB?
 *
 * HIT  → compare against the cached value (no DB read).
 * MISS / Redis GET failure / corrupt value → direct DB read (fail-open) →
 * best-effort SETEX refill → compare.
 *
 * Never throws into the route: Redis failures degrade to the DB path; a DB
 * failure propagates to the route's own catch (same as every pool-using
 * route) — the cache layer itself adds no new failure mode.
 */
export async function isSessionVersionCurrent(
  table: SessionTable,
  subjectId: string,
  cookieVersion: number
): Promise<boolean> {
  const key = sessionVersionKey(table, subjectId);

  // 1. Cache GET — error → log + treat as miss (fail-open to DB).
  let cached: string | null = null;
  try {
    await ensureConnected();
    cached = await redis.get(key);
  } catch (err) {
    console.error(
      `session-version GET ${key}:`,
      err instanceof Error ? err.message : String(err)
    );
    cached = null;
  }

  if (cached !== null) {
    const parsed = parseInt(cached, 10);
    if (!Number.isNaN(parsed)) {
      return parsed === cookieVersion;
    }
    // Corrupt cache value → fall through to the DB read (and overwrite on
    // refill below).
  }

  // 2. MISS (or corrupt value) → direct DB read (source of truth).
  const dbVersion = await readDbVersion(table, subjectId);
  if (dbVersion === null) {
    // Subject row gone (deleted account) → the cookie can never be current.
    return false;
  }

  // 3. Best-effort refill (SET failure → noop, logged — next request is a
  //    cache miss; the DB fallback path stays correct).
  try {
    await ensureConnected();
    await redis.setex(key, SESSION_VERSION_TTL_SECONDS, String(dbVersion));
  } catch (err) {
    console.error(
      `session-version SET ${key}:`,
      err instanceof Error ? err.message : String(err)
    );
    // No-op on failure — cache miss on next request.
  }

  return dbVersion === cookieVersion;
}

/**
 * Payload-shaped wrapper for routes that already hold a parsed session
 * (FU3 commit 2b): maps the cookie's role to its subject table —
 * `"admin"` → `admins`, every other role → `users` — and delegates to
 * `isSessionVersionCurrent`.
 *
 * Admin routes call this AFTER their role gate (only `admins` rows are ever
 * consulted there); customer routes pass user payloads. A false verdict
 * (stale version or missing subject row) means the route must answer 401
 * "Session expired. Please log in again."
 */
export async function isSessionPayloadCurrent(
  payload: SessionPayload
): Promise<boolean> {
  const table: SessionTable = payload.role === "admin" ? "admins" : "users";
  return isSessionVersionCurrent(
    table,
    payload.subject_id,
    payload.session_version
  );
}

/**
 * Invalidate the cached version for a subject. Call DIRECTLY after any
 * `session_version` UPDATE (see module header — mandatory hook; DEL-before
 * would let a concurrent read re-cache the pre-bump value with a longer
 * life). Failures are logged and swallowed: the 60s TTL bounds any stale
 * cache window.
 */
export async function delSessionVersionKey(
  table: SessionTable,
  subjectId: string
): Promise<void> {
  const key = sessionVersionKey(table, subjectId);
  try {
    await ensureConnected();
    await redis.del(key);
  } catch (err) {
    console.error(
      `session-version DEL ${key}:`,
      err instanceof Error ? err.message : String(err)
    );
    // No-op on failure — the cached value expires via TTL (≤ 60s).
  }
}

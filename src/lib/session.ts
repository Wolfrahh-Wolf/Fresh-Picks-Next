/**
 * Session management — HMAC-SHA256 signed cookies (ADR-0004).
 *
 * Cookie name: `fp_session`
 * Payload: `{ subject_id, role, session_version, exp }` (ISO-8601 UTC expiry)
 * Signed with HMAC-SHA256 using `SESSION_HMAC_SECRET` from `.env`.
 * Cookie attributes: HttpOnly, Secure, SameSite=Lax, absolute expiry.
 */

import crypto from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

// ── Types ──────────────────────────────────────────────────────────────────

export interface SessionPayload {
  subject_id: string;
  role: "user" | "admin";
  session_version: number;
  exp: string; // ISO-8601 UTC absolute expiry
}

export interface SessionCookie {
  payload: SessionPayload;
  signature: string;
}

export interface ParsedSession {
  payload?: SessionPayload;
  valid: boolean;
  reason?: string;
}

// ── Config ─────────────────────────────────────────────────────────────────

const SESSION_COOKIE_NAME = "fp_session";
const HMAC_ALGORITHM = "sha256";
const DEFAULT_TTL_HOURS = 4;

// Cookie security: Secure flag is only set in production.
// Breaks localhost HTTP dev otherwise.
const IS_SECURE = process.env.NODE_ENV === "production";

function getHmacSecret(): string {
  const secret = process.env.SESSION_HMAC_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "SESSION_HMAC_SECRET must be set and at least 32 hex chars (32 bytes)"
    );
  }
  return secret;
}

function getTtlHours(): number {
  const env = process.env.SESSION_TTL_HOURS;
  if (env) {
    const n = parseInt(env, 10);
    if (!Number.isNaN(n) && n > 0) return n;
  }
  return DEFAULT_TTL_HOURS;
}

function ttlMs(): number {
  return getTtlHours() * 60 * 60 * 1000;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function padHex(h: string, len: number): string {
  return h.padStart(len, "0");
}

/**
 * Sign payload → `${base64url(payload)}.${hmac-signature}`
 * Payload is JSON → base64url-encoded.
 */
function sign(payload: SessionPayload, secret: string): string {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json).toString("base64url");
  const mac = crypto
    .createHmac(HMAC_ALGORITHM, secret)
    .update(b64)
    .digest("hex");
  return `${b64}.${mac}`;
}

/**
 * Verify signature → decoded payload, or null on failure.
 */
function verify(raw: string, secret: string): SessionPayload | null {
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [b64, mac] = parts;

  // Verify signature with constant-time comparison
  const expected = crypto
    .createHmac(HMAC_ALGORITHM, secret)
    .update(b64)
    .digest("hex");
  if (!timingSafeCompare(mac, expected)) return null;

  let payload: SessionPayload;
  try {
    payload = JSON.parse(Buffer.from(b64, "base64url").toString("utf-8"));
  } catch {
    return null;
  }

  // Validate required fields
  if (
    !payload.subject_id ||
    !payload.role ||
    typeof payload.session_version !== "number" ||
    !payload.exp
  ) {
    return null;
  }

  // Check expiry
  const expDate = new Date(payload.exp);
  if (isNaN(expDate.getTime()) || expDate <= new Date()) {
    return null;
  }

  return payload;
}

/**
 * Constant-time string comparison (prevents timing attacks).
 */
function timingSafeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    // Run a dummy compare to keep timing constant
    crypto.timingSafeEqual(
      Buffer.alloc(a.length + b.length),
      Buffer.alloc(a.length + b.length)
    );
    return false;
  }
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  const result = crypto.timingSafeEqual(bufA, bufB);
  return result;
}

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Create a session cookie string (for Set-Cookie header).
 */
export function createSessionCookie(payload: SessionPayload): string {
  const secret = getHmacSecret();
  const signed = sign(payload, secret);
  const expires = payload.exp;
  return `${SESSION_COOKIE_NAME}=${signed}; Path=/; HttpOnly; Secure=${IS_SECURE}; SameSite=Lax; Expires=${new Date(expires).toUTCString()}`;
}

/**
 * Clear the session cookie (logout).
 */
export function clearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure=${IS_SECURE}; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

/**
 * Create a session payload for the given subject.
 */
export function createSessionPayload(
  subjectId: string,
  role: "user" | "admin",
  sessionVersion: number
): SessionPayload {
  const ttl = ttlMs();
  const exp = new Date(Date.now() + ttl).toISOString();
  return { subject_id: subjectId, role, session_version: sessionVersion, exp };
}

/**
 * Parse and verify a session from a raw cookie value.
 * Returns `{ valid: true, payload }` or `{ valid: false, reason }`.
 */
export function parseSession(raw: string): ParsedSession {
  if (!raw) {
    return { valid: false, reason: "no session cookie" };
  }
  const secret = getHmacSecret();
  const payload = verify(raw, secret);
  if (!payload) {
    return { valid: false, reason: "invalid signature or payload" };
  }
  return { valid: true, payload };
}

/**
 * Extract session from a Next.js request, parse, and verify.
 */
export function getSessionFromRequest(
  req: NextRequest
): ParsedSession | null {
  try {
    const raw = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!raw) return null;
    return parseSession(raw);
  } catch {
    return null;
  }
}

/**
 * Attach session cookie to a NextResponse.
 */
export function setSessionCookie(
  response: NextResponse,
  cookie: string
): void {
  response.headers.set("Set-Cookie", cookie);
}

/**
 * Clear session cookie on a NextResponse.
 */
export function clearSessionOnResponse(response: NextResponse): void {
  response.headers.set("Set-Cookie", clearSessionCookie());
}

// ── Re-export for convenience ──────────────────────────────────────────────

export { SESSION_COOKIE_NAME, timingSafeCompare };

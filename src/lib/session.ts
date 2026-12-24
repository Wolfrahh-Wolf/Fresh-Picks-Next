/**
 * Session management — HMAC-SHA256 signed cookies (ADR-0004).
 *
 * Cookie name: `fp_session`
 * Payload: `{ subject_id, role, session_version, exp }` (ISO-8601 UTC expiry)
 * Signed with HMAC-SHA256 using `SESSION_HMAC_SECRET` from `.env`.
 * Cookie attributes: HttpOnly, Secure, SameSite=Lax, absolute expiry.
 */

import type { NextRequest, NextResponse } from "next/server";

// ── Web Crypto helpers (Edge Runtime compatible) ────────────────────────────
// Replaces Node.js `crypto` with Web Crypto API (crypto.subtle) which is
// available in Next.js Edge Runtime.

function hexEncode(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacSha256(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message)
  );
  return hexEncode(new Uint8Array(signature));
}

function timingSafeCompare(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);

  if (bufA.length !== bufB.length) {
    // Constant-time: XOR equal-length buffers anyway
    const dummy = new Uint8Array(bufA.length + bufB.length);
    for (let i = 0; i < dummy.length; i++) {
      dummy[i] = i < bufA.length ? bufA[i] : bufB[i - bufA.length];
    }
    return false;
  }

  let result = 0;
  for (let i = 0; i < bufA.length; i++) {
    result |= bufA[i] ^ bufB[i];
  }
  return result === 0;
}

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
const DEFAULT_TTL_HOURS = 4;

// Cookie security: Secure flag always set (per SECURITY.md).
// Modern browsers handle Secure cookies on localhost fine.
const IS_SECURE = true;

function getHmacSecret(): string {
  const secret = process.env.SESSION_HMAC_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "SESSION_HMAC_SECRET must be set and at least 32 characters long (SECURITY.md recommends 64 hex chars = 32 random bytes)"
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

/**
 * Sign payload → `${base64url(payload)}.${hmac-signature}`
 * Payload is JSON → base64url-encoded.
 */
async function sign(payload: SessionPayload, secret: string): Promise<string> {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json).toString("base64url");
  const mac = await hmacSha256(secret, b64);
  return `${b64}.${mac}`;
}

/**
 * Verify signature → decoded payload, or null on failure.
 */
async function verify(raw: string, secret: string): Promise<SessionPayload | null> {
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [b64, mac] = parts;

  // Verify signature with constant-time comparison
  const expected = await hmacSha256(secret, b64);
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

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Create a session cookie string (for Set-Cookie header).
 */
export async function createSessionCookie(payload: SessionPayload): Promise<string> {
  const secret = getHmacSecret();
  const signed = await sign(payload, secret);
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
export async function parseSession(raw: string): Promise<ParsedSession> {
  if (!raw) {
    return { valid: false, reason: "no session cookie" };
  }
  const secret = getHmacSecret();
  const payload = await verify(raw, secret);
  if (!payload) {
    return { valid: false, reason: "invalid signature or payload" };
  }
  return { valid: true, payload };
}

/**
 * Extract session from a Next.js request, parse, and verify.
 */
export async function getSessionFromRequest(
  req: NextRequest
): Promise<ParsedSession | null> {
  try {
    const raw = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!raw) return null;
    return await parseSession(raw);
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

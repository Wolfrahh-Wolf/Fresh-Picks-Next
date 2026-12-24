/**
 * fp_flow cookie — signed short-lived email-flow token (FU3 commit 5, D8).
 *
 * Cookie format: `${base64url(payload)}.${hmacHex}` where
 * payload = `${clientToken}:${expiryISO}` — mirroring lib/session.ts's
 * fp_session shape (base64url payload avoids colon/space hazards inside a
 * cookie value; "." is cookie-safe and absent from base64url).
 *
 * Signed with HMAC-SHA256 using SESSION_HMAC_SECRET — the SAME secret as
 * fp_session (S11 "exactly four secrets") — under a domain-separated label
 * (`fp_flow|...`) so a flow signature can never be replayed as a session
 * signature, or vice versa. SECURITY.md:26 requires a "signed short-lived
 * flow cookie"; before FU3 the cookie was the unsigned `${token}:${expiry}`
 * pair, so any client could forge one.
 *
 * Web Crypto (crypto.subtle) — Edge Runtime compatible, mirroring lib/session.ts.
 * The HMAC helpers below are intentional local copies: route tests mock
 * @/lib/session wholesale (createSessionPayload/createSessionCookie only), so
 * importing helpers from session.ts here would break under those mocks.
 */

// ── Web Crypto helpers (Edge Runtime compatible) ────────────────────────────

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

// ── Config ──────────────────────────────────────────────────────────────────

// Domain-separation label: the HMAC input is
// `fp_flow|<base64url(token:expiryISO)>` — flowMessage() signs the
// base64url-encoded payload, not the raw pair — so the raw value signed
// for fp_session (or anything else) never validates.
const FLOW_COOKIE_LABEL = "fp_flow";

function getHmacSecret(): string {
  const secret = process.env.SESSION_HMAC_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "SESSION_HMAC_SECRET must be set and at least 32 characters long (SECURITY.md recommends 64 hex chars = 32 random bytes)"
    );
  }
  return secret;
}

function flowMessage(b64Payload: string): string {
  return `${FLOW_COOKIE_LABEL}|${b64Payload}`;
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Sign a flow cookie value for the given token/expiry.
 * Returns `${base64url(token:expiryISO)}.${hmacHex}`.
 */
export async function signFlowCookie(token: string, expiresAt: Date): Promise<string> {
  const payload = `${token}:${expiresAt.toISOString()}`;
  const b64 = Buffer.from(payload, "utf-8").toString("base64url");
  const mac = await hmacSha256(getHmacSecret(), flowMessage(b64));
  return `${b64}.${mac}`;
}

export interface ParsedFlowCookie {
  token: string;
  expiresAt: Date;
}

/**
 * Verify + parse a raw fp_flow cookie value.
 * Returns null for: wrong part count (legacy unsigned cookies), empty
 * segments, signature mismatch (constant-time compare), malformed payload,
 * unparseable or expired expiry. Never throws on malformed input — only on
 * a missing/short SESSION_HMAC_SECRET (fail-closed misconfiguration).
 */
export async function parseFlowCookie(raw: string): Promise<ParsedFlowCookie | null> {
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [b64, mac] = parts;
  if (!b64 || !mac) return null;

  // Authenticity first: constant-time signature check over the labelled payload.
  const expected = await hmacSha256(getHmacSecret(), flowMessage(b64));
  if (!timingSafeCompare(mac, expected)) return null;

  // Then semantics: decode `${token}:${expiryISO}` and check the window.
  const payload = Buffer.from(b64, "base64url").toString("utf-8");
  const sep = payload.indexOf(":");
  if (sep <= 0) return null; // no separator, or empty token
  const token = payload.slice(0, sep);
  const expiresAt = new Date(payload.slice(sep + 1));
  if (Number.isNaN(expiresAt.getTime())) return null;
  if (expiresAt.getTime() <= Date.now()) return null;

  return { token, expiresAt };
}

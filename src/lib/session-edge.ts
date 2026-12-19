/**
 * Edge-compatible session reader for Navbar.
 *
 * This file does NOT verify signatures (no crypto dependency).
 * It simply decodes the base64url payload to read role for link rendering.
 * Full verification happens in API routes via session.ts.
 *
 * WARNING: This is read-only and for UI purposes only. Never trust this data
 * for authorization decisions.
 */

export interface EdgeSessionPayload {
  subject_id: string;
  role: "user" | "admin";
  session_version: number;
  exp: string;
}

/**
 * Decode a session cookie value to get the payload.
 * Returns null if the cookie is malformed.
 */
export function decodeSessionCookie(raw: string | undefined): EdgeSessionPayload | null {
  if (!raw || !raw.includes(".")) return null;

  const parts = raw.split(".");
  if (parts.length !== 2) return null;

  const b64 = parts[0];
  try {
    const json = Buffer.from(b64, "base64url").toString("utf-8");
    const payload = JSON.parse(json) as EdgeSessionPayload;

    // Basic validation
    if (!payload.subject_id || !payload.role || !payload.exp) {
      return null;
    }

    // Check expiry
    const expDate = new Date(payload.exp);
    if (isNaN(expDate.getTime()) || expDate <= new Date()) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

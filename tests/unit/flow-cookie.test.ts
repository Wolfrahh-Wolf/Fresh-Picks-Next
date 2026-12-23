/**
 * Unit tests for src/lib/flow-cookie.ts (FU3 commit 5, D8).
 *
 * Cookie shape (mirrors lib/session.ts fp_session):
 *   `${base64url(token:expiryISO)}.${hmacHex}`
 *
 * Covers:
 * - sign → parse round-trip (token + expiry preserved)
 * - cookie format: base64url payload + 64-hex signature, "." separated
 * - tampered signature / payload / expiry → null
 * - legacy unsigned cookie (pre-FU3 `token:expiry` pair) → null
 * - expired cookie → null
 * - cookie signed with a different secret → null
 * - domain separation: an unlabeled HMAC (no `fp_flow|` label) → null,
 *   while the labelled HMAC over the same payload → valid (positive control)
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { signFlowCookie, parseFlowCookie } from "@/lib/flow-cookie";

const TEST_SECRET = "a".repeat(64);
const OTHER_SECRET = "b".repeat(64);

const originalSecret = process.env.SESSION_HMAC_SECRET;

beforeEach(() => {
  process.env.SESSION_HMAC_SECRET = TEST_SECRET;
});

afterEach(() => {
  if (originalSecret === undefined) {
    delete process.env.SESSION_HMAC_SECRET;
  } else {
    process.env.SESSION_HMAC_SECRET = originalSecret;
  }
});

/** Flip the last hex char of the cookie's signature segment. */
function tamperSignature(cookie: string): string {
  const last = cookie[cookie.length - 1];
  return cookie.slice(0, -1) + (last === "0" ? "1" : "0");
}

/** Flip one char inside the base64url payload segment. */
function tamperPayload(cookie: string): string {
  const [b64, mac] = cookie.split(".");
  const flipped = b64[0] === "A" ? "B" : "A";
  return `${flipped}${b64.slice(1)}.${mac}`;
}

/** HMAC over an arbitrary message with the test secret (node:crypto). */
function mac(message: string, secret = TEST_SECRET): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

describe("fp_flow cookie signing (D8)", () => {
  it("round-trips token and expiry through sign → parse", async () => {
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const cookie = await signFlowCookie("abc123", expiresAt);
    const parsed = await parseFlowCookie(cookie);

    expect(parsed).not.toBeNull();
    expect(parsed!.token).toBe("abc123");
    expect(parsed!.expiresAt.getTime()).toBe(expiresAt.getTime());
  });

  it("emits the `${base64url(token:expiryISO)}.${64-hex}` format", async () => {
    const expiresAt = new Date("2030-01-01T00:00:00.000Z");
    const cookie = await signFlowCookie("tok-48-chars", expiresAt);
    const parts = cookie.split(".");

    expect(parts).toHaveLength(2);
    const decoded = Buffer.from(parts[0], "base64url").toString("utf-8");
    expect(decoded).toBe("tok-48-chars:2030-01-01T00:00:00.000Z");
    expect(parts[1]).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects a tampered signature", async () => {
    const cookie = await signFlowCookie("abc123", new Date(Date.now() + 600000));
    expect(await parseFlowCookie(tamperSignature(cookie))).toBeNull();
  });

  it("rejects a tampered payload (signature no longer covers it)", async () => {
    const cookie = await signFlowCookie("abc123", new Date(Date.now() + 600000));
    expect(await parseFlowCookie(tamperPayload(cookie))).toBeNull();
  });

  it("rejects a tampered expiry (valid signature over a different payload)", async () => {
    const token = "abc123";
    const shifted = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const b64 = Buffer.from(`${token}:${shifted}`, "utf-8").toString("base64url");
    // Signature from a DIFFERENT (earlier) expiry — payload/mac mismatch.
    const otherB64 = Buffer.from(`${token}:2020-01-01T00:00:00.000Z`, "utf-8").toString("base64url");
    expect(await parseFlowCookie(`${b64}.${mac(`fp_flow|${otherB64}`)}`)).toBeNull();
  });

  it("rejects an unparseable expiry", async () => {
    const b64 = Buffer.from("abc123:not-a-date", "utf-8").toString("base64url");
    expect(await parseFlowCookie(`${b64}.${mac(`fp_flow|${b64}`)}`)).toBeNull();
  });

  it("rejects a payload with no token/expiry separator", async () => {
    const b64 = Buffer.from("noseparator-here", "utf-8").toString("base64url");
    expect(await parseFlowCookie(`${b64}.${mac(`fp_flow|${b64}`)}`)).toBeNull();
  });

  it("rejects an empty token segment", async () => {
    const b64 = Buffer.from(`:${new Date(Date.now() + 600000).toISOString()}`, "utf-8").toString("base64url");
    expect(await parseFlowCookie(`${b64}.${mac(`fp_flow|${b64}`)}`)).toBeNull();
  });

  it("rejects the legacy unsigned cookie (pre-FU3 `token:expiry` pair)", async () => {
    const legacy = `abc123:${new Date(Date.now() + 600000).toISOString()}`;
    expect(await parseFlowCookie(legacy)).toBeNull();
  });

  it("rejects an expired cookie even with a valid signature", async () => {
    const cookie = await signFlowCookie("abc123", new Date(Date.now() - 60000));
    expect(await parseFlowCookie(cookie)).toBeNull();
  });

  it("rejects a cookie signed with a different secret", async () => {
    process.env.SESSION_HMAC_SECRET = OTHER_SECRET;
    const cookie = await signFlowCookie("abc123", new Date(Date.now() + 600000));
    process.env.SESSION_HMAC_SECRET = TEST_SECRET;
    expect(await parseFlowCookie(cookie)).toBeNull();
  });

  it("enforces domain separation: unlabeled HMAC is not a valid flow cookie", async () => {
    const token = "abc123";
    const expiryIso = new Date(Date.now() + 600000).toISOString();
    const b64 = Buffer.from(`${token}:${expiryIso}`, "utf-8").toString("base64url");

    // Negative control: HMAC over the RAW payload (no `fp_flow|` label) —
    // e.g. what a session-style signer or a downgrade attack would produce.
    expect(await parseFlowCookie(`${b64}.${mac(b64)}`)).toBeNull();

    // Positive control: the labelled HMAC is exactly what signFlowCookie
    // produces — proves the negative control isn't vacuously failing.
    const parsed = await parseFlowCookie(`${b64}.${mac(`fp_flow|${b64}`)}`);
    expect(parsed).not.toBeNull();
    expect(parsed!.token).toBe(token);
  });

  it("throws (fail-closed) when SESSION_HMAC_SECRET is missing", async () => {
    delete process.env.SESSION_HMAC_SECRET;
    await expect(
      signFlowCookie("abc123", new Date(Date.now() + 600000))
    ).rejects.toThrow(/SESSION_HMAC_SECRET/);
  });
});

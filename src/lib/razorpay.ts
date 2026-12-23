/**
 * Razorpay SDK wrapper — server-side only.
 *
 * In production: requires RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET at init time.
 * The test stub (src/lib/razorpay-stub.ts) is enabled ONLY when the explicit
 * runtime flag RAZORPAY_STUB === "true" AND NODE_ENV !== "production" — a
 * production build compiles the stub branch away (the NODE_ENV clause is a
 * compile-time define), so the stub is unreachable regardless of deployment
 * env; the flag alone never activates it outside dev/test.
 *
 * SECURITY: All signatures use manual HMAC-SHA256 with timing-safe comparison.
 */

import crypto from "crypto";

// ── Production SDK init (lazy) ────────────────────────────────────────────────

interface RzpOrderResult {
  id: string;
  amount: number;
  currency: string;
}

/**
 * Structural view of the razorpay SDK client (razorpay 2.9.8).
 *
 * The SDK exposes the orders resource as `orders` (PLURAL) — verified
 * against the installed package (dist/razorpay.js:46
 * `orders: require('./resources/orders')(this.api)`; typings
 * dist/razorpay.d.ts:65; methods fetch/create in
 * dist/resources/orders.js) and the official docs (instance.orders.create
 * / instance.orders.fetch). A singular `order` here would leave
 * `client.order` undefined and every production create/fetch call would
 * throw a TypeError — the test-mode stub masked this drift (R4).
 */
interface RazorpayClient {
  orders: {
    create: (opts: Record<string, unknown>) => Promise<RzpOrderResult>;
    fetch: (id: string) => Promise<RzpOrderResult>;
  };
}

let rzpClient: RazorpayClient | null = null;

function getRzpClient(): RazorpayClient {
  if (rzpClient) return rzpClient;

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error(
      "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in production"
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Razorpay = require("razorpay");
  const client = new Razorpay({ key_id: keyId, key_secret: keySecret });

  rzpClient = client as unknown as RazorpayClient;

  return rzpClient;
}

// ── Create Order ──────────────────────────────────────────────────────────────

export interface RazorpayOrderResult {
  id: string;
  amount: number;
  currency: string;
}

export async function createOrder(
  amount: number,
  receipt: string,
  notes: Record<string, string>
): Promise<RazorpayOrderResult> {
  if (process.env.RAZORPAY_STUB === "true" && process.env.NODE_ENV !== "production") {
    const stub = await import("./razorpay-stub");
    return stub.createOrder(amount, receipt, notes) as RazorpayOrderResult;
  }

  const client = getRzpClient();

  // Timeout wrapper for the Razorpay API call (5 seconds)
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(
      () => reject(new Error("Razorpay API timeout after 5000ms")),
      5000
    )
  );

  const order = await Promise.race([
    client.orders.create({
      amount,
      currency: "INR",
      receipt,
      notes,
      payment_capture: 1,
    }),
    timeout,
  ]);

  return {
    id: String(order.id),
    amount: Number(order.amount),
    currency: String(order.currency),
  };
}

// ── Verify Payment Signature ──────────────────────────────────────────────────

export async function verifySignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  razorpaySignature: string
): Promise<boolean> {
  if (process.env.RAZORPAY_STUB === "true" && process.env.NODE_ENV !== "production") {
    const stub = await import("./razorpay-stub");
    return stub.verifySignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET!;
  const data = `${razorpayOrderId}|${razorpayPaymentId}`;
  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(data)
    .digest("hex");

  return crypto.timingSafeEqual(
    Buffer.from(expected),
    Buffer.from(razorpaySignature)
  );
}

// ── Verify Webhook Signature ──────────────────────────────────────────────────

export async function verifyWebhookSignature(
  rawBody: string,
  signature: string
): Promise<boolean> {
  if (process.env.RAZORPAY_STUB === "true" && process.env.NODE_ENV !== "production") {
    const stub = await import("./razorpay-stub");
    return stub.verifyWebhookSignature(rawBody, signature);
  }

  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET!;
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  return crypto.timingSafeEqual(
    Buffer.from(expected),
    Buffer.from(signature)
  );
}

// ── Fetch Order ───────────────────────────────────────────────────────────────

export async function fetchOrder(
  orderId: string
): Promise<RazorpayOrderResult> {
  if (process.env.RAZORPAY_STUB === "true" && process.env.NODE_ENV !== "production") {
    const stub = await import("./razorpay-stub");
    return stub.fetchOrder(orderId) as RazorpayOrderResult;
  }

  const client = getRzpClient();
  const order = await client.orders.fetch(orderId);

  return {
    id: String(order.id),
    amount: Number(order.amount),
    currency: String(order.currency),
  };
}

/**
 * Test-only Razorpay stub — impossible to enable in production.
 *
 * Only used when the runtime flag RAZORPAY_STUB === "true" AND NODE_ENV !==
 * "production" (the dual gate lives in razorpay.ts; a production build
 * compiles the stub branch away). Production code path always uses the
 * real Razorpay SDK.
 */

export function createOrder(
  _amount: number,
  _receipt: string,
  _notes: Record<string, string>
): { id: string; amount: number; currency: string } {
  void _amount;
  void _receipt;
  void _notes;
  return {
    id: `test_order_${Date.now()}`,
    amount: 10000,
    currency: "INR",
  };
}

export function verifySignature(
  _razorpayOrderId: string,
  _razorpayPaymentId: string,
  _razorpaySignature: string
): boolean {
  void _razorpayPaymentId;
  void _razorpaySignature;
  return _razorpayOrderId.startsWith("test_order_");
}

export function verifyWebhookSignature(
  _rawBody: string,
  _signature: string
): boolean {
  void _rawBody;
  void _signature;
  return true;
}

export function fetchOrder(
  orderId: string
): { id: string; amount: number; currency: string; status: string } {
  const amount = parseInt(orderId.split("_")[2], 10) || 10000;
  return {
    id: orderId,
    amount,
    currency: "INR",
    status: "created",
  };
}

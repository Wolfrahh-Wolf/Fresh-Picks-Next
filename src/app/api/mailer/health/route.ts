/**
 * GET /api/mailer/health
 *
 * Check the configured mailer provider's health:
 * - SMTP: verifies the SMTP connection
 * - Resend: pings the Resend API
 * - Stub: returns healthy (test-only)
 *
 * Returns:
 *   200 { status: "ok", provider, healthy, message }
 *   503 { status: "ERROR", provider, healthy: false, message }
 */

import { NextResponse } from "next/server";
import { checkMailerHealth } from "@/lib/mailer";

export async function GET(): Promise<NextResponse> {
  try {
    // Determine provider from env
    const provider = process.env.MAILER_PROVIDER ?? "unknown";

    const { healthy, message } = await checkMailerHealth();

    if (healthy) {
      return NextResponse.json(
        {
          status: "ok",
          provider,
          healthy: true,
          message,
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        status: "ERROR",
        provider,
        healthy: false,
        message,
      },
      { status: 503 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      {
        status: "ERROR",
        provider: process.env.MAILER_PROVIDER ?? "unknown",
        healthy: false,
        message: `Health check failed: ${message}`,
      },
      { status: 503 }
    );
  }
}

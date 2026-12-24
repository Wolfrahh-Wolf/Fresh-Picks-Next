/**
 * Next.js instrumentation hook — boot-time environment validation.
 *
 * Next 16.5.1 detects this file beside app/ (src/ layout) and calls
 * register() at server boot (dev server, route modules, web adapter).
 * register() is SKIPPED during `next build` (NEXT_PHASE=phase-production-build),
 * so builds are unaffected.
 *
 * Policy (FU-backlog task T5):
 * - Node.js runtime only — other runtimes (e.g. edge) skip validation.
 * - Production → validateEnv() throws → boot fails naming the missing
 *   variable(s) (fail-fast, NFR-004/N10).
 * - Dev/test → warn and continue: the dev .env is partial BY DESIGN
 *   (shell-export verification pattern; db/redis have code-level defaults),
 *   so `next dev` must not break on a partial env.
 */

import { validateEnv } from "@/lib/config";

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    // Instrumentation validates config for the Node.js runtime only.
    return;
  }

  if (process.env.NODE_ENV === "production") {
    // Fail-fast: a throw here aborts boot, naming the missing variables.
    validateEnv();
    return;
  }

  // Dev/test: partial env is expected — warn, never break boot.
  try {
    validateEnv();
  } catch (err) {
    console.warn(
      "[instrumentation] Environment validation failed (non-production — continuing):",
      err instanceof Error ? err.message : String(err)
    );
  }
}

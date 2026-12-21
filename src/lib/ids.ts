/**
 * Business ID allocation — `src/lib/ids` (ARCHITECTURE.md:49/:60, PRD FR-036).
 *
 * Contract (DB.md:243):
 * - Max-scan allocation: `SELECT max(...) + 1`, run INSIDE the same
 *   transaction as the INSERT. Never `count+1` — FR-036 requires uniqueness
 *   after row deletions.
 * - PK uniqueness is the race guard: the CALLER retries the whole
 *   transaction ONCE on a users_pkey conflict, re-allocating on the retry
 *   (never silently reuse an id); a second conflict must surface the error.
 *   The retry is PK-scoped (bundle (a)): other UNIQUE violations — e.g.
 *   uq_users_username, a plain unique index (0001_baseline.sql:19) — are
 *   not retryable; re-allocating cannot fix them and retrying would waste
 *   a transaction and skip an id number before the same error surfaces.
 *
 * Numeric-vs-lexicographic max: U#### ids grow numerically (U9999 → U10000),
 * so the scan extracts the digit run and casts to int in SQL. A
 * lexicographic max would wrongly rank "U9999" above "U10000" ('9' > '1')
 * and hand out a duplicate. The `~ '^U[0-9]+$'` guard keeps the scan
 * numeric-safe against foreign-shaped rows (e.g. legacy fixtures);
 * `padStart(4)` never truncates, so the sequence simply widens past four
 * digits.
 *
 * Identifiers are hardcoded in the tagged template on purpose: postgres.js
 * binds `${...}` interpolations as parameter VALUES, not identifiers (see
 * the FIX2 precedent documented in verify-otp/route.ts). Other ####
 * families (A####, V####, VF####, D####, ORD####) follow the same shape
 * when their allocation sites are migrated (checkout/verify's
 * generateOrderId is the legacy in-route precedent — out of scope here).
 */
import type { TransactionSql } from "postgres";

/** DB.md:58 — user_id: "PK; U1001+; allocated by max-scan (FR-036)". */
const USER_ID_START = 1001;

/**
 * Allocate the next `user_id` ("U####" family) for the `users` table.
 *
 * Must be called with the transaction client that will perform the INSERT
 * (DB.md:243 — allocation inside the same transaction). Returns the id
 * string; the caller binds it into the INSERT and relies on the PK for the
 * race guard (retry once via `isUserPkViolation`, else surface).
 */
export async function nextUserId(tx: TransactionSql): Promise<string> {
  const rows = await tx`
    SELECT max(SUBSTRING(user_id FROM '[0-9]+')::int) AS max_seq
    FROM users
    WHERE user_id ~ '^U[0-9]+$'
  `;

  const raw = rows[0]?.max_seq;
  const next =
    raw !== null && raw !== undefined && Number.isFinite(Number(raw))
      ? Number(raw) + 1
      : USER_ID_START;

  return `U${String(next).padStart(4, "0")}`;
}

/**
 * True if `err` is ANY Postgres unique violation (SQLSTATE 23505).
 * Generic detector (mirrors the pattern established in
 * checkout/verify/route.ts); the register retry is deliberately narrower —
 * see `isUserPkViolation`.
 */
export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null | undefined)?.code === "23505";
}

/**
 * True if `err` is a `users` PRIMARY KEY race — SQLSTATE 23505 with
 * constraint_name "users_pkey" (inline PK, 0001_baseline.sql:7; live
 * pg_constraint confirms contype 'p'). This is the ONLY unique violation
 * the register retry may act on (DB.md:243 retry-once; bundle (a)).
 *
 * postgres.js exposes the server's ErrorResponse field 'n' as
 * `constraint_name` (src/protocol.js errorFields[110]; README: present
 * "for errors about a specific object") — NOT `constraint` as
 * node-postgres names it. Empirically (PG 16.16-alpine dev DB): a
 * constraint violation reports its constraint name, and a plain UNIQUE
 * INDEX violation reports the INDEX name (duplicate username →
 * constraint_name = "uq_users_username") — either way the value differs
 * from "users_pkey", so non-PK violations correctly fail this check. An
 * absent constraint_name also fails the check (defensive; the server
 * currently always reports a name).
 */
export function isUserPkViolation(err: unknown): boolean {
  const e = err as
    | { code?: string; constraint_name?: string }
    | null
    | undefined;
  return e?.code === "23505" && e.constraint_name === "users_pkey";
}

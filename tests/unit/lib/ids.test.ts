/**
 * Unit tests for src/lib/ids.ts — max-scan business ID allocation.
 *
 * Spec: ARCHITECTURE.md:49/:60 (`src/lib/ids`: collision-free #### allocation,
 * max-scan, not count+1), PRD FR-036 (U#### family stays unique after
 * deletions), DB.md:58 (user_id: PK; U1001+; allocated by max-scan),
 * DB.md:243 (SELECT max(...) + 1 INSIDE the insert transaction; PK
 * uniqueness is the race guard — retry once on conflict, else surface;
 * never silently reuse).
 *
 * Covers:
 * - max-scan + 1 over the seeded U1001–U1005 family → U1006
 * - numeric (not lexicographic) max: the U9999 → U10000 boundary
 * - empty table (max_seq NULL) → U1001 start
 * - the scan is guarded to U####-family rows (foreign-shaped ids, e.g. the
 *   disposable "U-<hex>" probe row, cannot poison the numeric max)
 * - nextOrderId (RES R9): same shape for the ORD#### family — numeric max
 *   (ORD9999 → ORD10000 boundary), ORD1001 start, ORD####-family guard,
 *   and NO deleted_at filter (soft-deleted rows are retained and must stay
 *   visible to the max-scan — DB.md:118/:243 "never reused after soft
 *   delete")
 * - isUniqueViolation: SQLSTATE 23505 detection (postgres.js error .code)
 * - isUserPkViolation (bundle (a)): users_pkey-scoped PK race detection —
 *   23505 + postgres.js constraint_name field; non-PK unique violations
 *   (uq_users_username, a plain unique index) must NOT trigger the retry
 * - isOrderPkViolation (RES R9): orders_pkey-scoped equivalent; the
 *   orders table's other unique constraint (uq_orders_razorpay_payment_id,
 *   payment idempotency) must NOT trigger the retry — re-allocation cannot
 *   fix it (DB.md:243 retry-once; bundle (a) precedent)
 */
import { describe, it, expect, vi } from "vitest";
import {
  nextUserId,
  nextOrderId,
  isUniqueViolation,
  isUserPkViolation,
  isOrderPkViolation,
} from "@/lib/ids";

type TxArg = Parameters<typeof nextUserId>[0];

/** Fake transaction client: tagged-template fn answering from a row queue. */
function makeTx(rowsPerCall: Array<Array<Record<string, unknown>>>) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  let call = 0;
  const tx = vi.fn(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      calls.push({ sql: strings.join("?"), values });
      const rows = rowsPerCall[Math.min(call, rowsPerCall.length - 1)];
      call += 1;
      return rows;
    }
  );
  return { tx: tx as unknown as TxArg, calls };
}

describe("src/lib/ids", () => {
  describe("nextUserId", () => {
    it("returns max+1 over the seeded family (U1005 → U1006)", async () => {
      const { tx, calls } = makeTx([[{ max_seq: 1005 }]]);

      const id = await nextUserId(tx);

      expect(id).toBe("U1006");
      // Max-scan shape: numeric max over users.user_id.
      expect(calls).toHaveLength(1);
      expect(calls[0].sql).toContain("FROM users");
      expect(calls[0].sql).toContain("user_id");
      expect(calls[0].sql).toContain("max_seq");
    });

    it("crosses the U9999 → U10000 boundary numerically, not lexicographically", async () => {
      // A lexicographic max would rank "U9999" above "U10000" ('9' > '1')
      // and hand out U10000 twice; the digit-run ::int max must yield the
      // next sequence, and padStart(4) must never truncate the widening id.
      const { tx, calls } = makeTx([[{ max_seq: 9999 }]]);

      expect(await nextUserId(tx)).toBe("U10000");
      // Bundle (d) / FLAG 1: the fake tx answers from the row queue and
      // IGNORES the SQL text, so a regression to a lexicographic
      // max(user_id) would still pass the assertion above. Pin the
      // numeric cast in the query itself.
      expect(calls[0].sql).toContain(
        "SUBSTRING(user_id FROM '[0-9]+')::int"
      );
      expect(calls[0].sql).not.toMatch(/max\(\s*user_id\s*\)/);
    });

    it("starts at U1001 for an empty table (max_seq NULL)", async () => {
      const { tx } = makeTx([[{ max_seq: null }]]);

      expect(await nextUserId(tx)).toBe("U1001");
    });

    it("guards the scan to U####-family rows so foreign-shaped ids cannot poison max", async () => {
      // Legacy/disposable rows like "U-b8dbed996af06235" (no digit-run-only
      // shape) must be excluded by the SQL-side regex guard — otherwise a
      // stray digit run could distort the numeric max.
      const { tx, calls } = makeTx([[{ max_seq: 1005 }]]);

      await nextUserId(tx);

      expect(calls[0].sql).toMatch(/user_id\s*~\s*'\^U\[0-9\]\+\$'/);
    });
  });

  // ── nextOrderId (RES R9 — migrated from checkout/verify's legacy
  //    in-route generateOrderId, which had all three flaws below) ────────
  describe("nextOrderId", () => {
    it("returns max+1 over the seeded ORD family (ORD1025 → ORD1026)", async () => {
      const { tx, calls } = makeTx([[{ max_seq: 1025 }]]);

      const id = await nextOrderId(tx);

      expect(id).toBe("ORD1026");
      // Max-scan shape: numeric max over orders.order_id.
      expect(calls).toHaveLength(1);
      expect(calls[0].sql).toContain("FROM orders");
      expect(calls[0].sql).toContain("order_id");
      expect(calls[0].sql).toContain("max_seq");
    });

    it("crosses the ORD9999 → ORD10000 boundary numerically, not lexicographically", async () => {
      // Legacy flaw (a): the in-route scan used ORDER BY order_id DESC —
      // lexicographic — so "ORD9999" ranked above "ORD10000" ('9' > '1')
      // and the route handed out ORD10000 twice (duplicate PK attempt).
      // The digit-run ::int max must yield the next sequence, and
      // padStart(4) must never truncate the widening id.
      const { tx, calls } = makeTx([[{ max_seq: 9999 }]]);

      expect(await nextOrderId(tx)).toBe("ORD10000");
      expect(calls[0].sql).toContain(
        "SUBSTRING(order_id FROM '[0-9]+')::int"
      );
      expect(calls[0].sql).not.toMatch(/max\(\s*order_id\s*\)/);
      // No ORDER BY ... LIMIT 1 max-by-sort — the aggregate IS the max.
      expect(calls[0].sql).not.toMatch(/ORDER BY/i);
    });

    it("starts at ORD1001 for an empty table (max_seq NULL)", async () => {
      const { tx } = makeTx([[{ max_seq: null }]]);

      expect(await nextOrderId(tx)).toBe("ORD1001");
    });

    it("sees soft-deleted (retained) rows — the scan must NOT filter deleted_at", async () => {
      // Legacy flaw (b): the in-route scan filtered `deleted_at IS NULL`,
      // hiding retained soft-deleted rows — a later order could re-issue a
      // soft-deleted row's id. DB.md:118/:243: "ORD#### is never reused
      // after soft delete" BECAUSE the row is retained and the max-scan
      // sees it. The fake tx ignores SQL text, so pin the absence of the
      // filter in the query itself.
      const { tx, calls } = makeTx([[{ max_seq: 1025 }]]);

      const id = await nextOrderId(tx);

      expect(id).toBe("ORD1026");
      expect(calls[0].sql).not.toMatch(/deleted_at/i);
    });

    it("guards the scan to ORD####-family rows so foreign-shaped ids cannot poison max", async () => {
      const { tx, calls } = makeTx([[{ max_seq: 1025 }]]);

      await nextOrderId(tx);

      expect(calls[0].sql).toMatch(/order_id\s*~\s*'\^ORD\[0-9\]\+\$'/);
    });
  });

  describe("isUniqueViolation", () => {
    it("detects Postgres 23505 (unique/PK violation)", () => {
      const err = Object.assign(new Error("duplicate key value"), {
        code: "23505",
      });
      expect(isUniqueViolation(err)).toBe(true);
    });

    it("returns false for other error codes, plain errors, and non-errors", () => {
      const fk = Object.assign(new Error("fk violation"), { code: "23503" });
      expect(isUniqueViolation(fk)).toBe(false);
      expect(isUniqueViolation(new Error("boom"))).toBe(false);
      expect(isUniqueViolation(undefined)).toBe(false);
      expect(isUniqueViolation(null)).toBe(false);
    });
  });

  describe("isUserPkViolation", () => {
    it("detects users_pkey violations (23505 + constraint_name)", () => {
      // postgres.js sets constraint_name from the server's ErrorResponse
      // field 'n' (protocol.js errorFields[110]); the server reports it for
      // constraint-backed indexes — users_pkey is an inline PRIMARY KEY
      // (0001_baseline.sql:7; live pg_constraint contype 'p').
      const err = Object.assign(
        new Error('duplicate key value violates unique constraint "users_pkey"'),
        { code: "23505", constraint_name: "users_pkey" }
      );
      expect(isUserPkViolation(err)).toBe(true);
    });

    it("returns false for non-PK constraints, absent constraint_name, other codes, and non-errors", () => {
      // uq_users_username is a plain UNIQUE INDEX: the server reports the
      // INDEX name on violation (verified empirically, PG 16.16-alpine:
      // duplicate username → constraint_name = "uq_users_username"), which
      // differs from "users_pkey" ...
      const usernameIdx = Object.assign(new Error("dup username"), {
        code: "23505",
        constraint_name: "uq_users_username",
      });
      expect(isUserPkViolation(usernameIdx)).toBe(false);
      // ... and the absent-field case also fails the check (defensive: the
      // server currently always reports a name, but the helper must not
      // trust that).
      const bareIndex = Object.assign(new Error("dup username"), {
        code: "23505",
      });
      expect(isUserPkViolation(bareIndex)).toBe(false);
      const fk = Object.assign(new Error("fk violation"), { code: "23503" });
      expect(isUserPkViolation(fk)).toBe(false);
      expect(isUserPkViolation(new Error("boom"))).toBe(false);
      expect(isUserPkViolation(undefined)).toBe(false);
      expect(isUserPkViolation(null)).toBe(false);
    });
  });

  // ── isOrderPkViolation (RES R9 — checkout retry-once race guard) ─────
  describe("isOrderPkViolation", () => {
    it("detects orders_pkey violations (23505 + constraint_name)", () => {
      // orders.order_id is an inline PRIMARY KEY (0001_baseline.sql:73;
      // schema.ts:111 .primaryKey()) → Postgres default name "orders_pkey",
      // same naming situation as the empirically confirmed users_pkey.
      const err = Object.assign(
        new Error('duplicate key value violates unique constraint "orders_pkey"'),
        { code: "23505", constraint_name: "orders_pkey" }
      );
      expect(isOrderPkViolation(err)).toBe(true);
    });

    it("returns false for uq_orders_razorpay_payment_id, absent constraint_name, other codes, and non-errors", () => {
      // The orders table's other unique constraint is a NAMED table
      // constraint (0001_baseline.sql:86; schema.ts:135) — the server
      // reports "uq_orders_razorpay_payment_id" on violation (payment-
      // webhook idempotency, DB.md:125). Re-allocation cannot fix a
      // payment-id conflict, so the checkout retry must NOT act on it
      // (bundle (a) precedent: DB.md:243 retry-once is PK-scoped).
      const paymentIdUq = Object.assign(new Error("dup payment id"), {
        code: "23505",
        constraint_name: "uq_orders_razorpay_payment_id",
      });
      expect(isOrderPkViolation(paymentIdUq)).toBe(false);
      // ... and the absent-field case also fails the check (defensive).
      const bareIndex = Object.assign(new Error("dup key"), {
        code: "23505",
      });
      expect(isOrderPkViolation(bareIndex)).toBe(false);
      // A users_pkey race is NOT an orders race.
      const usersPk = Object.assign(new Error("dup user"), {
        code: "23505",
        constraint_name: "users_pkey",
      });
      expect(isOrderPkViolation(usersPk)).toBe(false);
      const fk = Object.assign(new Error("fk violation"), { code: "23503" });
      expect(isOrderPkViolation(fk)).toBe(false);
      expect(isOrderPkViolation(new Error("boom"))).toBe(false);
      expect(isOrderPkViolation(undefined)).toBe(false);
      expect(isOrderPkViolation(null)).toBe(false);
    });
  });
});

# Code Review Guide

Delta-only rules for read-only review passes. Finding format, severity scale, and verdict definitions live in the `reviewer` agent definition; project manifest, linter, and ADRs win.

## Rules & Decisions

### Intake & pass order
- Read task file, `docs/ARCHITECTURE.md`, `docs/DB.md`, `docs/API-CONTRACTS.md`, and accepted ADRs for the touched area **before** the diff.
- Treat the author's summary as a claim, not evidence. Trace at least one hop out (callers, callees, tests, config).
- Pass order: Correctness (AC → line → failing test) → Data integrity (transactions, DB constraints, migration safety) → Security baseline → Error handling (no silent success, cleanup on throw, bounded outbound calls) → Compatibility (all callers of changed symbols/routes/events/columns/env vars) → Performance (`Path × N × cost`) → Maintainability (misleading/divergent only) → Tests (would they fail if broken) → Docs (source-of-truth + `.env.example`).

### Baseline security checks
- **Input validation:** type/length/range checks on all new inputs (body, query, header, file, message, env); never client-only.
- **Injection:** parameterized SQL, arg arrays for shell, resolved paths, output encoding — no concatenation.
- **Access control:** authn + authz on every route/job; scope object IDs and tenants server-side; never UI-only.
- **Secrets / logs:** no keys/tokens/conn strings in code/tests/fixtures; no bodies/PII/session IDs/stack traces/table names in logs or errors; new env vars in `.env.example`.
- **Dependencies / fail-open:** flag new/upgraded manifest/lockfile entries, install scripts, look-alikes, unpinned ranges, permissive CORS, debug mode, or access granted on lookup error.

### Severity nuance
- Context shifts severity (e.g., missing authz on `DELETE /accounts/:id` = `critical`; read-only admin page behind documented allowlist = `medium`).
- Pure maintainability above `medium` is usually a correctness defect — re-file it there.
- Questions ("checked X; could not confirm Y") do not count as findings or block `approve`.

## Correctness & Performance Traps

| Trap | Check |
|---|---|
| `if (count)` / `x \|\| default` | `0`, `""`, `false` are valid; use `??` when only null/undefined should default |
| Money/rates in floats | Integer minor units or decimal; round once at end |
| Date-only vs date-time | Date-only ISO parses UTC; no-offset parses local; watch DST gaps and `23:59` |
| IDs > `2^53 - 1` | JS precision loss; require strings |
| `forEach(async …)` / missing `await` | Unwaited loop; unhandled rejections |
| `fetch` without `res.ok` / timeout | Resolves on HTTP 500; hangs — use `AbortSignal.timeout(5000)` + `if (!res.ok)` |
| Retry on non-idempotent write | Duplicate side effect — needs cap, backoff, idempotency key |
| Check-then-act / RMW race | Lost update — enforce atomically (`UPDATE items SET stock = stock - $2 WHERE id = $1 AND stock >= $2`) |
| Postgres Read Committed | Per-statement snapshot; Serializable/Repeatable Read need whole-tx retry on `40001` |
| N+1 / unbounded `LIMIT` / `Promise.all` | Quantify assumed N ("500 orders → 501 queries"); require pagination and concurrency cap |
| Event-loop block / leak | Sync crypto/fs, huge `JSON.parse`, backtracking regex; unbounded map/listener/timer |
| New cache | Missing user/tenant/locale in key = security finding; require invalidation + size bound |

- Edge classes for every changed input: empty/missing, 1 vs max vs max+1, boundary, duplicate/replay, wrong type, long/non-ASCII, out-of-order, midnight/DST, already-exists/deleted, concurrent callers.
- `EXPLAIN` is read-only; `EXPLAIN ANALYZE` executes (request from `tester`/`implementer`, never production; label predictions until measured).

## Maintainability, Tests & Architecture

- **Reportable:** misleading names (`getOrCreateCart` on GET), comment contradicting code, diverging duplicate business rules, broken mandated lint rule. **Ignore:** personal style, two small look-alikes, unadopted formatting.
- **Weak test smells:** asserts only defined/no-throw; expected value computed by SUT; `sleep` for async (`testing-engineering`). Delete the line or invert the condition mentally — if no test fails, flag `high` for an AC.
- **ADR/doc drift:** complies → 1 line; contradicts accepted ADR → escalate immediately; code vs doc disagree → report both and ask; new pattern without ADR → docs finding; superseded ADR → ignore.

## Checks

- [ ] Re-reviews re-check every prior blocker plus changed hunks, not only the new diff.
- [ ] Performance and race claims state assumed N or the exact interleaving.
- [ ] Ambiguous AC recorded as open questions with satisfied readings — never guessed.

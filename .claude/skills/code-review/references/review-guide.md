# Code Review Guide

Delta rules for one read-only review pass: ordering, evidence bar, severity and verdict logic, and per-dimension traps (JavaScript/SQL examples; the project's manifest, linter, and ADRs win).

## Rules & Decisions

### Intake and pass order
- Read the task file, then `docs/ARCHITECTURE.md`, `docs/DB.md`, `docs/API-CONTRACTS.md`, and accepted ADRs for the touched area **before** the diff. A missing or stale doc is a docs finding; review against surrounding code conventions meanwhile.
- The author's summary is a claim, not evidence. Trace at least one hop out (callers, callees, tests, config).

| # | Dimension | First thing to hunt |
|---|---|---|
| 1 | Correctness | Each AC → code line → test that fails if it breaks; unrequested behavior |
| 2 | Data integrity | Multi-write without transaction; rule enforced only in app code; migration unsafe for old code |
| 3 | Security baseline | Table below |
| 4 | Error handling | Failure that looks like success; cleanup skipped on throw; unbounded outbound call |
| 5 | Compatibility | Every caller of a changed symbol, route, event, column, env var |
| 6 | Performance | Path × N × cost, never "looks slow" |
| 7 | Maintainability | Only misleading or already-divergent code |
| 8 | Tests | Would any test fail if the behavior broke |
| 9 | Docs | Source-of-truth docs and `.env.example` match the change |

### Baseline security (not an audit)
| Check | Signal in the diff |
|---|---|
| Input validation | New input (body, query, header, file, message, env) used without type/length/range checks; client-only validation |
| Injection | Input concatenated into SQL, shell, path, template, or HTML instead of params, arg arrays, resolved paths, encoding |
| Access control | New route/job with no authn; authn without authz; request-supplied object ID or tenant used unscoped; role checks only in UI |
| Secrets | Keys, tokens, connection strings in code/tests/fixtures/logs; new variable missing from `.env.example` |
| Logs and errors | Bodies, tokens, passwords, session IDs, payment/PII logged; stack traces or table names returned |
| Dependencies | New or upgraded manifest/lockfile entries, install scripts, look-alike names, unpinned ranges |
| Fail-open | Access granted when the permission lookup throws; debug mode or permissive CORS on |

### Severity calibration (scale defined in `AGENTS.md`)
- `critical`: harm reachable now in the code as submitted (exploitable path, data loss); also an escalation.
- `high`: wrong results in a core flow, missing authz check, AC `not met`, skipped/weakened test covering an AC, swallowed error that looks like success.
- Context moves severity: missing authz on `DELETE /accounts/:id` for any signed-in user is `critical`; on a read-only admin page behind a documented network allow list it is `medium`.
- A pure maintainability finding above `medium` is usually a correctness defect: re-file it there.

### Finding format and verdict
```
[severity] <defect, not the file>
Location: <file:line>
Problem: <what is wrong; introduced here or pre-existing>
Failure scenario: <smallest input/state -> wrong observable result>
Recommendation: <smallest fix; no patch, no redesign>
```
1. `unable to review`: diff incomplete, files inaccessible, AC missing, or scope beyond evidence.
2. `changes required`: any open `critical`/`high`, or any AC `not met`; list every blocker.
3. `approve`: zero `critical`/`high`, every AC verified `met`. An AC `unable to verify` blocks approve unless the coordinator accepts the gap.
- Questions ("I checked X; could not confirm Y") do not count as findings or block.

## Patterns & Pitfalls

### Correctness traps worth a second look
| Pattern | Check |
|---|---|
| `if (count)` / `x \|\| default` | `0`, `""`, `false` are valid; `??` when only null/undefined should default |
| Money or rates in floats | Integer minor units or decimal type; round once, at the end |
| Date-only vs date-time parsing | Date-only ISO strings parse as UTC, no-offset date-times as local; DST gaps; "end of day" as 23:59 |
| IDs above 2^53 - 1 | Precision loss in JS numbers; require strings |
| `forEach(async …)`, missing `await` | Loop does not wait; failures become unhandled rejections |
| `fetch` without `res.ok` / timeout | Resolves on HTTP 500; hangs indefinitely |
| Retry around a non-idempotent write | Duplicated effect; needs cap, backoff, idempotency key |
| Check-then-act, read-modify-write | State changes between read and write; two callers lose an update |
| Postgres Read Committed | Each statement sees a new snapshot; Serializable/Repeatable Read need whole-transaction retry on `40001` |

Edge classes to run on every changed input: empty/missing, one vs max vs max+1, boundary, duplicate/replay, wrong type/shape, long/non-ASCII text, out-of-order, midnight/DST, already-exists/deleted, two callers at once.

```sql
-- Bad: read stock, compute in app, write back (two callers both write 4)
-- Good: atomic with the rule inside; treat 0 affected rows as "out of stock"
UPDATE items SET stock = stock - $2 WHERE id = $1 AND stock >= $2;
```
```js
// Bad: no bound, HTTP errors treated as data
const body = await (await fetch(url)).json();
// Good: bounded, status checked, timeout distinguished
const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
if (!res.ok) throw new Error(`upstream status ${res.status}`);
```

### Performance: report only scale-dependent cost
| Defect | Write this scenario |
|---|---|
| N+1 / lazy relation in a loop | "500 orders → 501 queries ≈ 1 s at 2 ms" (state assumed N) |
| No `LIMIT`/pagination on a growing table | Rows loaded into memory at expected size |
| Unbounded `Promise.all`, sequential independent awaits | Pool exhaustion or latency × N; ask for a concurrency cap |
| Blocking work on the event loop | Sync crypto/fs, huge `JSON.parse`, backtracking regex on the request path |
| New cache | Key lacks user/tenant/locale (data exposure: file as security), no invalidation or size bound |
| New map, listener, timer, handle | No eviction, removal, or cleanup on the error path |
- `EXPLAIN` is read-only; `EXPLAIN ANALYZE` executes the statement, so request it (tester/implementer, never production) and label your claim a prediction until measured.

### Maintainability and tests
- Reportable: misleading name (`getOrCreateCart` called from a GET), comment contradicting code, copies of a business rule that already disagree, mandated lint rule broken. Not reportable: spelling preference, two small look-alike blocks, formatting the project has not adopted.
- Test smells that cannot fail: asserts only "defined"/"did not throw"; expected value computed by the code under test; `sleep` for async. Run the thought experiment: delete the line or invert the condition, then see if any test notices. Full test-design rules: `testing-engineering`.
- Behavior changed but no test edited, or a test weakened/skipped to pass: `high` if it covered an AC.

### Architecture fit
| Situation | Action |
|---|---|
| Complies with accepted ADR | One line saying so |
| Contradicts accepted ADR | Escalate immediately, whatever the severity |
| Code and doc disagree | Report both locations and ask which is right; never silently pick |
| New pattern, store, or protocol with no ADR | Docs finding; suggest an ADR (architect owns it) |
| Superseded ADR | History, not a rule |
- Reach-ins past a module's public entry, a second write path into a table another module owns, and layer-direction reversals are reportable only when you can name what they break.

## Checks

- [ ] Re-reviews re-check each prior blocker and the hunks that changed since, not only the new diff.
- [ ] Performance and race claims carry assumed N or the two-step interleaving that loses data.
- [ ] Ambiguous AC are recorded as open questions with the readings the code satisfies, not resolved by guess.

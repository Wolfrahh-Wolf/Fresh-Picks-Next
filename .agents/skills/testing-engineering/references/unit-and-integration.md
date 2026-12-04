# Unit and Integration Testing

Unit structure, determinism, boundaries, and real-dependency integration tests (containers, DB isolation, contracts) for Vitest 5.1, Jest 30.5, pytest 9.2, and Testcontainers for Node; the project's runner and layout win.

## Rules & Decisions

### Unit tests
- A unit is a behavior reachable through a public interface, not necessarily one class. Keep real collaborators when pure and cheap; replace only I/O, slow, or non-deterministic ones (see `test-design-and-doubles.md`).
- Arrange, act, assert with blank lines; one act per test; expected value is a literal from the requirement; setup shared by hooks only if truly common.
- Name behavior, condition, outcome: `rejects a negative total with RangeError`, `test_inactive_user_cannot_log_in`. A failure message should explain the break without opening the file.
- Every test passes alone, in shuffled order, and in the full suite; each builds its own state.

| Variance source | Control |
|---|---|
| Time, time zone, DST | Inject a clock or pass the instant; pin the zone |
| Random values, generated ids | Inject or seed; assert properties, not exact output |
| Locale, currency formatting | Set explicitly in the test |
| Filesystem | Runner temp dir (pytest `tmp_path`) |
| Env vars and globals | Set and restore inside the test |
| Float money | Integer minor units, or a tolerance matcher for true floats |
| Map/set iteration order | Sort or compare as sets |
| Network | Not allowed in a unit test |

- Error paths: assert the specific type, code, or user-visible message (not the stack); assert no partial state (nothing written or sent); test permission-denied wherever the spec restricts actors.
- Async: always `await` or return the promise; a missing `await` passes without checking (enable `@typescript-eslint/no-floating-promises` and run `tsc --noEmit`). Assert rejections explicitly: `await expect(fn()).rejects.toThrow(...)`; pytest `with pytest.raises(...)` (async tests need the project's async plugin; confirm with context7).
- Parametrize one behavior over many inputs (`it.each`/`test.each`, `@pytest.mark.parametrize` with `pytest.param(..., id=...)`); no branching logic inside a table test.

| Goal | Vitest | Jest | pytest |
|---|---|---|---|
| One file | `npx vitest run <file>` | `npx jest <file>` | `python -m pytest <file>` |
| By name | `-t "<name>"` | `-t "<name>"` | `-k <expr>` |
| Shuffle order | `--sequence.shuffle` | `--randomize [--seed n]` | project ordering plugin |
| Slowest tests | `--reporter verbose` | `--verbose` | `--durations=10` |

### Integration tests
Use one when the risk is in the interaction (a wrong query, missing constraint, transaction not rolling back) or a unit test would need a fake that re-implements the dependency.

| Preference order for a dependency | Note |
|---|---|
| 1. Real engine in a disposable instance (container or embedded) | Same dialect, constraints, transaction behavior |
| 2. Different engine (in-memory SQLite for Postgres) | Only for dialect-neutral logic; state the substitution in the report |
| 3. Provider sandbox with env-supplied test credentials | Only when the criterion needs the real provider |
| 4. Local stand-in server you control | For third parties without a sandbox; never call a live third party |

If the dependency is unavailable, mark the criterion `not tested` with the reason; never fake silently and report `pass`.

### Containers and databases
- Pin the image to the production major (`postgres:16-alpine`), never `latest`; wait through the library's wait strategy, not a sleep; take the random host port from the library, never hard-code `5432`.
- Start once per file or run (global setup), isolate inside; stop in teardown. No container runtime available: escalate, do not fall back to a shared database. New container libraries or images are dependency changes needing approval.
- Build the schema by running the project's real migrations; a hand-written test schema drifts.

| DB isolation | Strength | Weakness |
|---|---|---|
| Transaction rollback per test | Fastest, no cleanup code | Cannot test code that commits or uses its own connection; hides commit-time constraint failures |
| Truncate/delete in teardown | Works with committing code | Slower; must know every touched table and FK order |
| Database or schema per worker/file | Parallel-safe | Slower start |
| Fresh container per file | Strongest | Slowest |

Pick the cheapest correct strategy; parallel workers never share mutable tables. Test what only a real DB shows: unique/check constraints, FK integrity, full rollback on a failed step.

### Contracts and safety
- Take status codes, shape, error codes, and auth behavior from `docs/API-CONTRACTS.md` or the OpenAPI file, not from current output; assert only what consumers depend on; cover invalid body, missing credentials, insufficient scope, not found, upstream failure mapping.
- Go through the real HTTP layer (random-port app or the framework's in-process helper) so routing, middleware, and serialization count. Code and contract disagree: report and ask; change neither silently.
- Guard against destruction: read connection settings from env names in `.env.example`; refuse to run unless the host is local or the DB name carries a test marker; fail loudly naming the guard. Never run migrations, truncation, or drops against shared, staging, or production databases.
- Separate integration tests by directory, suffix (`*.integration.test.ts`), or marker (`@pytest.mark.integration`; register it and use `--strict-markers`).

## Patterns & Pitfalls

```python
# Bad: hand-rolled fake dict "database" - passes while the real constraint is missing
repo = {}; repo["A-1"] = 2; repo["A-1"] = 1   # no UNIQUE violation ever raised

# Good: real engine, fresh per test, asserts the constraint (pytest 9.2)
@pytest.fixture
def conn():
    c = sqlite3.connect(":memory:")
    c.execute("CREATE TABLE orders (id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE, qty INTEGER NOT NULL CHECK (qty > 0))")
    yield c
    c.close()

@pytest.mark.integration
def test_duplicate_sku_is_rejected(conn):
    conn.execute("INSERT INTO orders (sku, qty) VALUES ('A-1', 2)")
    with pytest.raises(sqlite3.IntegrityError, match="UNIQUE"):
        conn.execute("INSERT INTO orders (sku, qty) VALUES ('A-1', 1)")
```

| Pitfall | Effect | Fix |
|---|---|---|
| Rollback isolation for code that commits | Test never sees commit behavior | Truncate or per-worker DB |
| `TRUNCATE` helper against a non-disposable DB | Data loss | Environment guard; only on a DB the test file created |
| Cleanup only on success | State leaks into later tests | `afterEach`, fixture `yield`, or `finally` |
| `--forceExit` for a hanging Jest run | Hides leaked handles | `--detectOpenHandles`, close the handle |
| Asserting call counts and private state in a unit | Refactors break it | Assert returned value or visible effect (outcome-over-calls: `test-design-and-doubles.md`) |
| Missing `await` | Passes without checking | Lint rule plus `tsc --noEmit` |

## Checks

- [ ] Each unit test has one act, a literal expectation, a behavior name, and passes alone and shuffled.
- [ ] Boundary, invalid, permission, and failure paths each have a specific assertion.
- [ ] Integration tests use the real engine (or state the substitution), pinned images, random ports, real migrations.
- [ ] Cleanup runs on failure; the guard refuses non-local targets; contract expectations trace to the documented contract.

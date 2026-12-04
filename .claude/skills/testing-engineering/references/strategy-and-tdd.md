# Strategy and TDD

Level selection, risk allocation, the test-first cycle, tester/implementer modes, bug-fix and regression flow, quarantine, and coverage gates; runner-neutral with Vitest 5.1, Jest 30.5, pytest 9.2 examples (the project's lockfile wins).

## Rules & Decisions

### Level selection (stop at the first row that fits)
| The behavior is... | Level | Why |
|---|---|---|
| Pure logic: calculation, parsing, validation, state transition | Unit | No I/O; failure points at one function |
| Interaction with a DB, queue, filesystem, or process (queries, transactions, serialization) | Integration | A fake hides exactly the defect |
| HTTP/RPC boundary: status, error shape, auth scope, schema | Integration (API level) | Faster and steadier than driving a browser |
| User journey across screens or services | End-to-end | Only the full chain shows wiring, routing, session faults |
| Layout or cross-browser rendering | End-to-end or visual | Only a real browser renders it |

- If a unit test can fail for the same reason, do not write the higher-level test for that reason. Wiring defects (config, headers, SQL, routes) need one level up.
- One happy-path E2E per critical journey; push error and edge cases down. When a criterion needs two levels, write the fast one first and keep the slow one minimal.
- Shape follows architecture: logic-heavy core = pyramid; thin CRUD over a DB = more integration; UI-heavy = component tests plus a small E2E set; many services = per-boundary contract tests plus a tiny cross-service E2E set.
- Budgets: unit suite fast, E2E small enough per PR (shard or cut beyond ~10 min); give integration its own command if it is slow (numeric budgets, escalation: `testing-engineering/SKILL.md`).

### Risk allocation
| Impact if wrong | Likelihood of defect | Effort |
|---|---|---|
| High (money, data loss, access control, irreversible) | High (new, branchy, date/money math, prior regressions) | Success, boundary, invalid, permission, failure, concurrency at unit + integration, plus one E2E journey |
| High | Low | Existing coverage plus one boundary regression check |
| Low (copy, ordering, cosmetic) | High | One or two unit/component checks |
| Low | Low | No new test; state the decision |

Map criteria before writing any test: one row per criterion with level, file, paths to cover. A criterion that fits no row is untestable or ambiguous: escalate, never guess intent.

### Red, green, refactor
- **Valid red:** new test, one behavior, fails on an assertion naming the missing behavior; output recorded. A typo, import error, or missing fixture is a broken test. Reach a real failure by adding the smallest empty shell (a signature, a placeholder route).
- **Green strategies:** obvious implementation (a few sure lines), fake it (return the expected constant), triangulate (second test with different data forces the rule). Pass the new and all earlier tests; ugliness is allowed.
- **Refactor only on green**, one small step then run; revert a step that goes red. Never edit tests while refactoring production code; behavior changes need a new red first.
- Same failure after 2 distinct fix attempts: revert to last green, shrink the step. A test that passes on first run is suspect until shown to fail against broken code.
- Not test-first: spikes (throw away, restart test-first), visual styling, generated code. Legacy with no tests: add characterization tests first and label them as pinning current behavior, not requirements.

### Modes
| Mode | Tester | Implementer |
|---|---|---|
| A (tester in plan; default for high-risk areas) | Derives expectations from criteria only, writes red tests, records red output, hands over files, command, criterion map, doubles used | Confirms red, makes tests green one by one, never edits tester tests; reports a suspected wrong test with name and contradiction |
| B (no tester stage first) | Verifies independently afterward: maps criteria, breaks code to prove tests can fail, adds cases, reports defects | Runs the cycle itself, records red and green output per list item |

Handoff for red tests carries: goal, test paths and names, single-test and area commands, red output trimmed, criterion map, doubles location, out-of-scope list.

### Bug fix and regression
1. Reproduce from the report (unknown cause: load `debugging` first). 2. Write the smallest test at the lowest level, asserting correct behavior with the exact exposing input, named with the report id. 3. Run on unfixed code; the failure must match the reported symptom. 4. Fix the cause. 5. Prove the guard: revert only the production change, see the same failure, restore.
- Fix landed before the test: run the test in a scratch `git worktree add <scratch> <pre-fix-commit>` outside the repo, copy the test in, then `git worktree remove <scratch>` (confirm the path is yours). Never edit production code to prove it.
- Re-run by blast radius: one function = module + direct callers; shared helper = all importers; config, dependency, or test setup = full suite; schema = integration on a fresh DB; contract = every consumer's contract tests. Change-based selection is an optimization; run the relevant full suite once before reporting.

| Runner | Change-based selection |
|---|---|
| Vitest | `vitest run --changed [ref]` |
| Jest | `--onlyChanged`, `--changedSince=<ref>`, `--findRelatedTests <files>` |
| pytest | `--lf`, `--ff`, `-k`, `-m`; no dependency-based selection |
| Playwright | `--only-changed` (changed test files only), `--last-failed`, `-g` |

### Quarantine
- Allowed only for proven flakiness (both outcomes in repeated runs, trace kept) or an externally blocked test; deterministic failures are `fail`.
- Needs user approval, reason, owner, expiry, and a stated list of what is now unverified. Keep it visible: pytest `xfail(strict=False, reason=...)` for flaky, `strict=True` for a known open defect (an unexpected pass then fails the run); Playwright `test.fixme`; Vitest/Jest `skip` with the same reference. Count quarantined tests in every report.

### Coverage
- Turn on branch coverage: Vitest `--coverage` (set `coverage.include`, or untested files vanish), Jest `collectCoverageFrom` (provider `babel` by default, `v8` optional), pytest `--cov --cov-branch --cov-report=term-missing`.
- Prefer per-file or per-directory branch thresholds on critical code over one global number; raise from the measured baseline. Do not compare numbers across providers or after changing include rules.
- Gap analysis only on changed files; classify each uncovered item: untested behavior (test), error path (test with a failing stand-in), impossible defensive code (remove or justified ignore), dead code (report), generated (exclude with agreement). Confirm a new test fails when the branch condition is inverted.

## Patterns & Pitfalls

```ts
// Bad: green by construction, cannot fail
it('rejects invalid email', () => { expect(validateEmail('not-an-email')).toBeDefined(); });

// Good: outcome from the criterion, seen failing against an accept-everything validator
it('rejects an address without an at sign', () => {
  expect(validateEmail('not-an-email')).toEqual({ ok: false, error: 'MISSING_AT' });
});
```

| Pitfall | Fix |
|---|---|
| Ice-cream cone (many E2E, few unit) | Move rules down; keep journeys only |
| Hourglass (unit + E2E, no integration) | Add boundary tests; wiring bugs escape otherwise |
| Mirror test (expectation computed with the production formula) | Hand-computed literal from the requirement (`test-design-and-doubles.md`) |
| Same rule asserted at three levels | Keep the lowest level that can fail |
| Snapshot sprawl, `-u` without reading the diff | Small snapshots; review each baseline change |
| Retry until green | Retries are a signal; fix or quarantine with approval |
| Regression test never seen failing | Run against pre-fix code, record the failure |

## Checks

- [ ] Criteria table lists level, file, and paths; no higher-level test duplicates a lower-level reason.
- [ ] Red output recorded per behavior and failure is an assertion on the missing behavior.
- [ ] Bug fixes show test fail-before, pass-after, and fail again with only the fix reverted.
- [ ] Quarantined tests carry approval, owner, expiry, and an "unverified" note.

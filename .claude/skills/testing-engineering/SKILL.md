---
name: testing-engineering
description: "Use when planning, writing, running, or reviewing tests: strategy, TDD, Vitest/Jest/pytest unit and integration tests, Playwright E2E, mocks/fakes, coverage, or flaky test fixes."
---

# Testing Engineering

Produces the cheapest reliable evidence that behavior meets acceptance criteria: lowest viable test level, test-first where it fits, deterministic isolated tests, honest doubles.

## When to use

- Mapping acceptance criteria to test cases and choosing unit, integration, or end-to-end level.
- Working test-first, writing a regression test for a bug, or handing red tests between tester and implementer.
- Writing or reviewing tests in the project's runner (Vitest, Jest, pytest, Playwright, or equivalent).
- Designing cases (classes, boundaries, decision tables, states, properties) or building mocks, fakes, fixtures, fake clocks.
- Fighting flaky, slow, order-dependent, or over-mocked tests; reading coverage; deciding on quarantine.

## Do not use for

- Root-causing a failure you cannot explain: load `debugging`.
- Security testing, abuse cases, auth attack coverage: load `security-engineering`.
- Writing or sharpening acceptance criteria, task breakdown: load `architecture-planning`.
- CI/CD wiring, service containers, pipeline caching: load `devops-deployment`.
- Schema/migration design or API contract design: load `database-engineering` or `api-engineering`.
- UI behavior and accessibility rules: load `frontend-engineering`; review beyond test adequacy: load `code-review`.

## References

Open only what the task needs (max 2 for most tasks; 4 is the hard cap).

| Read | When |
|---|---|
| [references/strategy-and-tdd.md](references/strategy-and-tdd.md) | Choosing levels, risk allocation, red-green-refactor, tester/implementer modes, bug-fix and regression flow, quarantine, coverage gates |
| [references/unit-and-integration.md](references/unit-and-integration.md) | Unit structure and determinism, real-dependency integration tests, containers, DB isolation, contract tests |
| [references/e2e-and-playwright.md](references/e2e-and-playwright.md) | Critical journeys, test data, flake control, Playwright config, locators, auth state, traces, MCP use |
| [references/test-design-and-doubles.md](references/test-design-and-doubles.md) | Case selection techniques, property tests, choosing doubles, runner mock APIs, fixtures, clocks, randomness |

## Standards

- Check the manifest or lockfile and `context7` (if available, else official docs) for installed runner APIs; the project's runner and layout win.
- Use the lowest level that can fail for the right reason; never repeat a rule at a higher level.
- Every criterion maps to at least one test; expected values come from the requirement or hand calculation, never from running the code under test.
- Every new test is seen failing for the intended reason (assertion on the missing behavior, not import, typo, or setup) before it counts.
- Assert observable behavior; assert calls only when the call is the specified behavior.
- No sleeps, wall-clock reads, unseeded randomness, live third parties, shared mutable state, or order dependence; each test builds and cleans up its own data (isolation, teardown: `testing-engineering/test-design-and-doubles.md`; variance control: `testing-engineering/unit-and-integration.md`).
- A test that passes only on retry is flaky and reported as a defect; quarantine needs user approval, owner, expiry, and proof of flakiness.
- Run browser and integration tests only against local or dedicated test environments with fake data; saved auth state and credentials are secrets.
- Mock only boundaries you own; bind doubles to the real signature; restore patches, timers, and env changes automatically.
- Use coverage to find gaps (branch coverage on, include rules set); never exclude files or lower thresholds to pass.
- Budget: unit suite fast, integration and E2E scoped per PR (numeric budgets and escalation thresholds: `testing-engineering/strategy-and-tdd.md`).

## Verification

- [ ] Each criterion has a recorded level, test, command, and output; untestable ones were escalated.
- [ ] New tests failed first for the right reason, pass alone, pass 3 consecutive runs, and pass in shuffled order.
- [ ] Breaking the behavior (or reverting the fix) makes the new test fail again.
- [ ] No existing test was skipped, weakened, or deleted; `git diff` of test files shows no removed assertions.
- [ ] Sleep/clock scan of new tests: `grep -nE "sleep\(|waitForTimeout|Date\.now\(|new Date\(\)|time\.sleep|datetime\.now\(" <test paths>`; every hit is justified.
- [ ] Coverage ran on changed files and every uncovered branch is tested, reported, or justified.
- [ ] `Docs impact` notes changed test commands or missing `stack-*` refs.

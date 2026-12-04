# Debugging Playbook

Reproduction, isolation, root-cause proof, and regression-spec rules for a read-only debugger (assumes Git 2.x, Jest 30, pytest 8, Node 20+, Python 3.10+; the project lockfile wins).

## Rules & Decisions

### Reproduce
- Capture first: expected behavior, every symptom (crash + wrong value + slowness are three), verbatim error, `git rev-parse HEAD` + `git status --short`, lockfile versions (not manifest ranges), `TZ`/`LANG`, CPU/memory/`ulimit -n`, exact command and working directory.
- Run the original steps once unchanged. Outcomes: reproduced (save command + output), not reproduced (diff environment/data, do not call the report wrong), reproduced differently (log both; do not merge until one cause explains both).
- Failing test: run it alone (`jest -t "<regex>"`, `pytest <path>::<name>`), then its file, then the suite. Passes alone, fails in suite = shared state or order dependence.
- Reduce by halves (input, steps, config, dependencies, environment); keep a removal only if the same message and frame remain. Stop at ~20 lines that fail every time.
- After 3 logged attempts that each varied a named variable without reproducing, stop and escalate with what is missing (log, exact build, sanitized data shape).

### Intermittent failures
| Class | First experiment |
|---|---|
| Race / concurrency | Serial run (`jest --runInBand`), then CPU-limited; inject delay at the suspected interleaving in a scratch copy |
| Test order / shared state | Shuffle with a printed seed (`jest --randomize --seed <n>`); bisect the preceding tests |
| Time / timezone / DST | Fix the clock; rerun under another `TZ` near midnight, month end, DST change |
| Randomness | Print and pin the seed, replay |
| Leak / exhaustion | Watch memory, handles, ports across 50 runs; `jest --detectOpenHandles` (implies `--runInBand`, diagnosis only) |
| External dependency | Replace with a recorded response |
| Environment drift | Diff the environment table between a passing and a failing machine |

- Report a rate with the run count ("7 of 50"). To trust a pass at failure rate p, run about 3/p times (p=0.10 → ~29, p=0.01 → ~300).
- Hangs: Python `faulthandler.dump_traceback_later(<s>, repeat=True)` or pytest `faulthandler_timeout`; native crashes: `python -X faulthandler`; resource/async issues: `python -X dev` (slow, diagnosis only). `--forceExit` hides leaks and is not a fix.
- CI-only: read first with `gh run view <id> --log-failed`, then compare runner env. Never re-run, cancel, or edit workflows (remote writes need approval).

### Isolate
| Search space | Halve by | Stop at |
|---|---|---|
| Input rows / payload fields | First half vs second; drop optional fields | Smallest failing set |
| Config / feature flags | Reset half to defaults | Option or flag pair that matters |
| Pipeline stages | Inspect the midpoint value; call later stages with captured input | First stage whose output is already wrong |
| Dependencies | Pin the middle version; `git diff <good>..<bad> -- <lockfile>` first | Adjacent good and bad releases |
| History | `git log -S "<str>"` / `-G "<regex>"` / `-L :<fn>:<path>`, then `git bisect` | First bad commit (a suspect, not a conclusion) |

- Hypothesis format: statement naming component + mechanism, **Predicts**, **Disproved by**, **Cheapest test**, status. "Something is wrong with the cache" is not a hypothesis.
- Cap 5 open. Rank by how many symptoms each explains, then test cost. A contradicted hypothesis is marked disproven and replaced, never reinterpreted.
- Prefer experiments that split the remaining possibilities in half. Record `Changed / Observed / Eliminates / Supports` per run.
- Differential runs: normalize timestamps, ids, paths, and ordering first; read the first divergence in execution order, not the largest.

### Prove the cause
| Method | Strength |
|---|---|
| Counterfactual removal in a disposable copy (failure stops) | Strongest; show before/after output |
| Injection into a clean setup (same message appears) | Strong; shows sufficiency |
| Confirmed prediction of an unseen consequence | Strong when removal is impractical |
| Revert of the bisected commit in scratch | Strong for regressions; proves the commit, not its content |
| Elimination of all alternatives | Weakest; list is rarely exhaustive |

- Trigger = why now; root cause = latent defect that, once corrected, survives a replay of the trigger; contributing factors = made it likelier, later detected, or worse.
- Evidence class per link: observed, demonstrated, inferred, assumed. An assumed link caps confidence below High.
- Correlation only (co-occurs, no experiment) caps at Medium. Design-flaw causes: report with a labeled mitigation and escalate; do not design the replacement.

### Logs and traces
- Fix a UTC window; sort by event time; follow one correlation id end to end; find the first anomaly (a missing line, a cache miss, a retry), not the first `ERROR`. Multi-host clock skew larger than event spacing means order is uncertain: say so.
- W3C `traceparent` = `version-traceid(32 hex)-parentid(16 hex)-flags`; a hop with a different or missing trace id means propagation broke there. Unsampled requests have no trace; fall back to logs.
- Node `--inspect` binds 127.0.0.1 only (never `0.0.0.0`; use a tunnel); stop the process and confirm the port closed. Breakpoints alter race timing; prefer timestamped dumps.
- Ask for instrumentation only when code must change to observe. Specify: hypothesis, file + function + position, fields (counts, lengths, hashes, booleans only), fixed marker like `DEBUG-H2`, run command, expected output if true/false, removal check (marker search returns nothing).

## Patterns & Pitfalls

```bash
# Bad: build failure returns 1, so bisect blames the first commit that fails to build
npm run build && npx jest -t "invoice period"

# Good: exit 125 = untestable; 1-127 (not 125) = bad; >=128 aborts
npm ci --silent        || exit 125
npm run build --silent || exit 125
npx jest -t "invoice period" --silent
```
Run it in `git worktree add --detach <scratch>/bisect-work <bad>`; save `git bisect log`; always `git bisect reset` and `git worktree remove --force` the scratch path. Use `--first-parent` when merged branches contain unbuildable commits. Verify the result by running the repro on the culprit and its parent.

| Pitfall | Fix |
|---|---|
| Bisecting in the user's working tree | Detached worktree outside the project |
| Bisect script runs a different failure than the repro | Same command and test name at every step |
| One green run after an intermittent failure | Run ~3/p times and report the count |
| Reporting the first bad commit as root cause | Classify trigger vs cause; prove with removal |
| Reading the error site as the cause site | Locate the first wrong value upstream |
| Instrumentation that logs payloads or tokens | Hashes, counts, types, booleans only |
| Quoting a secret found in a log | Report location and rotation need; do not repeat it |

### Regression test spec and handoff
- Spec fields: Name, Level, Setup (clock, seed, data fixed), Action, Assert (exact values), Before fix (FAILS with same message), After fix, Guards (wrong fixes it also catches).
- Level: one function → unit; wiring/key mismatch → integration (mocked units pass); UI-only → minimal end-to-end; boundary data shape → contract/schema check. Use the lowest level that fails for the right reason (level selection and sensitivity proof: `testing-engineering`/`strategy-and-tdd.md`).
- Verify the test: fails without the fix with the original message, passes with it, fails again when only the fix is reverted (fail-before/pass-after/revert-to-fail: `testing-engineering`). Races: state run counts both ways.
- Guard rails by class: config key → validate at startup (name, never value); string-key mismatch → shared typed constant; duplicates → uniqueness constraint (`database-engineering`, needs approval); clock/TZ → injected clock plus a non-UTC test run.
- Same-pattern search: write the pattern in one sentence, run several literal queries, mark each hit same / safe / uncertain with file and line. Report extras; never fix them in scope.
- Close the handoff with: Fix (file:function, before → after), Why, Test spec, Guard rail, Same pattern, Scope warning, Re-verify (a source change invalidates earlier test, review, audit results), Cleanup done.

## Checks

- [ ] Reproduction record has revision, locked versions, exact command, and verbatim error.
- [ ] Every experiment lists the single variable changed and the hypotheses it separates.
- [ ] Bisect script returns 125 for non-failure breakage and ran in a removed scratch worktree.
- [ ] Conclusion names trigger, root cause, contributing factors, confidence, and unexplained symptoms (or "none").
- [ ] No proposal contains retry, sleep, longer timeout, swallowed error, skipped test, or loosened assertion.

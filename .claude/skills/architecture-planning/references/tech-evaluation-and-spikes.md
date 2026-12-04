# Technology Evaluation and Spikes

Rules for choosing between libraries, frameworks, and services, and for running spikes or proofs of concept that settle a technical unknown.

## Rules & Decisions

### When to evaluate
- Evaluate when a choice is costly to reverse, touches several modules, or adds a runtime dependency. A one-file utility or an existing in-repo solution needs no evaluation.
- Always include a baseline option ("keep current", "write it ourselves", "do nothing") so the candidates are compared against a real alternative.
- Frame the decision: the need (from requirements), must-haves, should-haves, constraints, and 2-4 candidates. More than 4 means the gates were not applied first.

### Gates, then scores
| Gate | Pass test |
|---|---|
| Runtime and platform | Supports the project's language, runtime, and OS versions per official docs for those versions |
| Licence | SPDX identifier from the licence file is on the allowed list, or the user approves |
| Required capability | Each must-have is met by documented behavior, not a plugin promise |
| Not abandoned | Release or maintainer reply inside the window you set (default 12 months, longer for finished libraries) |

- A candidate failing a gate is rejected with the evidence; it is not scored. Vulnerability assessment of a candidate goes to `security-engineering`.

| Criterion | Default weight | High score (4-5) means |
|---|---|---|
| Fit to requirements | 25 | All must-haves and most should-haves, documented |
| Maturity and stability | 15 | Stable major, compatibility policy, rare breaking changes |
| Maintenance health | 15 | Recent releases, several active maintainers, issues answered |
| Exit cost | 15 | Replacing it is bounded and estimated; data is exportable |
| Ecosystem and integration | 10 | Fits the existing stack without adapters |
| Operability and team fit | 10 | Team knows it or learning is small; good errors and metrics |
| Performance and footprint | 10 | Measured on representative data within targets |

- Weights sum to 100 and are set before scoring. Each score cites evidence (link, version, measurement). Unverified claims score no higher than 3.
- Run a sensitivity check: shift the top two weights by +/-10. If the winner changes, report it as a close call and name what would decide it.
- Vendor benchmarks and README claims are not evidence; reproduce on your data or mark **unverified**.

### Signals to read
| Signal | Where | Worrying sign |
|---|---|---|
| Last release | Registry, tags | None in 12+ months in a fast-moving ecosystem |
| Issue response | Oldest open issues | Crash or security reports unanswered for months |
| Maintainers | Contributors, governance file | One active maintainer, no succession note |
| Status | README banner, archived flag, registry deprecation | Archived, "use X instead" |
| Licence | Licence file, not README | Copyleft or source-available terms in a shipped product (user decision) |

- Exit cost: look for proprietary data formats, framework-specific types leaking into domain code, and no export path. Prefer an adapter at the boundary when the exit cost is high.
- Total cost: include hosting, per-seat or per-call pricing at projected volume, migration effort, and learning time.

### Spike versus proof of concept versus prototype
| Kind | Answers | Output | Code fate |
|---|---|---|---|
| Spike | One narrow technical question | Answer with evidence | Discarded |
| Proof of concept | Can the risky part work end to end on realistic data | Go/no-go with measurements | Discarded or kept as reference |
| Prototype | How should it look and feel | Something users can try | Usually discarded |

- Write before starting: the question, success criteria, failure criteria, time box (spike: hours to 2 days; PoC: up to 1 week), environment, and what is out of scope.
- Run in a scratch directory with generated data and test credentials only. Never use production data or secrets, and never install into the project manifest or lockfile without approval.
- Use realistic data shape and size. Run at least 3 times and report the range with versions, not the best run.
- Criteria change only with a recorded reason and the user's agreement; changing them after seeing results turns the spike into a justification.
- At the time box, stop. Report **inconclusive** with what is unknown and the cheapest next experiment.

| Outcome | Evidence required | Next step |
|---|---|---|
| Go | Every criterion met, reproducibly, with versions | Recommend; list approvals and the production task |
| Go with conditions | Met with named risks (scale limit, version pin) | Conditions become acceptance criteria |
| No-go | A failure criterion hit with a reproducible demo | Reject; propose next-best or a requirement change |
| Inconclusive | Neither shown inside the box | State unknowns, next experiment, new box |

- The spike's code is not promoted. Write the real implementation as a planned task with tests, and clean up processes and files created.

## Patterns & Pitfalls

```text
Bad:  Recommend Library B: popular, fast, well documented.
Good: Recommend A over B and the cron baseline. Gates: all pass (A 2.x on Node 22, MIT).
      Score A 3.8, B 3.7 (close: weights +/-10 flips it; B needs a broker we do not run).
      Unverified: A at 500 jobs/s. Spike S1 (1 day) before commit. Exit: adapter in jobs/queue.ts.
```

| Pitfall | Fix |
|---|---|
| Scoring candidates that fail a gate | Reject with evidence first |
| Choosing on popularity or familiarity alone | Score against the stated requirements |
| Spike grows into the implementation | Discard and rebuild with tests |
| Toy data hides memory and scaling limits | Generate realistic volume |
| Silent time-box overrun | Stop and report inconclusive |

## Checks

- [ ] Baseline option present; gate results shown; weights fixed before scoring.
- [ ] Every score cites a source or is capped at 3 and marked **unverified**.
- [ ] Spike brief has question, criteria, box, and cleanup; result is go, conditional, no-go, or inconclusive.

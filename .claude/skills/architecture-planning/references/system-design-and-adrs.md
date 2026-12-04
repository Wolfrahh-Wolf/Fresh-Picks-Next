# System Design and ADRs

Decision rules for architecture style, boundaries, failure behavior, capacity, and Architecture Decision Records (assumes `docs/ARCHITECTURE.md` and `docs/adr/` exist or are being created).

## Rules & Decisions

### Frame before drawing
- List constraints (platform, budget, team size, compliance, deadlines) and quality attribute scenarios with numbers before any boxes.
- Scenario form: stimulus, environment, response, measure ("payment provider times out 10 min -> orders queued, none lost, UI shows pending").
- Unconfirmed inputs stay labelled assumption or **open**; capacity math built on them is labelled too.

### Style selection
| Force | Choose | Avoid |
|---|---|---|
| One team, domain still moving, boundaries unclear | Modular monolith | Microservices |
| Simple CRUD, little logic | Layered | Ports, events, extra services |
| Logic reused by web, CLI, queue, tests, or infra may be swapped | Hexagonal core inside the deployable | Logic in controllers |
| Several consumers react to the same fact | Events (pub/sub) | Producer calling each consumer |
| One part needs far more capacity or isolation | Extract only that part, queue in front | Scaling everything uniformly |
| Low ops maturity (no automated deploy, central logs, tracing) | Fewer deployables | Microservices, event-driven |
| Teams blocked by one release train | Separate deployables on stable boundaries | Unruled single deployable |

- State the style at each level (system, module, component) separately; they differ.
- Every microservice split needs separate data ownership and release independence. Shared database plus joint deploy is a distributed monolith: merge it.
- Events are not disguised synchronous calls. If the caller needs the answer, make a direct call or accept an async result. Assume at-least-once delivery, no global order: idempotent consumers, ordering per key only.
- Hexagonal: name ports by purpose (2-4 is typical), never by technology or one port per method.

### Boundaries and interfaces
- Each module owns its data and exposes a public surface (index file, package API); no other module imports internals or reads its tables.
- Enforce with an automated dependency check in the build. A rule without a check erodes within months.
- Per interface: inputs, outputs, errors, timeout, idempotency, auth. Contract details go to `api-engineering`.

### Failure-mode table (one row per external dependency)
| Dependency | Failure modes | Timeout | Retry | Fallback | Blast radius | Detection |
|---|---|---|---|---|---|---|
| Payment provider | slow, 5xx, duplicate webhook | from measured p99.9 (assumption until measured) | idempotency key, 2 retries, jittered backoff, one layer | order "payment pending", queue retry | payments pool only (bulkhead) | error rate, queue age |

- Retries: one layer only, bounded, jittered, idempotent operations only (implementation rules: `backend-engineering`/`error-handling-and-resilience.md`).
- Queues are bounded; alert on depth and age; shed at the producer. Autoscaling has a maximum tied to downstream capacity.
- Separate health checks for liveness and for readiness; one combined check gets busy instances killed (`backend-engineering`/`error-handling-and-resilience.md` for probe implementation rules).

### Capacity and scaling
- Estimate: DAU x requests/user/day / 86,400 = average rps; multiply by an assumed peak factor; divide by measured per-instance rps; add N+1.
- Order of response to a limit: measure, index/cache, scale up, scale out stateless tiers, then partition. Shard only on a measured limit.
- A cache that carries load needs its own failure row (cold start, restart).

### Simplicity pass
- For each component, ask "what breaks if removed?". If nothing, delete it. Every added service, queue, or store needs a requirement that forces it.

### ADR rules
- Write an ADR when a decision is costly to reverse, affects several modules, picks a major dependency, or departs from a standing decision. Skip it for local, reversible choices.
- Files: `docs/adr/NNNN-kebab-title.md`, numbers never reused or renumbered. Sections: Status, Context, Decision drivers, Options considered, Decision, Consequences, Verification.
- Draft with the design, before implementation. An ADR written after the code is a justification, not a decision.
- Options are real alternatives (including "do nothing") with evidence and a concrete rejection reason.
- Consequences list negative and neutral effects and follow-up work. Verification names a measurable check and a revisit trigger.
- Status: `proposed` (architect) -> `accepted` (only after user approval) -> `superseded by NNNN`. An ADR never authorizes gated actions (new dependency, migration, deploy).
- Supersede by adding the new ADR and changing only the old one's status line. Never edit an accepted ADR to match what was built; report the departure.
- Link every ADR from `docs/ARCHITECTURE.md` under Related decisions.

### Capacity worked example (all inputs assumptions until measured)
| Step | Value |
|---|---|
| 200,000 DAU x 20 requests/day / 86,400 | about 46 rps average |
| Peak factor 5 (check real traffic shape) | about 230 rps |
| Per-instance 80 rps at p95 < 300 ms (load-tested) | 230 / 80 -> 3 instances, N+1 -> 4 |
| 4M events/day x 1 KB | about 4 GB/day, about 1.5 TB/year before indexes and replicas |

### Map decisions into `docs/ARCHITECTURE.md`
- Constraints -> Context and boundaries; scenarios -> Quality attributes; components and data owners -> Components and responsibilities.
- Flows -> Data and control flow; failure table -> External dependencies; topology -> Deployment topology; alerts -> Observability.
- Rejected options, open items, risks -> Risks and trade-offs; ADR links -> Related decisions. Trust boundaries are flagged here; analysis goes to `security-engineering`.

## Patterns & Pitfalls

```text
Bad:  Decision: We will use microservices because they scale.
Good: Decision: Modular monolith with four modules; orders gets a hexagonal core.
      Rejected: four services (no tracing, one team of 4). Revisit if one module needs
      independent release or >5x the capacity of the rest.
```

| Pitfall | Fix |
|---|---|
| Modules share tables or import internals | Public surface, owned data, automated check |
| Facade left as single point of failure in a migration | Scale and monitor it; schedule removal |
| One ADR covering several decisions | Split; each supersedes independently |
| Consequences list only benefits | Add costs, risks, follow-ups |

## Checks

- [ ] Quality attributes have numbers or **open**; each external dependency has a failure row.
- [ ] Style named per level with a rejected simpler/more complex option and a revisit trigger.
- [ ] ADR is one decision, `proposed` until approved, linked from `docs/ARCHITECTURE.md`.

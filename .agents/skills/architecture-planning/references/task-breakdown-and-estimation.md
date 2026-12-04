# Task Breakdown and Estimation

Rules for PRD structure, user stories, task plans, sequencing, and estimates (plan sections of a task file; `docs/TASKS.md` itself belongs to `project-ops`).

## Rules & Decisions

### PRD (`docs/PRD.md`)
- Holds what and why: problem, goals, non-goals, user flows, success measures, requirement tables. How belongs in `ARCHITECTURE.md`, `DB.md`, `API-CONTRACTS.md`, `DESIGN.md`, and `docs/adr/`.
- Each success measure has a target and a measurement method, or is **open**.
- Requirement IDs are unique, never renumbered or reused. Status stays `draft` until the user approves.
- Deferred scope is recorded as a non-goal or open question, never omitted silently.

### Stories and slicing
| Test (INVEST) | Failing sign | Fix |
|---|---|---|
| Independent | Needs another story to show anything | Reorder or merge |
| Valuable | Layer-only ("build the table") | Make it a task under a story |
| Estimable | Cannot size | Spike or split |
| Small | More than a few days, more than ~5 criteria | Split vertically |
| Testable | No observable outcome | Rewrite criteria |

- Slice end to end through UI, logic, and storage. Split along workflow steps, rule variations, data variations, happy path vs edge handling, or operations (create before edit).
- Never split by layer (frontend story, backend story) or by activity ("write tests" as a final item). Tests belong to every story and task.
- Spike first when a slice's size depends on an unknown.

### Task plan rows
| Field | Rule |
|---|---|
| Outcome | One observable result |
| Needs | Task IDs (or `none`) plus the output required from each |
| Verification | One command or observation a person can run |
| Files in scope | Existing path or marked new |
| Size | Low / likely / high |
| Approval | Marked for new dependencies, migrations, deploys, data deletion, paid services |

- One outcome, one verification, one agent per task; completable and verifiable without any later task.
- Plan is acyclic and linear unless tasks touch disjoint files. A file never appears in two tasks that may run at once.
- Order: biggest unknowns, then the thinnest end-to-end slice, then enhancements and polish, then cleanup.
- More than 12 tasks, or scope more than 50% above the brief: stop and re-scope with the user before finishing.
- Migrations need a rollback step; high-risk areas (auth, payments, secrets, infra, dependencies) flag a security audit.

### Estimation
| Situation | Method |
|---|---|
| Similar completed work in repo or history | Relative to it, with the delta stated |
| Known parts, unclear integration | Three-point range, widest on the integration |
| Unknown technology or data | Time-boxed spike, then estimate |
| Requested calendar date | Give a range; convert to dates only with measured velocity |

- Every estimate: low / likely / high, basis, and at least one assumption. Estimates are forecasts, not commitments.
- Add risks as likelihood x impact with a mitigation or a spike. Report the top three with the critical path.
- Re-estimate when an assumption breaks or a spike returns; say what changed.
- A single number with no range, or a range tightened under pressure without new information, is a defect.

### Row examples
| ID | Outcome | Needs | Verify | Size (L/M/H) |
|---|---|---|---|---|
| T1 | Create-order thin slice stored and visible | none | submit order, see it in history | 1d / 2d / 4d |
| T2 | Invalid and duplicate submits rejected | T1 (order endpoint) | 422 on empty form; same key twice -> one order | 0.5d / 1d / 2d |
| S1 | Spike: can queue handle 500 jobs/s | none | brief S1 result: go or no-go | 1d box |

| Risk | Likelihood x impact | Mitigation |
|---|---|---|
| Provider rate limit lower than assumed | Medium x High | Spike S1 before T3; fall back to batching |

- Top-three risks, critical path, and estimate range go in the plan summary; do not bury them in rows.

## Patterns & Pitfalls

```text
Bad:  T1 DB schema | T2 API | T3 UI | T4 write tests
Good: T1 Create order, thin slice (form -> POST -> stored -> visible in history). Needs: none.
        Verify: submit order, appears with status Pending. Size: 1d / 2d / 4d.
      T2 Reject invalid and duplicate submits (422, idempotency key). Needs: T1.
```

| Pitfall | Fix |
|---|---|
| Tasks with "Needs: previous work" | Name the task ID and its observable output |
| Plan front-loads polish, leaves unknown for last | Move the unknown or its spike first |
| Estimate includes only coding | Add review, tests, migration, docs, approvals |
| PRD lists solutions ("use Redis") | Restate as the need; route to design |

## Checks

- [ ] Plan has <= 12 rows; every row has outcome, `Needs`, verification, size; no cycle.
- [ ] Every story is a vertical slice with a non-happy-path criterion.
- [ ] Each estimate has range, basis, assumption; unsized items link to a spike.

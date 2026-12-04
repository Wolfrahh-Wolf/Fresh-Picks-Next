# Tasks & Project Memory

Delta rules for the module-wise `docs/TASKS.md` index, task files, and `docs/MEMORY.md`: what gets recorded, in what shape, and what stays out.

## Rules & Decisions

### Where a fact lives
| Fact | Home | Never in |
|---|---|---|
| Why a decision was made, trade-offs, alternatives | `docs/adr/XXXX-*.md` | MEMORY (pointer only) |
| Durable one-line constraint, convention, gotcha, verified command | `docs/MEMORY.md` | TASKS |
| Work state: status, owner, criteria, evidence, blockers | Task file + one TASKS index line | MEMORY |
| Setup and run instructions | `README.md` | MEMORY |
| Schema, endpoint, or payload shape | `docs/DB.md` / `docs/API-CONTRACTS.md` | MEMORY, TASKS |
| Anything readable straight from the code | Nowhere | Any doc |

### TASKS.md: module-wise index
- Group by module (matching `docs/ARCHITECTURE.md` components), not by date or agent. One line per task; detail lives in the task file.
- IDs are stable and never reused, even after a task is dropped (mark `dropped`, keep the line).
- Only the orchestrator edits status. Agents report; the orchestrator records, at every transition, immediately. A stale `in-progress` line breaks resume.

```markdown
## orders
- [x] ORD-03 · done · implementer · refund endpoint → .agents/tasks/refund-endpoint.md
- [ ] ORD-04 · in-progress · tester · refund timeout path → .agents/tasks/refund-timeout-path.md
- [ ] ORD-05 · blocked · (user: confirm refund limit) · partial refunds → .agents/tasks/partial-refunds.md
```

| Status | Meaning | Exit evidence |
|---|---|---|
| `todo` | Criteria written, nothing blocking | Numbered acceptance criteria exist |
| `in-progress` | One agent working; at most one in the whole project | Agent report accepted |
| `blocked` | Waiting on a named owner and a stated condition | Unblock owner and condition written on the line |
| `in-review` | Implementation and tester evidence are in | Reviewer verdict recorded |
| `done` | Every criterion `met` with evidence; touched docs synced | Evidence from an agent other than the author |

### Task sizing and acceptance criteria
- One task = one module and one reviewable diff. Default ceiling is about 400 changed lines or one concern; above that, split before delegating.
- Criteria are numbered, observable, and testable: a reviewer must be able to mark each `met`, `not met`, or `unable to verify`.
- Bad: "Refunds work well." Good: "AC1: refund above the paid amount returns 422; AC2: two concurrent 30.00 refunds on a 100.00 payment never exceed it."
- A criterion that cannot be tested is rewritten or escalated to the user, never closed on assertion.
- A task with no criteria stays `todo`; it is not delegated.

### MEMORY.md entries
Format: `- YYYY-MM-DD [type] <fact, at most 2 lines> → docs/adr/NNNN-*.md` where type is `decision`, `constraint`, `convention`, `gotcha`, or `command`. Omit the pointer only when no ADR exists.

| Keep | Drop |
|---|---|
| Decisions that bind later work and their ADR pointer | Task status or progress (belongs in TASKS) |
| Constraints not visible in code (vendor quota, compliance rule) | Anything derivable from reading the code |
| Conventions agents repeatedly get wrong | Chat transcripts, reasoning, opinions |
| Gotchas with how they were verified (command or file) | Secrets, tokens, PII, internal hostnames |
| Verified commands that differ from the README | Duplicates of README, ARCHITECTURE, or ADR text |

- Supersede, never contradict: edit the old line to the new fact (the ADR holds history) instead of appending a conflicting one.
- Claims not yet confirmed carry `(unverified)` and are promoted or removed after the next relevant task.
- Prune when the file passes roughly 100 lines: merge near-duplicates and delete entries now enforced by code, tests, or docs.
- If memory and code disagree, the code wins; fix or delete the entry in the same task.

## Patterns & Pitfalls

```markdown
<!-- Bad: diary, status, and a secret in memory -->
- Worked on refunds today, tests mostly pass, API key is sk-live-...
<!-- Good: durable, typed, dated, with an ADR pointer -->
- 2026-11-12 [decision] Refunds use one conditional UPDATE, not read-modify-write → docs/adr/0009-refund-atomicity.md
- 2026-11-14 [gotcha] Payment SDK retries on 5xx; refund calls need an idempotency key (<API_TOKEN> not stored here)
```

| Pitfall | Effect | Fix |
|---|---|---|
| Memory used as a work log | Grows unbounded; real constraints get buried | Status goes to TASKS; keep memory to durable facts |
| Rationale pasted into MEMORY | Duplicates the ADR and drifts | One-line fact plus ADR pointer |
| Task closed on the author's word | Defects ship unverified | Require tester or reviewer evidence per criterion |
| `blocked` with no owner or condition | Nobody can unblock it | Name the owner and the exact condition |
| Two tasks `in-progress` | Violates serial control; resume is ambiguous | Finish or block one before starting another |
| Memory line contradicting a newer ADR | Agents follow stale rules | Supersede the line in the same task as the ADR |
| Task IDs renumbered after a split | Broken links in reports and ADRs | Keep old ID; add new IDs for the pieces |

## Checks

- [ ] `docs/TASKS.md` has at most one `in-progress` line and every `blocked` line names an owner and condition.
- [ ] Each `done` task has per-criterion evidence from an agent other than the author.
- [ ] No MEMORY entry exceeds 2 lines, contains a secret or PII, or restates code or an ADR body.
- [ ] Superseded entries were edited in place, and any entry contradicted by the code was fixed or removed.

---
name: architecture-planning
description: "Use when defining requirements (FR/NFR), acceptance criteria, system design, ADRs, vertical task breakdown, low/likely/high estimates, tech evaluations, or time-boxed spikes before coding."
---

# Architecture Planning

Turns a vague request into testable requirements, a justified design, a sequenced task plan, and evidence-backed technology choices before code is written.

## When to use

- Clarifying an ambiguous brief, writing `FR`/`NFR` requirements, or writing acceptance criteria for `docs/PRD.md` or a task file.
- Choosing component boundaries, architecture style, failure behavior, or capacity targets; writing or superseding ADRs in `docs/adr/`.
- Splitting work into vertical slices and tasks, ordering dependencies, sizing effort, or deciding that a spike must come first.
- Comparing libraries, frameworks, or services; scoping and judging a spike or proof of concept.

## Do not use for

- Endpoint, payload, versioning, or rate-limit design: load `api-engineering`.
- Schema, index, query, or migration design: load `database-engineering`.
- Threat modeling, vulnerability assessment of a candidate dependency, or audits: load `security-engineering`.
- Prose conventions for `README.md`, `ARCHITECTURE.md`, changelog, or API docs: load `technical-documentation`.
- Editing `docs/TASKS.md` or `docs/MEMORY.md`, onboarding order: load `project-ops`.
- Writing tests or test strategy: load `testing-engineering`.

## References

Open only what the task needs (1–3 refs; most requests need two).

| Read | When |
|---|---|
| [references/requirements-and-acceptance.md](references/requirements-and-acceptance.md) | Elicitation, ambiguity rewrites, EARS `FR`/`NFR` rows, Given/When/Then or threshold criteria |
| [references/system-design-and-adrs.md](references/system-design-and-adrs.md) | Choosing an architecture style, boundaries, failure-mode tables, capacity math, writing or reviewing an ADR |
| [references/task-breakdown-and-estimation.md](references/task-breakdown-and-estimation.md) | PRD structure, story splitting, task plans, dependency order, ranges, risk lists |
| [references/tech-evaluation-and-spikes.md](references/tech-evaluation-and-spikes.md) | Gates, weighted scoring, maintenance and licence signals, spike briefs, go/no-go evidence |

## Standards

- Read the repo, docs, and history before asking the user; ask clarifying questions whenever needed, with a proposed default when helpful.
- Every requirement is one sentence, has a unique never-reused ID, and is testable; untestable values are marked **open** with an owner, never invented.
- State needs, not solutions ("repeat lookups within 50 ms", not "use Redis"); solution choices belong in design or an ADR.
- Quality attributes carry a metric, target, condition, and verification method; adjectives like "fast" or "scalable" are defects.
- Every acceptance criterion is observable at a boundary and covers at least one error, boundary, or permission case.
- Default to the simplest architecture that meets the stated targets; name the trigger that would justify more (for example, module extraction).
- One decision per ADR; accepted ADRs are never edited except the supersession link; only the user moves status to `accepted` (`architecture-planning/system-design-and-adrs.md`).
- Slice vertically: each story delivers observable value; each task has one outcome, one verification, one agent, and its own tests.
- Estimates are low/likely/high ranges with a basis and assumptions; anything unsizable becomes a time-boxed spike or **open** question (`architecture-planning/task-breakdown-and-estimation.md` for estimation mechanics and spike briefs).
- Technology choices pass hard gates (runtime support, licence, required capability, not abandoned) before weighted scoring (`architecture-planning/tech-evaluation-and-spikes.md` for gates and scoring).
- A spike has a falsifiable question, success and failure criteria, and a time box written before work starts; its code is discarded.
- Mark every unconfirmed claim **unverified** and every assumption as an assumption.

## Verification

- [ ] No requirement uses vague or escape wording (`fast`, `as appropriate`, `if possible`) and every ID is unique.
- [ ] Each acceptance criterion names an observable outcome plus at least one non-happy-path case, or is marked **open**.
- [ ] Each design decision lists rejected options with concrete reasons and a revisit trigger; ADR status is not `accepted` without user approval.
- [ ] Every plan task has outcome, `Needs` (task ID or `none`), verification, and size; dependencies are acyclic.
- [ ] Every estimate has low/likely/high, a basis, and an assumption; unsized items link to a spike or **open** question.
- [ ] Every technology recommendation shows gate results, a baseline option, and an exit-cost note.
- [ ] `Docs impact` lists affected `PRD.md`, `ARCHITECTURE.md`, and `docs/adr/` files.

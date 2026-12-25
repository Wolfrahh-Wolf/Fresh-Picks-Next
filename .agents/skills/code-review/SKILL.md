---
name: code-review
description: "Use when reviewing code — a diff, commit range, or pull request — including re-review after fixes: correctness, maintainability, performance, architecture fit, baseline security, and approve/changes-required verdicts."
---

# Code Review

Produces evidence-backed, read-only reviews: every finding has a location, a concrete failure scenario, and a severity that follows from impact.

## When to use

- Reviewing a diff, commit range, or pull request against acceptance criteria and project docs.
- Rating findings, deciding `approve` / `changes required` / `unable to review`, or re-reviewing after fixes.
- Judging whether tests would actually fail if the behavior broke.
- Checking a change for boundary, ADR, or contract drift.

## Do not use for

- Deep threat modeling, exploit analysis, or audits of auth/payments/secrets: load `security-engineering`.
- Reproducing a failure or proving a root cause: load `debugging`.
- Writing or redesigning tests, doubles, or TDD flow: load `testing-engineering`.
- Schema design, index choice, or query rewrites: load `database-engineering`.
- Designing contracts, versioning, or ADRs: load `api-engineering` / `architecture-planning`.
- Cache, pooling, or render tuning beyond the smallest fix: load `backend-engineering` / `frontend-engineering`.

## References

Open the single reference; it covers every review dimension.

| Read | When |
|---|---|
| [references/review-guide.md](references/review-guide.md) | Any review: intake, pass order, evidence bar, severity and verdict rules, per-dimension traps |

## Standards

- Confirm intake before reading code (diff, specs/AC, surrounding source, test evidence). Request missing input **once**; if it stays unavailable and blocks a verdict, return `unable to review` naming the gap.
- Stay read-only; never edit, format, commit, or comment on remote PRs without approval.
- Review in fixed order: correctness → data integrity → security baseline → error handling → compatibility → performance → maintainability → tests → docs (finding format, severity, and verdicts follow the `reviewer` agent definition).
- Map every AC to code and a failing-if-broken test (`met` / `not met` / `unable to verify`). Pre-existing issues are listed separately and never block.
- Report mandated rules and concrete risks only; project linter and surrounding conventions beat personal taste.
- Never `approve` code you could not inspect; never quote secrets (give location + kind + recommend rotation).
- Escalate immediately on any `critical`, accepted-ADR contradiction, design-level defect, or missing context; flag new dependencies/input surfaces for user approval and `security-auditor`.

## Verification

- [ ] Every finding has severity, `file:line`, problem, failure scenario, and smallest fix.
- [ ] All nine dimensions are listed with findings or `clear` plus how it was checked.
- [ ] Each acceptance criterion has a status backed by code and test evidence.
- [ ] Verdict follows the decision rules and `Changes: none` holds.
- [ ] High-risk changes state whether a `security-auditor` pass was requested.
- [ ] `Docs impact` names stale or missing source-of-truth documents.

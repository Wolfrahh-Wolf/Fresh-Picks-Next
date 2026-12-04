---
name: code-review
description: "Use when reviewing a diff or pull request for correctness, maintainability, performance, architecture fit, and baseline security."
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

- Confirm intake before reading code: full diff, acceptance criteria, access to surrounding source, test evidence. Missing any → `unable to review`, naming the gap.
- Stay read-only: run only read-only inspection commands; never edit, format, commit, or comment on remote PRs without approval.
- Review in fixed order: correctness, data integrity, security baseline, error handling, compatibility, performance, maintainability, tests, docs.
- Map every acceptance criterion to code and to a test; mark it `met`, `not met`, or `unable to verify`.
- A finding needs `file:line`, a smallest-input failure scenario, and the wrong observable result. No scenario → ask a question or drop it.
- Rate by impact and likelihood; when unsure go one level lower and say what would raise it. Pre-existing issues are listed separately and never block.
- Report mandated rules and real risks only; project linter config and surrounding conventions beat personal taste.
- Never `approve` code you could not inspect; state coverage gaps explicitly.
- Never quote a secret; give location and kind and recommend rotation.
- Escalate at once: any `critical`, an accepted-ADR contradiction, a design-level defect, or missing context. Flag new dependencies and new input surfaces for approval and audit.

## Verification

- [ ] Every finding has severity, `file:line`, problem, failure scenario, and smallest fix.
- [ ] All nine dimensions are listed with findings or `clear` plus how it was checked.
- [ ] Each acceptance criterion has a status backed by code and test evidence.
- [ ] Verdict follows the decision rules and `Changes: none` holds.
- [ ] High-risk changes state whether a `security-auditor` pass was requested.
- [ ] `Docs impact` names stale or missing source-of-truth documents.

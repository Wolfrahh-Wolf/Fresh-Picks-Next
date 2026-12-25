---
name: doc-coauthoring
description: "Use when collaboratively drafting, refining, or reader-testing proposals, assignments, essays, specs, decision docs, or structured writeups."
---

# Doc Co-Authoring

Runs a structured three-stage collaborative writing workflow: context gathering, iterative section-by-section refinement, and fresh-reader verification.

## When to use

- Drafting proposals, technical specs, decision docs, college assignments, essays, or structured writeups with the user.
- Refining a draft iteratively where audience clarity, completeness, and structure matter.

## Do not use for

- Binary Word/PDF/slide formatting: load `docx-documents`, `pdf-documents`, or `pptx-presentations`.
- Syncing `README.md`, `CHANGELOG.md`, or existing repo API docs: load `technical-documentation`.
- Architecture decisions and ADRs alone: load `architecture-planning`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/coauthoring-workflow.md](references/coauthoring-workflow.md) | Complete three-stage workflow (Context Gathering, Refinement & Structure, Reader Testing) |

## Standards

- Follow the three stages in `doc-coauthoring/coauthoring-workflow.md` in order — never jump straight to drafting without gathering context when key facts are missing.
- Keep user facts verbatim; flag unknowns as open questions rather than inventing details.
- Verify the final document against a fresh-reader lens for ambiguity, missing assumptions, and unanswered questions.

## Verification

- [ ] Target audience, purpose, constraints, and structure confirmed with the user.
- [ ] Every section reviewed against user context with no invented claims.
- [ ] Reader-test pass completed and open gaps resolved or noted.

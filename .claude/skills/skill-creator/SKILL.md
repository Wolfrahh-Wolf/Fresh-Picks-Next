---
name: skill-creator
description: "Use when creating, refining, evaluating, or benchmarking agent skills and optimizing skill descriptions for reliable triggering."
---

# Skill Creator

Guides authoring new agent skills, refining existing instructions, designing eval suites, benchmarking performance, and optimizing trigger descriptions using bundled `scripts/`, `agents/`, `assets/`, and `eval-viewer/`.

## When to use

- Creating a new skill from scratch or improving an existing skill's instructions and triggering accuracy.
- Running evals, grading outputs, comparing before/after variants, or packaging a skill.

## Do not use for

- General project docs (`README.md`, `CHANGELOG.md`): load `technical-documentation`.
- Task/onboarding records: load `project-ops`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/skill-creator-guide.md](references/skill-creator-guide.md) | Complete creation, iteration, eval, benchmark, and description-optimization workflow |
| [references/schemas.md](references/schemas.md) | JSON schemas for evals, grading, benchmarks, and comparison outputs |

## Standards

- Follow the iterative create → test → evaluate → refine loop in `skill-creator/skill-creator-guide.md`.
- Keep eval outputs conforming to `skill-creator/schemas.md`.
- Verify every generated or updated skill against the repository's validation scripts.

## Verification

- [ ] Skill structure, frontmatter, and cross-references validate cleanly.
- [ ] Triggering and task performance checked on realistic test prompts.

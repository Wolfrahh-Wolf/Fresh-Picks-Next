# RelayCrew Prompt Engineering Guide

Use this skill to turn rough, informal requests into clean, structured prompts for RelayCrew agent teams.

## What it does

When you paste a messy task description — typos, mixed languages, several outcomes bundled together, incomplete — the **RelayCrew Prompt Engineer** skill produces one structured prompt per outcome that the RelayCrew coordinator can triage and execute without guessing.

## How to use it

1. **In OpenCode** — load this skill from `docs/relaycrew-prompt-engineering/SKILL.md` when you need to structure a request for the coordinator.
2. **As a human** — read `SKILL.md` to learn how RelayCrew prompts should be shaped (Goal, Context, Scope, Acceptance criteria, etc.).

## Quick reference

| Section | Content |
|---|---|
| Section 1 | Prime directive: never invent facts |
| Section 2 | System digest (coordinator, agents, classes, risk, rules) |
| Section 3 | Pipeline: parse → classify → fill schema → emit |
| Section 4 | Prompt schema (Goal, Context, Scope, Criteria, etc.) |
| Section 5 | When to ask the user (blocking gaps) |
| Section 6 | Templates for each triage class |
| Section 7 | Splitting multiple outcomes into separate prompts |
| Section 8 | The Clarification rule (always present, verbatim) |
| Section 9 | Anti-patterns and pre-emit checklist |
| Section 10 | Output contract |
| Section 11 | Worked examples |

## Key principles

- **One outcome per prompt.** Split multi-outcome inputs (Section 7).
- **Never invent facts.** Ask or omit — never guess.
- **No "how".** State the outcome; leave the implementation to agents.
- **Conditional approvals** attach to their task, not separate prompts.
- **Clarification rule** is the last line of every emitted prompt.

See `SKILL.md` for the complete spec.

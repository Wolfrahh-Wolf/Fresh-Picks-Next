---
name: technical-documentation
description: "Use when writing or syncing README.md, CHANGELOG.md, docs/ specifications, API documentation, Mermaid diagrams, or resolving code-versus-doc drift."
---

# Technical Documentation

Keeps `README.md`, `CHANGELOG.md`, `docs/` specifications and API documentation accurate, verifiable, and in step with the code.

## When to use

- Writing or updating `README.md` setup, usage, or configuration, or adding a `CHANGELOG.md` entry or release section.
- Documenting architecture, data model, UI design, or API contracts, guides, and examples, including Mermaid diagrams.
- Mapping a code change to the documents it makes stale, or resolving a disagreement between code and a document.

## Do not use for

- Requirement, ADR, or task-plan content: load `architecture-planning`.
- Designing endpoints, OpenAPI, or versioning policy: load `api-engineering`.
- Schema, index, or migration design: load `database-engineering`.
- Editing `docs/TASKS.md` or `docs/MEMORY.md`: load `project-ops`.
- Tagging, pushing, publishing, or release procedure: load `git-version-control` or `devops-deployment`.
- Vulnerability analysis behind a security entry: load `security-engineering`.

## References

Open only what the task needs (usually one).

| Read | When |
|---|---|
| [references/readme-changelog-sync.md](references/readme-changelog-sync.md) | README structure, quick start, proving commands, changelog entries, versions, release sections, impact mapping, code-versus-doc drift |
| [references/specs-and-api-docs.md](references/specs-and-api-docs.md) | `ARCHITECTURE.md`, `DB.md`, `DESIGN.md`, `API-CONTRACTS.md`, reference entries, guides, runnable examples, Mermaid diagrams, spec sync |

## Standards

- Edit only the files your role owns; for any other affected file, name the exact section and the difference for its owner.
- Derive every statement from the source (manifest, code, migrations, config), never from memory; mark unconfirmed claims **unverified** and undecided items **open**.
- Docs describe what is true now: no roadmap promises; unbuilt design carries `Planned (task: <slug>)` until built and verified.
- State each fact once and link to its home (`.env.example`, `docs/API-CONTRACTS.md`, `docs/DB.md`) instead of copying it.
- Keep Diátaxis types apart: tutorial, how-to, reference, explanation; split a page that mixes them.
- Prove every documented command and example on a clean local or test target; never run destructive, remote-writing, or secret-dependent commands without approval for that exact action (`technical-documentation/readme-changelog-sync.md` for proving mechanics).
- Use placeholders (`<API_TOKEN>`, `localhost`) for secrets and hosts; never real values, production hostnames, or personal data.
- A changelog entry describes a change a user or operator would notice, in one sentence, with `**Breaking:**` and a migration line when existing users must act.
- Update only statements that became false, incomplete, or misleading; list unrelated stale text as a follow-up and leave it.
- When code and a document disagree, quote both with file and line, state the options and their cost, and ask; change neither silently (`technical-documentation/readme-changelog-sync.md` for code-versus-doc drift resolution).
- Never flip a `Status` line or mark a requirement approved; only the user approves a specification.

## Verification

- [ ] Every command in edited docs was run clean or is labelled `not run` with the reason; expected output matches real output.
- [ ] Every link, file name, script name, and variable named in the docs exists in the repo.
- [ ] `.env.example` and the README configuration table agree with the variables the code reads.
- [ ] No secrets, real hostnames, or contradicting duplicate facts were introduced.
- [ ] Each `needs update (owner)` names the file, section, and exact difference.
- [ ] Mermaid diagrams render on the target host and have a short text description beneath.

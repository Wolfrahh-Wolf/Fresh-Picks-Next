---
name: web-artifacts-builder
description: "Use when building multi-component interactive HTML artifacts bundled into a single file using React, TypeScript, Vite, Tailwind CSS, and shadcn/ui."
---

# Web Artifacts Builder

Scaffolds, develops, and bundles rich multi-component interactive web apps (React + TypeScript + Vite + Tailwind CSS + shadcn/ui) into a single standalone HTML file using bundled `scripts/`.

## When to use

- Building complex interactive single-file HTML demos, dashboards, study tools, or prototypes needing state, routing, or UI component libraries.

## Do not use for

- Simple single-file static HTML/CSS/JS snippets.
- Full-stack production web applications with backend routes: load `frontend-engineering` and `backend-engineering`.
- Aesthetic direction alone: load `frontend-design`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/artifacts-builder-guide.md](references/artifacts-builder-guide.md) | Complete init, development, and single-HTML bundling workflow (`scripts/init-artifact.sh`, `scripts/bundle-artifact.sh`) |

## Standards

- Follow the init → develop → bundle workflow in `web-artifacts-builder/artifacts-builder-guide.md`.
- Pair with `frontend-design` for distinctive, non-templated visual styling.
- Test the bundled `bundle.html` output in a browser (via `webapp-testing` / Playwright) to verify zero runtime/console errors.

## Verification

- [ ] Project builds cleanly and bundles into a single standalone HTML file.
- [ ] Interactive flows verified in a browser with no console or layout errors.

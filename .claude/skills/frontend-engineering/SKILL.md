---
name: frontend-engineering
description: "Use when building, reviewing, or debugging web UI: React components, hooks, Next.js App Router, Server vs Client Components, Jinja2/HTML templates, state management, accessibility (WCAG), or Core Web Vitals (LCP, INP, CLS)."
---

# Frontend Engineering

Delivers accessible, fast, maintainable web UI that matches `docs/DESIGN.md`, for React/Next.js apps and server-rendered Jinja/HTML pages.

## When to use

- Building or changing a React component, hook, form, Next.js route, layout, Server Component, or Jinja/HTML template.
- Choosing or refactoring state (local, shared client, server cache, URL) or implementing interaction states and responsive layout.
- Reviewing or debugging render bugs, focus or keyboard failures, hydration errors, or Core Web Vitals regressions.

## Do not use for

- Server handlers, auth, sessions, or Server Action/Route Handler internals: load `backend-engineering`.
- Endpoint contracts, payload shapes, or error formats: load `api-engineering`.
- UI unit tests, Playwright, or E2E strategy: load `testing-engineering`.
- Authoring `docs/DESIGN.md` prose or README conventions: load `technical-documentation`.
- XSS/CSP audits beyond baseline escaping rules: load `security-engineering`.

## References

Open **1 `stack-*` reference** for the project's UI stack plus **1–3 core references** (max 4 total). If the stack is missing below, flag it in `Docs impact`.

| Read | When |
|---|---|
| [references/stack-react-nextjs.md](references/stack-react-nextjs.md) | React components, hooks, effects, Next.js App Router, Server vs Client Components |
| [references/stack-jinja-html.md](references/stack-jinja-html.md) | Jinja2 templates with Flask/FastAPI, escaping, inheritance, forms, HTMX partials |
| [references/state-and-ui-ux.md](references/state-and-ui-ux.md) | State category choice, Zustand/TanStack Query/URL state, interaction states, tokens, responsive layout |
| [references/accessibility-and-perf.md](references/accessibility-and-perf.md) | Keyboard, focus, ARIA, WCAG 2.2, contrast, LCP/INP/CLS, bundle and loading strategy |

## Standards

- Read `docs/DESIGN.md` and the locked versions in `package.json` / `requirements.txt` first; if a state, token, or breakpoint is missing, raise a follow-up instead of inventing it.
- Use semantic HTML first; add `role`/`aria-*` only where no native element fits, and never remove `outline` without a visible `:focus-visible` replacement.
- Every `<img>` has `alt` (`alt=""` if decorative) plus `width`/`height`; every form control has an associated `<label>`.
- In Next.js App Router, default to Server Components; add `'use client'` only for interactivity, browser APIs, or hooks, and fetch in a Server Component when possible.
- Pick state by category: local `useState`/`useReducer`, server data in TanStack Query or framework caching, shared UI in Zustand/Jotai, shareable filters in the URL. Never copy server data into a client store.
- Server-rendered templates keep autoescaping on; never mark user-derived data `|safe` and never build template source from input.
- Implement all states: default, hover, focus, active, disabled, loading, error, empty. Preserve user input on error.
- Use design tokens from `docs/DESIGN.md` or the token file; no hard-coded colors, spacing, or arbitrary `z-index`.
- Every interactive pattern works with keyboard only and respects `prefers-reduced-motion`.
- Measure before optimizing (field data, then Lighthouse/DevTools); fix the worst Core Web Vital first (numeric thresholds and implementation details: `frontend-engineering/accessibility-and-perf.md`).

## Verification

- [ ] Linter, type-checker, and tests pass with no new failures.
- [ ] Tab, Shift-Tab, Enter, Space, and Escape reach and operate every new interactive element; focus is visible and not hidden by sticky UI.
- [ ] Images have `alt` and dimensions; every control has a label; no unstyled interaction state.
- [ ] No unnecessary `'use client'`, duplicated state, or hard-coded token values; templates contain no `|safe` on user data.
- [ ] Lighthouse or field data checked for LCP, INP, and CLS on affected pages.
- [ ] `Docs impact` notes `docs/DESIGN.md` changes (new tokens or patterns) and any missing `stack-*` reference.

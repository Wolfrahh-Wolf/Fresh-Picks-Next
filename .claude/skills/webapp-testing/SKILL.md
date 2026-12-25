---
name: webapp-testing
description: "Use when verifying local web apps interactively with Playwright: server lifecycle, DOM reconnaissance, screenshots, UI debugging, and browser console logs."
---

# Web App Testing (Playwright Toolkit)

Drives local web applications with Playwright to inspect rendered UI, manage dev-server lifecycle deterministically, capture screenshots, and read browser logs.

## When to use

- Launching a local server, waiting until ready, and verifying UI flows interactively with Playwright.
- Capturing screenshots, inspecting DOM/console errors, or running quick reconnaissance scripts before formal E2E coverage.

## Do not use for

- Full test strategy, TDD, unit/integration suites, or test doubles: load `testing-engineering`.
- Deep root-cause isolation of non-UI defects: load `debugging`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/webapp-testing-guide.md](references/webapp-testing-guide.md) | Decision tree, server-lifecycle helper (`scripts/with_server.py`), reconnaissance-then-action pattern, and screenshot/log capture |

## Standards

- Follow the reconnaissance-then-action and server-lifecycle patterns in `webapp-testing/webapp-testing-guide.md`.
- Always wait for `networkidle` (or explicit readiness) before inspecting dynamic DOM state.
- Cleanly stop every spawned server within the same verification command (`scripts/with_server.py` handles teardown automatically).

## Verification

- [ ] Server started, health-checked, exercised via Playwright, and stopped cleanly.
- [ ] Rendered screenshots and browser console logs inspected for runtime errors.
- [ ] Findings and exact commands recorded in `Evidence`.

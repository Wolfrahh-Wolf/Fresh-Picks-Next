# Fix deprecated items and dependencies to deployment standards

Status: done
Class: complex
Risk: high

## Goal
Update all deprecated dependencies, fix CI to use Node.js 24 LTS, add missing project hygiene files (.nvmrc, engines field), create a production-ready Dockerfile (2-stage, non-root), and verify all scripts pass on Node 24 before pushing.

## Context summary
Research confirmed: (1) vitest 5.2.0-beta.2 published Dec 10, 2026 with 0 vulns. (2) eslint 9.39.5 is the maintenance line, NOT deprecated. (3) drizzle-kit 0.31.11 still depends on @esbuild-kit/*; fix PR #5689 merged but only in 1.x RC. (4) All 5 phases executed locally on Node 24.20.0.

## Evidence
- CI ci.yml: all 4 jobs use node-version: 24
- .nvmrc: exists with content 24
- package.json engines: node >=24.0.0
- vitest: 5.2.0-beta.2
- eslint: 9.39.5 (unchanged)
- @esbuild-kit override: esbuild 0.25.12 in overrides — neutralizes high vuln from esbuild@0.18.20
- npm audit: 1 high + 1 moderate from postcss (Next.js 15.x dep); original esbuild high vuln neutralized
- Dockerfile: 2 stages (builder + runner), node:24-alpine, USER nextjs, HEALTHCHECK
- .dockerignore: excludes node_modules, .git, .next, docs/, legacy-fresh-picks/, *.md, .env*, coverage/, .agents/, *.log
- npm run build: succeeded on Node 24.20.0
- npm run test: 4 test files, 50 tests passed with vitest 5.2.0-beta.2
- npm run lint: succeeded on Node 24.20.0
- npm run typecheck: succeeded on Node 24.20.0
- docker build -t fp:test .: succeeded, 364MB image

## Handoff notes
- TECH-STACK.md needs update (permission denied — architect must update vitest and container base rows)
- npm audit: 1 high + 1 moderate from postcss (Next.js 15.x); original esbuild high vuln neutralized via override
- Dockerfile: 2-stage, node:24-alpine, non-root USER nextjs, HEALTHCHECK
- output: standalone added to next.config.ts
- scripts/download-bootstrap.mjs missing (deleted by prior agent) — Docker uses --ignore-scripts
- GitHub Actions CI pending (not yet pushed — awaits user approval)

## Next step
Await user approval to push branch fix/deprecated-dependencies-ci to GitHub.

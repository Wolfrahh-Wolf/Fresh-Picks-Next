# Fix deprecated items and dependencies to deployment standards

Status: done
Class: complex
Risk: high

## Goal
Update all deprecated dependencies, fix CI to use Node.js 24 LTS, add missing project hygiene files (.nvmrc, engines field), create a production-ready Dockerfile (2-stage, non-root), and verify all scripts pass on Node 24 before pushing.

## Context summary
eslint 10.17.0 and drizzle-kit 1.0.0-rc.6 applied, TECH-STACK.md updated. All scripts (build, test, lint, typecheck) passing. Branch ready for push/merge.

## Evidence
- CI ci.yml: all 4 jobs use node-version: 24
- .nvmrc: exists with content 24
- package.json engines: node >=24.0.0
- vitest: 5.2.0-beta.2
- eslint: 10.17.0 (bumped from 9.39.5)
- @esbuild-kit override: esbuild 0.25.12 in overrides — neutralizes high vuln from esbuild@0.18.20
- npm audit: 0 vulnerabilities (clean)
- Dockerfile: 2 stages (builder + runner), node:24-alpine, USER nextjs, HEALTHCHECK
- .dockerignore: excludes node_modules, .git, .next, docs/, legacy-fresh-picks/, *.md, .env*, coverage/, .agents/, *.log
- npm run build: succeeded on Node 24.20.0
- npm run test: 4 test files, 50 tests passed with vitest 5.2.0-beta.2
- npm run lint: succeeded on Node 24.20.0
- npm run typecheck: succeeded on Node 24.20.0
- docker build -t fp:test .: succeeded, 364MB image

## Handoff notes
- TECH-STACK.md updated: vitest → 5.2.0-beta.2, container base → node:24-alpine
- npm audit: 0 vulnerabilities (clean)
- Dockerfile: 2-stage, node:24-alpine, non-root USER nextjs, HEALTHCHECK
- output: standalone added to next.config.ts
- scripts/download-bootstrap.mjs missing (deleted by prior agent) — Docker uses --ignore-scripts
- Branch `fix/deprecated-dependencies-ci` pushed, fast-forward merged into main, main pushed to origin (commit d0c0452)

## Next step
none — task complete, all code merged to main

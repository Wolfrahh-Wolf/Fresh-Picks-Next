# 0006. Upgrade Next.js 15 → 16 to resolve postcss vulnerabilities

- Status: accepted
- Date: 2026-12-12

## Context

The project runs Next.js 15.5.29 on Node.js 24 LTS. `npm audit` reports:

- **1 high** vulnerability in `postcss` (GHSA-qx2v-qp2m-jg93: XSS via unescaped `</style>` in CSS Stringify output; GHSA-6g55-p6wh-862q: arbitrary file read via attacker-controlled `sourceMappingURL`).
- **1 moderate** vulnerability in `postcss` (same advisory, lower CVSS).

These originate from `next → postcss` in the 15.x transitive dependency chain. Next.js 15.x bundles `postcss 8.4.31`, which is below the patched thresholds (≥8.5.10 moderate, ≥8.5.23 high).

The user approved a full upgrade to Next.js 16.x, which bundles `postcss 8.5.23` — resolving the vulnerabilities natively without requiring an `overrides` pin.

## Decision drivers

- Eliminate all high/critical `npm audit` findings (including the postcss chain).
- Stay on the stable, actively-supported LTS line (Next.js 16 entered Active LTS 2025-10-21).
- No breaking-change code migration required (verified against current source).
- Docker multi-stage build and `output: "standalone"` must continue working.
- Lock to the latest patch (16.5.1, published 2026-12-07) for the most complete fix set.

## Options considered

1. **Upgrade to Next.js 16.5.1 (selected)** — bundles postcss 8.5.23 natively; fixes the vulnerability without overrides; minimal code changes; active LTS.
2. **Stay on Next.js 15.5.29 and use `overrides` to pin postcss ≥ 8.5.23** — temporary workaround; does not address the broader 15.x deprecation timeline; leaves the project on an end-of-life major.
3. **Upgrade to the latest canary (16.6.0)** — not stable; risk of regressions; the user approved "latest stable 16.x".
4. **`npm audit fix --force` (downgrade to 9.3.3)** — explicitly warned against in the Next.js GitHub issues; catastrophic breaking change.

## Decision

Upgrade:

| Package (dev) | Current | Target |
|---|---|---|
| `next` | 15.5.29 | 16.5.1 |
| `eslint-config-next` | 15.5.29 | 16.5.1 |
| `@next/eslint-plugin-next` | (bundled via 15.5.29) | (bundled via 16.5.1) |

- `eslint` stays at 9.39.5: `eslint-config-next@16.5.1` supports ESLint 9+. The project uses flat config with `@next/eslint-plugin-next` directly, not `eslint-config-next` as a config spread (see `eslint.config.mjs`), so ESLint version is decoupled from the Next.js major.
- `react` / `react-dom` stay at 19.3.0: peer dep range `^18.2.0 || ^19.0.0` — fully compatible.
- `@types/react` / `@types/react-dom` / `@types/node` stay at current versions — compatible with React 19 + Next.js 16.
- `drizzle-*`, `vitest`, `playwright`, `bcrypt` stay at current versions — no peer dep changes.

## Breaking changes assessed

| Breaking change | Applies? | Evidence |
|---|---|---|
| Synchronous `params`/`searchParams` fully removed (app/page, layout, route) | No | `grep props.params / props.searchParams / await props` found zero matches across `src/` |
| Synchronous `cookies()`, `headers()`, `draftMode()` fully removed | No | grep found zero matches across `src/` |
| `experimental.dynamicIO` flag removed | No | grep found zero `experimental.` entries in `next.config.ts` |
| `sitemap` `id` parameter now a promise | No | No sitemap files found in repo |
| `images.qualities` default changed to 75 | No | Project does not use `next/image` quality prop |
| `next lint` removed (use ESLint CLI) | No | Project already uses ESLint CLI; flat config in `eslint.config.mjs` |
| `eslint` key in `next.config` no longer supported | No | No `eslint` key in `next.config.ts` |

**Net result: zero code changes required in `src/` for the upgrade.**

## Consequences

- Positive: postcss vulnerabilities eliminated natively (no overrides needed).
- Positive: Node 24 meets the >=20.9.0 minimum with margin.
- Positive: Active LTS line receives security patches.
- Neutral: `@next/eslint-plugin-next` version bumps to 16.5.1 (comes bundled with Next.js).
- Neutral: `eslint-config-next` version bumps to 16.5.1 (kept in devDependencies for consistency, not used as config spread).
- Risk: Next.js 16 ships a new Turbopack build path — the Webpack build (`next build`) is unaffected.
- Follow-up: after upgrade, verify `npm audit` is clean and run `docker build` end-to-end.

## Verification

- `npm audit` reports zero high/critical vulnerabilities.
- `npm run build` succeeds (standalone output).
- `npm run lint` succeeds.
- `npm run typecheck` succeeds.
- `npm test` succeeds (vitest).
- `docker build -t fp:test .` succeeds.
- `GET /api/health` returns 200 in the container.

## Revisit trigger

- If `npm audit` reports new high/critical findings from a Next.js transitive dep after upgrade → escalate to security review.
- If Node.js 24 compatibility issues surface in the runner stage → re-evaluate base image.


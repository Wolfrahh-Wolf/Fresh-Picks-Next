---
name: api-engineering
description: "Use when designing, documenting, reviewing, or securing API contracts: REST resources, RFC 9457 errors, Idempotency-Key, pagination, OpenAPI specs, versioning, GraphQL schemas/DataLoaders, or rate limiting."
---

# API Engineering

Produces consistent, evolvable API contracts: resource modelling, error shapes, versioning, traffic controls, and GraphQL schema discipline.

## When to use

- Designing or reviewing REST resources, GraphQL types, pagination, error formats, or idempotency.
- Writing or updating `docs/API-CONTRACTS.md` or an OpenAPI document.
- Classifying a change as breaking or non-breaking; deprecating or retiring endpoints and fields.
- Adding rate limits, quotas, or `429` handling to any endpoint.

## Do not use for

- Handlers, middleware, caching, pooling, or framework wiring: load `backend-engineering`.
- Schema, query, index, or migration design behind the API: load `database-engineering`.
- Auth design, attack testing, or vulnerability audits: load `security-engineering`.
- Human-facing guides, README, or CHANGELOG prose: load `technical-documentation`.

## References

Open only what the task needs (1–2 refs typical, max 4). No `stack-*` ref applies; flag a missing GraphQL server or API-gateway stack in `Docs impact`.

| Read | When |
|---|---|
| [references/rest-and-contracts.md](references/rest-and-contracts.md) | REST resources, methods, status codes, pagination, idempotency, error format, boundary validation, contract-first flow, Pact |
| [references/openapi-and-versioning.md](references/openapi-and-versioning.md) | Authoring or linting an OpenAPI document, codegen, breaking-change triage, version strategy, `Deprecation`/`Sunset` |
| [references/graphql.md](references/graphql.md) | GraphQL schema, resolvers, N+1, connections, error model, cost limits, schema evolution |
| [references/rate-limiting.md](references/rate-limiting.md) | Limit algorithm, partition keys, rate-limit headers, Redis counters, client backoff |

## Standards

- Contract first: `docs/API-CONTRACTS.md` (architect-owned) and the OpenAPI document must agree before implementation; code that disagrees with the contract is a bug to report, never silently "fix" in the contract.
- URIs are lowercase, hyphenated plural nouns with at most one nesting level; no verbs in paths; method semantics follow RFC 9110.
- Non-idempotent `POST` that must not duplicate (payments, orders) accepts `Idempotency-Key`.
- Use distinct, correct codes: `201` + `Location`, `400` malformed, `422` semantically invalid, `401` unauthenticated, `403` forbidden, `404` hidden/missing, `409` conflict, `429` + `Retry-After`.
- Every error is `application/problem+json` (RFC 9457) with `type`, `title`, `status`, `detail`; never stack traces, SQL, or internal hosts.
- Every collection is bounded: server-side default and max page size; cursor pagination for growing data.
- Validate inbound data against allow-listed schemas; reject unknown fields and report all field errors in one response.
- Default to additive-only change; renames, removals, type changes, and optional→required are breaking and need a new version or phased migration with deprecation signals.
- GraphQL lists use Relay connections, per-request DataLoaders, and enforced depth + cost limits.
- Apply rate limits before any DB or downstream call; key by API key or user, not client-supplied values.
- Lint the OpenAPI document in CI (`spectral lint`, zero errors); give every operation a unique `operationId`; reuse via `components/`.
- Pin the OpenAPI version to what the project's toolchain supports; do not bump to a newer minor without checking linters and generators.

## Verification

- [ ] `spectral lint <openapi-file>` exits 0 and the document matches `docs/API-CONTRACTS.md`.
- [ ] A malformed and an unknown-field request each return `application/problem+json` with the right `400`/`422`.
- [ ] Every collection endpoint enforces a max page size; cursor continuity holds across pages.
- [ ] Each breaking-change candidate is classified, and retired surfaces carry deprecation signals one release ahead.
- [ ] A forced `429` shows `Retry-After` and the project's chosen rate-limit headers.
- [ ] `Docs impact` names `docs/API-CONTRACTS.md`, `CHANGELOG.md`, and any missing stack coverage.

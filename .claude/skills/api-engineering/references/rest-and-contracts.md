# REST & Contracts

Delta rules for REST resource design, status/error semantics, pagination, idempotency, boundary validation, and the contract-first workflow (RFC 9110, RFC 9457; Zod 4 / Pydantic 2 examples, `package.json` wins).

## Rules & Decisions

### Resources and methods
- Plural, hyphenated nouns; nest one level for owned children (`/orders/{id}/lines`). If a child has an independent lifecycle, flatten: `/order-lines?orderId=`.
- Non-CRUD actions: model as a sub-resource noun (`POST /orders/{id}/cancellation`) rather than a verb path.
- `PUT` replaces the whole resource; `PATCH` is idempotent only if defined as field-replace (never "append"). Prefer JSON Merge Patch (RFC 7396) for simple cases; document array semantics (arrays are replaced wholesale).
- Use `202` + a status resource (`Location` to poll) for async work; never hold a request open beyond the gateway timeout.

### Status code decisions
| Situation | Code | Trap |
|---|---|---|
| Unparseable JSON, bad header, wrong content type | `400` / `415` | Do not use `422` for syntax errors |
| Parsed but fails schema or business validation | `422` | Pick `400` *or* `422` for validation once, project-wide, and document it |
| Missing/invalid credentials | `401` | Add `WWW-Authenticate` |
| Authenticated, not allowed | `403` (or `404` if existence is confidential) | Never leak hidden resource names |
| Optimistic-lock or duplicate-key conflict | `409` (`412` with `If-Match`) | Prefer `ETag` + `If-Match` for concurrent updates |
| Same `Idempotency-Key`, different payload | `422` (or `409`; be consistent) | Compare a payload hash, not just the key |
| Throttled / overloaded | `429` / `503` + `Retry-After` | Retry only these two classes automatically |

### Pagination and filtering
- Default to **cursor pagination** (opaque, signed or encoded cursor over a unique, indexed sort key such as `(created_at, id)`); offset only for small, stable sets.
- Always enforce a server default (20) and max (100); reject over-max with `400` or clamp and document which.
- Return `nextCursor` (null at end) in the body or a `Link: rel="next"` header; do not return `total` on large tables (full count is a scan) unless explicitly requested.
- Reject unknown query parameters with `400`; sort syntax `sort=createdAt:desc,id:asc` must always end with a unique tiebreaker.
- Never accept raw expressions (SQL/regex/JS) in filter parameters; allow-list field names and operators.

### Error format (RFC 9457)
- `Content-Type: application/problem+json`; `type` is a stable URI (use `about:blank` only if none exists), `title` does not vary per occurrence, `detail` does.
- Extensions are allowed and encouraged: `errors[]` with `path` (JSON Pointer, e.g. `/customer/email`), `code`, `message`; plus `traceId`.
- Report **all** field errors in one response; map library errors (`ZodError`, Pydantic `ValidationError`) at the route boundary so raw internals never reach the global handler.

### Boundary validation
- Allow-list schemas: `.strict()` (Zod) / `extra="forbid"` (Pydantic) / `unevaluatedProperties: false` (JSON Schema). Reject unknown fields; do not silently strip them.
- Coerce only at the HTTP boundary and explicitly (`z.coerce.number().int()` for query strings); never coerce `""` to `null`/`0`, truncate over-length strings, or accept `NaN`/`Infinity`.
- Validate headers used as inputs (`Idempotency-Key` format and length) and webhook/queue payloads the same way.
- Do not validate responses at runtime; enforce response shape through contract tests.

### Concurrency and caching
- Return a strong `ETag` on mutable resources; require `If-Match` on `PUT`/`PATCH`/`DELETE` and answer `412` on mismatch (`428` if the header is required but absent). This replaces ad hoc `version` fields in request bodies.
- Authenticated or user-scoped `GET` responses: HTTP cache headers (`Cache-Control`, `Vary`) per `backend-engineering/references/caching-and-performance.md`.
- Timestamps are RFC 3339 UTC strings; money is integer minor units plus a currency code, never a float.
- Expose opaque string IDs even when the DB uses integers, so storage can change without a version bump.

### Contract-first workflow
1. Architect drafts resources, schemas, error codes in `docs/API-CONTRACTS.md` and the matching OpenAPI document; consumers review before implementation merges.
2. Consumers write Pact tests asserting **types and structure**, never literal values; consumers must ignore unknown response fields (tolerant reader).
3. Provider CI runs Pact verification on every PR and gates merge (`can-i-deploy` if a broker exists).
4. A flaw found during implementation goes back to the architect; breaking fixes need user awareness.

## Patterns & Pitfalls

```ts
// Bad: silently strips unknown keys, 200 on error, leaks internals
const body = Schema.parse(req.body);            // throws ZodError -> global handler -> stack trace
res.status(200).json({ error: err.message });

// Good: strict schema, all issues mapped to problem+json at the boundary
const r = CreateOrder.strict().safeParse(req.body);
if (!r.success) {
  return res.status(422).type('application/problem+json').json({
    type: 'https://api.example.com/problems/validation-error',
    title: 'Validation failed', status: 422,
    errors: r.error.issues.map(i => ({ path: '/' + i.path.join('/'), message: i.message })),
  });
}
```

| Pitfall | Effect | Fix |
|---|---|---|
| `OFFSET` pagination on large or live tables | Slow deep pages; duplicates/skips under inserts | Keyset cursor on `(sort_col, id)` |
| Idempotency key stored without payload hash | Different request replayed as the first | Store `(key, requestHash, response)`; mismatch → `422`/`409` |
| Idempotency record written after side effect | Crash between = duplicate charge | Reserve the key atomically (unique insert) *before* the side effect |
| `201` without `Location` | Clients re-fetch or parse bodies | Always set `Location` |
| Pact asserting exact strings | Brittle tests on copy changes | Use `like()`/`eachLike()` matchers |
| Adding a required response field "because additive" | Strict consumers (generated clients) break | Add as optional/nullable first |

## Checks

- [ ] Each endpoint has a documented status-code table and a problem+json example in `docs/API-CONTRACTS.md`.
- [ ] Idempotent `POST` paths are tested with replay, concurrent replay, and payload-mismatch cases.
- [ ] Pagination tests cover last page, empty page, over-max `limit`, and inserts between pages.
- [ ] Pact consumer tests exist per consumer and provider verification blocks merge.

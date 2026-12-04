# OpenAPI & Versioning

Delta rules for OpenAPI 3.1.x/3.2 documents, linting and codegen, breaking-change triage, versioning strategy, and deprecation signalling (RFC 8594 `Sunset`, RFC 9745 `Deprecation`; project toolchain version wins).

## Rules & Decisions

### Which OpenAPI version
| Situation | Declare | Why |
|---|---|---|
| Default, tooling unknown | `3.1.1` (or patch `3.1.2`) | Widest linter/generator support; full JSON Schema 2020-12 |
| Need `QUERY` method, streaming media types, hierarchical tags | `3.2.0` (released Sep 2025) | First-class in 3.2; check every tool in the chain first |
| Legacy generators stuck on 3.0 | `3.0.3` | Then `nullable: true` and boolean `exclusiveMinimum` apply |

- Never declare a version older than the features used; never bump the minor without confirming Spectral, the codegen tool, and the docs renderer all accept it (verify via `context7`).
- Keep `openapi:` and the toolchain pinned in the repo; one document is the machine-readable twin of `docs/API-CONTRACTS.md`.

### 3.1+ schema traps
- Nullable is `type: [string, "null"]`; `nullable: true` is a 3.0 keyword and is ignored or flagged.
- `exclusiveMinimum`/`exclusiveMaximum` take numbers, not booleans.
- `$ref` may have sibling `description`/`summary` in 3.1; disable Spectral's `no-$ref-siblings` accordingly.
- Close objects with `unevaluatedProperties: false` (not `additionalProperties: false`) when using `allOf`/`$ref` composition, otherwise composed properties are rejected.
- `discriminator.propertyName` must be `required` in every `oneOf` branch; give each branch `const` for the tag.
- Prefer keyed `examples` over singular `example`; use placeholder values only (`api.example.com`, `<API_TOKEN>`).

### Document hygiene
- Unique, stable `operationId` on every operation (codegen function names; renaming it is a breaking change for generated clients).
- Shared things live in `components/` (schemas, parameters, error responses, headers, securitySchemes); one `ProblemDetails` schema backs all error responses with `application/problem+json`.
- Declare `security` globally and override per operation; public endpoints get `security: []` explicitly.
- Declare `Retry-After`, rate-limit headers, and `Location` as response headers in `components/headers`.

### Codegen and linting
| Need | Use | Trap |
|---|---|---|
| Lint | `spectral lint` with `spectral:oas` extended | Warnings rot; promote to errors gradually |
| TS types/clients | `openapi-typescript` | Regenerate in CI; never hand-edit output |
| Multi-language SDKs | `openapi-generator` v7+ | Older versions mis-handle 3.1 nullable/`type` arrays |
| Large API source of truth | TypeSpec emitting OpenAPI | Commit emitted spec; diff it in review |

### Breaking-change triage
| Change | Class |
|---|---|
| Add optional response field, optional query param, new endpoint, enum value on a *request* | Non-breaking |
| Relax a request constraint (optional field, larger max) | Non-breaking |
| Remove/rename field, path, param, `operationId`-bound behavior | Breaking |
| Change type, optional→required (request), `String`→non-null | Breaking |
| Remove or add an enum value on a **response** field that clients switch on | Breaking (treat additions as breaking unless the contract says clients must tolerate unknown values) |
| Change pagination shape, auth scheme, success status code | Breaking |

- Run an automated spec diff (`oasdiff` or equivalent) in CI against the last released document; a failing diff needs an explicit version bump or approved migration.

### Version strategy
- One strategy per API, recorded in `docs/API-CONTRACTS.md`: URL (`/v1`) for public/partner APIs; date or integer header for internal/platform APIs; media-type versioning only with a stated reason.
- Version at the API surface, not per endpoint; bump major only for breaking change.

### Deprecation and sunset signalling
- `Deprecation` is a Structured Field **Date**, not an HTTP-date: `Deprecation: @1767225600` (epoch seconds, RFC 9745). `Deprecation: true` and HTTP-date forms are pre-RFC drafts; do not emit them.
- `Sunset` still uses an HTTP-date (RFC 8594) and must not be earlier than the `Deprecation` instant.
- Send `Link: <docs-url>; rel="deprecation"` and `Link: <new-url>; rel="successor-version"` on every response from the deprecated resource; mark the operation `deprecated: true` in OpenAPI.
- Minimum runway (record in the contract): public 12 months, partner 6 months, internal 4 weeks. After sunset return `410` with a problem+json pointing to the replacement.
- Ship at least one release carrying the headers before removal; track every item in the contract's deprecation log.

## Patterns & Pitfalls

```yaml
# Bad: 3.0 idiom in a 3.1 document; closes the wrong way for composition
openapi: 3.1.1
components:
  schemas:
    Order:
      allOf: [{ $ref: '#/components/schemas/Base' }]
      properties: { note: { type: string, nullable: true } }
      additionalProperties: false      # rejects Base's properties
# Good
    Order:
      allOf: [{ $ref: '#/components/schemas/Base' }]
      properties: { note: { type: [string, "null"] } }
      unevaluatedProperties: false
```

| Pitfall | Effect | Fix |
|---|---|---|
| Missing `operationId` or renamed casually | Generated SDK method names change | Set once; treat as public API |
| Hand-edited generated client | Overwritten on next regeneration | Fix the spec or a template |
| Same-day `Deprecation` and `Sunset` | No migration window | Compute `Sunset` from the runway table |
| Deprecating a field but not marking the schema `deprecated: true` | Docs and SDKs give no warning | Set it on the property and on the operation |

## Checks

- [ ] Declared `openapi` version is supported by the lint, codegen, and docs tools in the repo.
- [ ] `spectral lint` and the spec-diff job pass in CI; no `nullable:` in 3.1+ documents.
- [ ] Deprecated surfaces emit `Deprecation` (Date), `Sunset`, and both `Link` relations, and appear in the contract log.
- [ ] Verify Spectral/openapi-typescript/generator flags against the locked versions via `context7`.

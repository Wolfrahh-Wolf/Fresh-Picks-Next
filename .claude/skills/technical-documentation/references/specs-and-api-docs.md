# Specification and API Documentation

Rules for `docs/ARCHITECTURE.md`, `docs/DB.md`, `docs/DESIGN.md`, `docs/API-CONTRACTS.md`, API guides and examples, and Mermaid diagrams in GitHub-flavored Markdown.

## Rules & Decisions

### Page types (Diátaxis)
| Type | Reader need | Write as | Leave out |
|---|---|---|---|
| Tutorial | Learn by doing | One path, visible result per step | Options, background |
| How-to | Finish one real job | Steps toward one goal, titled "How to ..." | Teaching, exhaustive options |
| Reference | Look up facts | Neutral, complete, mirrors the system | Instructions, opinion |
| Explanation | Understand why | Context, rejected alternatives, trade-offs | Steps, fact tables |

- Component tables, schema lists, token names, and contract entries are reference; "why this design" is explanation in its own section. Split a page that mixes types and link the pieces.

### Specification principles
- Derive from the source: components from directory layout and entry points, dependencies from manifest and lockfile, topology from container and pipeline files, schema from migrations or models, screens from routes.
- Quality attributes are a number plus a condition, or **open**. Mark unbuilt design `Planned (task: <slug>)`; remove the mark only when built and verified.
- A new colleague should read `ARCHITECTURE.md` in about fifteen minutes; past a screen of tables, summarize and link. Name systems by role, not private hostname.
- If a template section does not apply, write one line saying why instead of deleting the heading.

| File | Section rules |
|---|---|
| `ARCHITECTURE.md` | Component table (name, responsibility, data owned, talks to) mirrors code names; two to four key flows as sequence diagrams each with a failure path; dependency table includes behavior when unavailable; deployment shows topology only (release steps belong to `devops-deployment`) |
| `DB.md` | Engine and version with where it is set; ER diagram; every table and constraint in the schema source appears and nothing extra; each index paired with the query it serves; every migration lists forward and rollback ("redeploy old version" is not a rollback); sensitive data lists column names and categories, never values |
| `DESIGN.md` | Three to six principles with reasons; flows as flowcharts with failure exits; screens-by-states table including loading, empty, error, success, permission-denied; tokens by role with values linked to the token file; breakpoints with source; accessibility target stated as yes/no checks |

- Schema design and index choice go to `database-engineering`; UI technique to `frontend-engineering`; threat analysis to `security-engineering`.

### Syncing a spec with what was built
1. Find each touched component, table, endpoint, or screen in the doc by searching its name.
2. Doc stale and the change followed the plan: update it and drop `Planned`.
3. Code departs from an approved design: do not rewrite the design to hide it; report file, section, and difference and ask.
4. Doc missing what the change introduced: add it in the right section and request a decision record if the choice is costly to reverse.

### API documentation ownership
- `docs/API-CONTRACTS.md` states intent and is owned by the architect; guides, README endpoint list, and examples are written by the implementer from the working endpoint. Neither edits the other's file; name the endpoint and difference for the owner. Order: contract first, build to it, write guides from the running endpoint, then confirm all three agree.
- Contract design and OpenAPI authoring belong to `api-engineering`. If an OpenAPI or GraphQL schema exists, it is the machine-readable source: link it, do not copy it, and never hand-edit generated output.

### Reference entry fields (same order for every endpoint)
| Field | Must state |
|---|---|
| Purpose | One sentence |
| Auth and permissions | Required credential, scope, or role; "none" if public |
| Request | Method, path, parameters, headers, body fields with type, required or optional, constraints, defaults |
| Success response | Status, body fields with type and meaning, meaningful headers |
| Errors | Every status the code can return, body shape, cause, whether retryable |
| Compatibility notes | Since version, deprecation state, behavior clients must not rely on |

- Find real responses by reading the handler and middleware, not by guessing; include validation, auth, rate-limit, and server errors. "string" alone is incomplete: add length, format, or allowed values. One name per thing (`userId` in code is `userId` in docs).
- Write conventions once at the top: base path, versioning, auth, content types, error format, pagination (parameters, default and max size, ordering, end signal), rate limits (limit, scope, exceeded response), idempotency, time and money formats. Entries state only differences.
- Events and webhooks use the same fields plus trigger, payload, delivery and retry behavior, and an example payload.
- Deprecations: Compatibility notes say since when, replacement, and removal version. A client-breaking change is marked breaking in the contract and the changelog.

### Examples that run
- Show the complete request (method, URL, required headers, body, content type) and the full response with status line; copy field names from a local or test run and replace values with placeholders.
- One success plus the failure a client hits first (usually auth). Tag every fenced block with a language. Re-run when responses change; otherwise label `not run` with the reason. Check CLI flags against the tool's docs before showing them.

### Mermaid diagrams
| Need | Type |
|---|---|
| Context, containers, components | `flowchart` with `subgraph` (C4 keywords have weak layout and gaps) |
| Request or event over time | `sequenceDiagram` with the main failure branch |
| Data model | `erDiagram` mirroring `DB.md` |
| User flow | `flowchart` with decision diamonds |

- One question per diagram, about twelve nodes maximum; label every edge with protocol, data, or action; use code names.
- Under each diagram write one to three sentences of text; never commit an image as the only copy.
- Quote labels with special characters (`id1["Orders (read-only)"]`). A lowercase `end` in a flowchart label breaks it; capitalize or quote. Put a space before node names starting with `o` or `x` after `---`. Comments use `%%` on their own line.
- Syntax is version-gated; preview on the host that will render it (or `mmdc` from `@mermaid-js/mermaid-cli` into a scratch file outside `docs/`). Static site generators need a Mermaid check.

## Patterns & Pitfalls

```markdown
Bad:  ### POST /login
      Send email and password. Returns a token. May fail.
Good: ### `POST /api/auth/login`
      - Auth: none (public); 5 attempts per IP per minute.
      - Request: `application/json`; `email` (string, required, <=254 chars), `password` (string, required, 1-128).
      - Success: `200`; `token` (string), `expiresIn` (integer, 900).
      - Errors: `401` unknown email or wrong password (not distinguished); `422` malformed input; `429` rate limited.
```

| Pitfall | Fix |
|---|---|
| Explanation leaks into reference tables | Move the reasons to their own section |
| Contract silently edited to match code | Report drift and ask which is right |
| Diagram image committed without source | Keep the Mermaid text |

## Checks

- [ ] Every table, endpoint, and component in the doc exists in code, and every touched one is documented.
- [ ] Each contract entry has all six fields and every real status code; conventions appear once.
- [ ] Examples were run against local or test data (or labelled `not run`); diagrams render and carry text.

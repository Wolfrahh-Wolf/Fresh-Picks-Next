# GraphQL

Delta rules for GraphQL schema design, resolvers, N+1, connections, error model, cost control, and schema evolution (graphql-js, Apollo Server 4+, DataLoader; `package.json` wins).

## Rules & Decisions

### Schema design
- Model the domain graph, not tables. Mutations take one `input` object and return a payload type (`CreateOrderPayload { order, userErrors }`) so you can add fields later without breaking clients.
- Names: queries are nouns, mutations verb-object (`cancelOrder`), subscriptions past-tense events. Fields camelCase, types PascalCase.
- Nullability: non-null (`!`) only where failure of that field should null the **parent**. Fields backed by flaky downstreams are nullable so partial `data` survives.
- IDs are opaque global IDs (`base64("Order:123")`), never raw DB keys; implement a `node(id: ID!)` lookup if clients use Relay.
- Prefer enums and custom scalars (`DateTime`) over strings; document custom scalars' wire format.

### Where HTTP status applies
| Condition | HTTP | Body |
|---|---|---|
| Resolver/field error, partial success | `200` | `data` + `errors[]` |
| Whole request invalid (parse/validation failure) | `400` | `errors[]` (no `data`) |
| Unauthenticated at transport | `401` | Handle before execution |
| Server crash | `500` | Generic error |

- `errors[].extensions.code` is the machine contract (`UNAUTHENTICATED`, `FORBIDDEN`, `BAD_USER_INPUT`, `NOT_FOUND`, `INTERNAL`); `message` is human text, never stack traces or SQL. Mask unexpected errors in production.
- Expected business failures (validation, "email taken") belong in the mutation payload (`userErrors`), not top-level `errors`.
- Serving `application/graphql-response+json` clients: the newer GraphQL-over-HTTP spec uses `400` for invalid requests; with legacy `application/json` clients `200` is the compatibility default (unverified for your server version).

### Resolvers and N+1
- Any resolver on a list-element field that touches I/O must go through a DataLoader; no per-row queries.
- Create loaders **per request** in the context factory; module-level loaders cache across users and leak data.
- Batch function contract: returns an array of the same length and order as `keys`; missing keys map to `null` or an `Error`, not omission. Use `WHERE id = ANY($1)` / `IN`, then re-map.
- Authorization lives in the resolver/domain layer, **per field and per object**, not only at the root query; a loaded object reached via a different path is still protected.
- DataLoader dedupes by key identity: object keys need a `cacheKeyFn`.

### Pagination
- Every growing list is a Relay connection (`edges { cursor node }`, `pageInfo`); implement `first`/`after` at minimum.
- Enforce server default and max on `first`/`last` (e.g. 20 / 100); cursors are opaque and keyset-based, never raw offsets.
- Cost of a connection is `first × child cost`; compute it before execution.

### Abuse control (all public endpoints)
| Control | Default | Note |
|---|---|---|
| Depth limit | 7–10 | Reject before execution |
| Cost/complexity budget | ~1000 units, scalars 1, connections `first × child` | `graphql-query-complexity` or server-native |
| Persisted queries (allow-list) | On for first-party clients in prod | APQ alone is a bandwidth optimization, not a security control |
| Introspection | Off in production for non-public APIs | Does not replace authz |
| Batched operations / aliases | Count each alias toward cost; cap batch size | Alias overloading bypasses naive per-request rate limits |
| Request size & timeout | Set explicitly | Pair with `rate-limiting.md` using cost as the token weight |

### Schema evolution
- Additive by default. Mark removals with `@deprecated(reason: "Use X")` and keep them through the runway (see `openapi-and-versioning.md` for runway lengths).
- Breaking: removing fields/types/enum values, `String`→`String!` on output is safe but on **input** is breaking; new required arguments or required input fields are breaking; changing output nullability from non-null to nullable is breaking for typed clients.
- Run a schema diff (`graphql-inspector diff`) against the deployed schema in CI; use operation usage data (if available) before deleting deprecated fields.

## Patterns & Pitfalls

```ts
// Bad: N+1 and shared cache across requests
const userLoader = new DataLoader(ids => db.users.findMany({ where: { id: { in: ids } } })); // module scope, wrong order
Order: { user: (o) => db.users.findUnique({ where: { id: o.userId } }) }                      // per-row query

// Good: per-request loader, order-preserving, authz-aware
export const createLoaders = (db, viewer) => ({
  userById: new DataLoader<string, User | null>(async (ids) => {
    const rows = await db.users.findMany({ where: { id: { in: [...ids] } } });
    const byId = new Map(rows.map(r => [r.id, r]));
    return ids.map(id => byId.get(id) ?? null);
  }),
});
// context: ({ req }) => ({ viewer: authenticate(req), loaders: createLoaders(db, viewer) })
```

| Pitfall | Effect | Fix |
|---|---|---|
| Auth only on root fields | Data reachable through nested paths | Check access in field/object resolvers or a directive applied to the type |
| Returning `[Order!]!` unbounded | Memory blowup | Connection with max `first` |
| Over-using non-null on remote-backed fields | One failure nulls the whole parent chain | Nullable for fallible fields |
| Throwing for expected failures | Clients parse error strings | Return `userErrors` in payload |
| Relying on depth limit alone | Wide, aliased queries still expensive | Add cost analysis and alias/batch caps |
| Allowing `@deprecated` removal without usage data | Silent client breakage | Check field usage metrics, then remove |

## Checks

- [ ] No resolver performs I/O per list element; loaders are per-request and order-preserving.
- [ ] Every list is a bounded connection; depth, cost, alias/batch caps and timeouts are enforced pre-execution.
- [ ] Errors carry `extensions.code`; production masks internals; expected failures use payload `userErrors`.
- [ ] CI runs a schema diff and the contract (SDL) matches `docs/API-CONTRACTS.md`.
- [ ] Verify Apollo/graphql-js/DataLoader option names against locked versions via `context7`.

# Auth, API, and Data Security Audit

Audit checks for authentication, authorization, API risks, input sinks, and data protection (OWASP Top 10:2025 A01/A04/A05/A07/A09, API Top 10:2023, ASVS 5.0.0). Implementation is owned by `backend-engineering`; contract and rate-limit design by `api-engineering`.

## Rules & Decisions

### Authentication
| Area | Expect | Report when |
|---|---|---|
| Password hash | Argon2id (`m>=65536, t>=3, p>=4`); scrypt `N=2^17,r=8,p=1`; bcrypt cost ≥12 + 72-byte bound; PBKDF2-SHA256 ≥600k (FIPS only). Baseline from `backend-engineering` (`auth-and-authorization.md`). | Fast digest, reversible encryption, fixed salt, cost not stored per hash, no rehash on login |
| Pepper | Stored in secrets store/HSM, in addition to a slow hash | Pepper replaces slow hash, or sits in the DB |
| Throttling | Per account + per source on login/reset/MFA; progressive delay | Permanent lockout (DoS on users) or no throttle |
| MFA | Enforced for privileged roles; passkeys/WebAuthn > TOTP > SMS | Any path skips it: reset, remember-device, legacy route, API token, support override |
| Session | ≥128-bit CSPRNG id, no data inside, regenerated on login/privilege change, idle + absolute timeout enforced server-side, server invalidation on logout | Id in URL, `localStorage` tokens, old id valid after login |
| Cookie | `Secure; HttpOnly; SameSite`, `__Host-` prefix, no `Domain` | Missing flags or broad scope |
| JWT/OIDC | Fixed algorithm list, `iss`/`aud`/`exp`/`nbf` checked, short access + rotated refresh, PKCE `S256`, `state` + `nonce`, exact redirect URI | Algorithm from header, no audience check, implicit flow, auto-link on unverified email |
| Recovery | Same response and timing for unknown accounts; ≥128-bit single-use hashed token; sessions revoked on reset | Enumeration, raw token stored, MFA bypass |

### Authorization (build the matrix first)
- Rows: every route, resolver, consumer, job, admin tool. Columns: anonymous, owner, other user same tenant, other tenant, admin, service account. Expected results come from `docs/API-CONTRACTS.md` or requirements; if unwritten, raise an open question; never infer from code.
- A cell with no server-side decision point is a finding. Pay most attention to authenticated-but-should-deny cells.
- Both function-level and object-level checks are required; tenant/owner come from the verified session, never the request. Policy runs centrally, before side effects, deny by default, fail closed.
- Tenancy: scope every tenant query (one mechanism: repository, ORM scope, or RLS); put tenant in cache keys, queue names, storage paths, websocket rooms; audit admin/report/migration paths as separate entry points.
- Jobs run with the creating request's identity or a narrow service identity; cached responses are keyed by authorization context.
- PostgreSQL RLS: owners, superusers, and `BYPASSRLS` roles ignore policies unless `FORCE` (mechanics: `database-engineering`/`stack-postgres.md`).

### API Top 10:2023 audit rows
| Risk | Check |
|---|---|
| API1 BOLA | Every id (path, body, batch, nested) checked against the caller; UUIDs are not a control |
| API5 BFLA | Each verb/version/alias/GraphQL mutation has the same role check; new routes deny by default |
| API3 Property level | No whole-body binding; per-operation input allowlist, reject unknown fields; explicit per-role output schema |
| API4 Resources | Body/array/depth limits, max page size, timeouts, per-caller concurrency, caps on paid third-party actions; name the exhausted resource and caller |
| API6 Business flows | Abuse limits on sign-up, purchase, reset, referral; else a threat-model entry |
| API9 Inventory | Deployed routes equal documented; no shadow or zombie versions, reachable staging/debug hosts |
| API10 Consumption | Third-party responses schema- and size-validated, TLS on, redirects capped, fail closed |
| GraphQL | Field-level authz in resolvers; depth/cost/alias limits; introspection off in production |

### Input sinks and data protection
- Trace every source to every sink; the sink-specific control decides (bound parameters with allowlisted identifiers, argument arrays, output encoding per context, path containment, SSRF allowlist + public-address check on the resolved IP with redirects off). ORM raw helpers and interpolated `ORDER BY`/column names are injection points.

| Sink | Expected control | Report when |
|---|---|---|
| SQL / NoSQL | Bound parameters; typed filters so `$ne`-style operators cannot arrive from input | Concatenation, request body passed as a filter |
| OS command | No shell, fixed executable, argument array | Shell string built from input, `shell=True` with input |
| HTML/JS | Framework auto-escaping; audit `dangerouslySetInnerHTML`, `v-html`, `\|safe`, `innerHTML` | Raw render of user text without an allowlist sanitiser and CSP |
| File path / upload | Resolve then confirm under base; generated stored name; size limit before buffering; content sniffing; `nosniff` | Client name or type trusted; guessable download ids |
| Outbound URL | Exact scheme/host/port allowlist; connect to the checked address; short timeouts | Re-resolution after check, redirects followed, raw fetched error returned |
| XML / deserialisation | External entities off; plain data formats with schema | Default parser settings that expand entities, arbitrary-type deserialisers |
| Redirect | Allowlist or server-built relative path | User-supplied target |

- Classify data (Public/Internal/Confidential/Restricted) and list every copy: backups, logs, caches, indexes, exports, third parties.
- TLS with validation on for every Confidential/Restricted hop; flag `rejectUnauthorized: false`, `verify=False`, `InsecureSkipVerify`, `NODE_TLS_REJECT_UNAUTHORIZED=0` outside a documented fixture. TLS ≥1.2 `(unverified; confirm baseline)`.
- Authenticated encryption from vetted libraries; keys apart from data; hashed low-entropy identifiers (phone, national id) are guessable: use keyed hash or encryption.
- Log auth events, access-control failures, admin changes, high-value actions with actor, object, outcome. Never log credentials, tokens, session ids, full bodies; redact in the logger; neutralise newlines.
- App DB role is not owner/superuser; migrations use a separate role; per-service credentials; DB ports not public.

## Patterns & Pitfalls

```js
// Bad: role-only check, id from client -> any member reads any invoice; body bound whole
const inv = await db.invoice.findUnique({ where: { id } });
await db.user.update({ where: { id: user.id }, data: req.body });

// Good: owner/tenant in the query (foreign id behaves like missing); writable-field allowlist
const inv = await db.invoice.findFirst({ where: { id, tenantId: req.auth.tenantId, ownerId: req.auth.userId } });
if (!inv) return res.sendStatus(404);
const { displayName, locale } = req.body;
await db.user.update({ where: { id: user.id }, data: { displayName, locale } });
```

| Pitfall | Effect | Fix |
|---|---|---|
| Auditing only the documented API | Shadow/old versions stay exposed | Diff deployed routes against the contract |
| Hand-written checks per handler | One forgotten route is a breach | Central policy with deny by default |
| `SameSite` as the whole CSRF defence | Same-site and subdomain attacks remain | Token or `Origin` check on cookie-authenticated mutations |
| Logging whole requests | Tokens and PII spread to log vendors | Central redaction, select fields |
| Encrypt-at-rest "done" | Does not stop a compromised app | Add access control, minimisation, key separation |

## Checks

- [ ] Matrix exists; each deny cell has a server-side decision and a negative test (cross-user, cross-tenant, self-role-change, unannotated route).
- [ ] Hash parameters, session rotation, token claims, and recovery flows verified against the locked library versions.
- [ ] No whole-body binding, no unbounded list/body, no secrets or tokens in logs, URLs, or script-readable storage.
- [ ] Regulatory-looking data (cards, health, regional privacy law) flagged as an escalation, with no legal conclusions.

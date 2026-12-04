# Authentication & Authorization

Delta rules for implementing sessions, tokens, password hashing, OAuth/OIDC, RBAC/ABAC, and object/tenant access checks in backend services.

## Rules & Decisions

### Session vs. JWT choice
| Scenario | Default choice | Why |
|---|---|---|
| Browser-first web app (SSR / BFF) | Opaque server session in Redis/DB + `HttpOnly` cookie | Instant server-side revocation; zero token exposure in client storage |
| Stateless microservice / mobile / M2M | Short-lived JWT (`exp <= 15m`, `RS256`/`EdDSA`) + rotating refresh token | Verifiable offline; refresh rotation limits theft blast radius |

- **Session lifecycle & cookies:** Enforce both **idle** (e.g., 30m–24h) and **absolute** (e.g., 7–30d) expiration. Regenerate session IDs on login/privilege change (anti-fixation), delete the server record on logout, and set `HttpOnly; Secure; SameSite=Lax` (or `Strict` for admin/sensitive ops). Never store tokens in `localStorage`.
- **CSRF defense (cookie auth):** `SameSite=Lax` is not enough for subdomains or custom non-simple requests—require an `Origin`/`Referer` allowlist check on state-changing routes (plus CSRF token for cross-origin form POSTs).
- **JWT traps:** Always pass an explicit algorithm allowlist to `verify()` (reject `alg: none` and `HS256` key confusion); validate `iss`, `aud`, `exp`, and `nbf`. Support `kid`-based key rotation via JWKS caching with bounded TTL; never put PII or mutable roles in long-lived claims without a revocation/epoch check.

### Password hashing & secret comparison
- Hash passwords with **Argon2id** (`m>=65536` KiB, `t>=3`, `p>=4`) or **bcrypt** (`cost>=12`). Pre-hash or reject >72-byte passwords with bcrypt to prevent silent truncation.
- Compare API keys, webhook HMAC signatures, CSRF tokens, and reset digests with constant-time comparison (`crypto.timingSafeEqual` / `hmac.compare_digest`), never `===` / `==`.
- Password reset / magic-link tokens: generate >=128 bits via CSPRNG, store **hashed** (`SHA-256`) in DB with <=15 min TTL, single-use, and revoke active sessions on password reset.
- Auth errors (login/reset/signup enumeration): return generic messages (`"Invalid credentials"`) and avoid timing differences on unknown emails.

### OAuth 2.0 / OIDC
- Always require **PKCE (`S256`)**, validate cryptographic `state` (bound to session) + OIDC `nonce` (on ID token), and enforce exact redirect URI matching (never prefix/wildcard).
- Never auto-link an OAuth identity to an existing local account unless `email_verified === true` from the provider.

### Authorization: `authenticate → authorize → access`
- **Deny by default:** Every endpoint requires explicit auth policy; unannotated routes fail closed with `401`.
- **Function + Object level (BOLA/IDOR defense):** Role checks (`role === 'member'`) are insufficient—scope every DB query/mutation by `ownerId` or `tenantId` resolved from the verified server session, never from a client-supplied body/header.
- Return `401` for missing/invalid credentials; `403` for authenticated but unauthorized (or `404` when resource existence is confidential).

## Patterns & Pitfalls

```ts
// Bad: role check only -> cross-tenant IDOR; trusts client-supplied tenantId
app.get('/invoices/:id', requireAuth, async (req, res) => {
  const inv = await db.invoice.findUnique({ where: { id: req.params.id } });
  return res.json(inv);
});

// Good: centralized policy + tenant/owner scoping from verified session
function canAccessInvoice(user: AuthUser, inv: Invoice, action: 'read' | 'write'): boolean {
  if (inv.tenantId !== user.tenantId) return false;
  if (user.role === 'admin') return true;
  return action === 'read' && inv.ownerId === user.id;
}

app.get('/invoices/:id', requireAuth, async (req, res) => {
  const inv = await db.invoice.findFirst({
    where: { id: req.params.id, tenantId: req.user.tenantId },
  });
  if (!inv) return res.status(404).json({ title: 'Not found', status: 404 });
  if (!canAccessInvoice(req.user, inv, 'read')) return res.status(403).json({ title: 'Forbidden', status: 403 });
  return res.json(inv);
});
```

| Pitfall | Effect | Fix |
|---|---|---|
| Missing `algorithms: ['RS256']` in `jwt.verify()` | Algorithm confusion / forged tokens | Explicitly pin allowed signing algorithms |
| Reading `tenantId` from request body or `X-Tenant-Id` | Cross-tenant data leak | Derive `tenantId` from verified session/token or verify membership |
| Keeping old session ID after login or MFA | Session fixation | Regenerate session ID on every authentication/privilege transition |
| Long-lived non-rotating refresh tokens | Indefinite access on token leak | Rotate refresh token on use; revoke entire token family on reuse |
| Cookie auth without `Origin`/CSRF verification | Cross-site state-changing requests | Enforce `SameSite=Lax` + `Origin` check or CSRF token on mutations |

## Checks

- [ ] Verify auth/JWT/Argon2 library options against the locked version via `context7`.
- [ ] Every protected handler enforces role/policy + object/tenant ownership from server-side identity.
- [ ] Cookies set `HttpOnly`, `Secure`, `SameSite`; passwords use Argon2id/bcrypt; token/HMAC checks are constant-time.
- [ ] Refresh rotation, session regeneration on login, and CSRF checks are covered by integration tests.

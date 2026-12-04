---
name: backend-engineering
description: "Use when building, reviewing, or debugging server-side code: Node/Express, Python, Next.js server, Java, C++, auth, error handling, caching, or performance."
---

# Backend Engineering

Delivers secure, observable, production-ready server behavior across supported backend stacks.

## When to use

- Implementing, reviewing, or debugging server handlers, middleware, auth, caching, or background jobs.
- Tuning backend latency, connection pooling, concurrency, or graceful shutdown.

## Do not use for

- HTTP/OpenAPI/GraphQL contract design or rate-limit headers: load `api-engineering`.
- Schema design, SQL/NoSQL queries, indexes, or migrations: load `database-engineering`.
- Deep threat modeling or vulnerability audits: load `security-engineering`.

## References

Open **1 `stack-*` reference** for the project's runtime plus **1–2 core references** as needed (max 4 total). If the project's stack is missing below, flag it in `Docs impact`.

| Read | When |
|---|---|
| [references/stack-node-express.md](references/stack-node-express.md) | Node.js runtime, Express middleware, async errors, streams |
| [references/stack-python-backend.md](references/stack-python-backend.md) | Flask or FastAPI structure, Pydantic, WSGI/ASGI, async traps |
| [references/stack-nextjs-backend.md](references/stack-nextjs-backend.md) | Next.js App Router server: Route Handlers, Server Actions, caching, Edge vs. Node |
| [references/stack-java.md](references/stack-java.md) | Java LTS / Spring Boot structure, concurrency, exceptions, build tooling |
| [references/stack-cpp.md](references/stack-cpp.md) | Modern C++ backend services, RAII/ownership, concurrency, sanitizers, CMake |
| [references/auth-and-authorization.md](references/auth-and-authorization.md) | Sessions, JWT/OIDC, password hashing, RBAC/ABAC, tenant checks |
| [references/error-handling-and-resilience.md](references/error-handling-and-resilience.md) | Error taxonomy, safe error mapping, timeouts, retries, graceful shutdown |
| [references/caching-and-performance.md](references/caching-and-performance.md) | Cache layers, TTL/jitter, stampede locks, pooling, N+1, backpressure |

## Standards

- Check `docs/TECH-STACK.md` / manifest versions and consult `context7` before using framework or auth/cache APIs.
- Keep route handlers thin; push business logic into services and data access into repositories.
- Validate all inbound data (body, query, params, headers) at the trust boundary before business logic.
- Enforce `authenticate → authorize → access` on every protected operation; deny by default and check object/tenant ownership.
- Hash passwords with Argon2id or bcrypt using vetted parameters and libraries (`backend-engineering/auth-and-authorization.md` for cost details); use vetted crypto only.
- Set explicit timeouts on every outbound HTTP, DB, and cache call; apply backpressure under load.
- Never swallow errors or leak stack traces, SQL, or secrets in responses/logs; read secrets from env vars (`.env.example` for names).
- Emit structured logs (timestamp, level, request ID, duration), expose a health check, and handle `SIGTERM`/`SIGINT` cleanly.

## Verification

- [ ] Linter, type-checker, and unit/integration tests pass for new handlers, services, and auth/error paths.
- [ ] Malformed or unauthorized requests fail with safe typed responses (no stack traces or internal paths).
- [ ] Every outbound call has an explicit timeout; shutdown drains in-flight work and closes pools.
- [ ] `Docs impact` notes any `docs/ARCHITECTURE.md` / `docs/API-CONTRACTS.md` drift or missing `stack-*` refs.

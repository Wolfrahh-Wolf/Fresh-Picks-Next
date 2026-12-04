# Stack: Node.js + Express

Server-side rules for Node.js runtime behavior and Express 5 (assumes Node 22/24/26 LTS lines and Express 5.x; `.nvmrc` / `engines.node` / lockfile win).

## Rules & Decisions

### Runtime model & event loop
- JavaScript runs on one thread; any synchronous work >~5 ms (large `JSON.parse`, `zlib.*Sync`, `fs.*Sync`, regex on untrusted input, `bcryptjs`) stalls **every** in-flight request. Use async APIs; move CPU-bound work to `worker_threads` or a job queue.
- libuv pool (default 4 threads) also serves `fs`, `dns.lookup`, `crypto.pbkdf2/scrypt`, and native `argon2`/`bcrypt`. Burst login traffic can starve file and DNS calls: raise `UV_THREADPOOL_SIZE` (set before process start, max 1024) for hash-heavy services. Native Argon2/bcrypt already run off-thread; a Worker is only needed for pure-JS implementations.
- Track `perf_hooks.monitorEventLoopDelay()` (p99) and alert on sustained lag >100 ms; this is the primary saturation signal for Node.

### Error & process policy
| Class | Examples | Response |
|---|---|---|
| Operational | DB timeout, validation failure, upstream 503 | Typed error → error middleware → safe response; keep serving |
| Programmer | `TypeError`, assertion, broken invariant | Log `fatal`, drain, exit non-zero; let the orchestrator restart |

- Node ≥15 default `--unhandled-rejections=throw` turns an unhandled rejection into `uncaughtException`. Register one `uncaughtException`/`unhandledRejection` handler that logs and triggers graceful shutdown; never resume normal work afterwards.
- Never `.catch(() => {})`. Fire-and-forget promises need a `.catch` that logs with context.

### Server timeouts (non-obvious, causes random 502s)
- Set `server.keepAliveTimeout` **above** the load balancer idle timeout (ALB default 60 s → use 65_000) and `server.headersTimeout` above `keepAliveTimeout`; otherwise the LB reuses sockets Node already closed.
- Keep `server.requestTimeout` finite (default 300 s); lower it for non-streaming APIs.
- Global `fetch` (undici) has no total deadline by default: always pass `signal: AbortSignal.timeout(ms)`.

### Express 5 specifics
| Topic | Rule |
|---|---|
| Async errors | Rejected promises/throws in handlers and middleware reach the error handler automatically. Express 4: wrap or call `next(err)`; confirm major in lockfile. |
| Path syntax | No inline regex or bare `*`/`?`. Use `/files/*splat` (array in `req.params.splat`), optional segment `/users{/:id}`, and validate with a schema in the handler. |
| `req.body` | `undefined` (not `{}`) when no parser matched the content type; `const { a } = req.body` throws `TypeError` → 500. Guard or validate first. |
| Query parser | Default is `simple` (no nested `a[b]=1`); `req.query` is a read-only getter. Do not re-enable `extended` without need (prototype-pollution surface). |
| Removed | `app.del`, `req.param()`, `res.json(status, body)`, `res.redirect('back')`. Status must be an integer 100–999 or it throws. |

### Middleware order
`helmet` → request ID + logger → body parsers (explicit `limit`) → auth → routers → 404 → error handler (4 args, last). Auth specifics: `auth-and-authorization.md`. Rate-limit design: `api-engineering`.
- `app.set('trust proxy', <hop count | subnet>)` only behind a known proxy; `true` lets clients spoof `X-Forwarded-For` and break IP-based limits/logs.
- Split `app.js` (build the app, no `listen`) from `server.js` (listen, signals, shutdown) so tests use `supertest(app)` without opening a port.
- Config: parse `process.env` once at startup with `zod`/`envalid` and crash on invalid values; Node ≥20.6 supports `node --env-file=.env` for local dev only.

## Patterns & Pitfalls

```js
// Bad: Express 4 regex path, 4.x-only async wrapper, leaks error details, ignores headersSent
app.get('/items/:id(\\d+)', asyncHandler(async (req, res) => res.json(await svc.get(req.params.id))));
app.use((err, req, res, next) => res.status(500).json({ error: err.stack }));

// Good: Express 5; validate in handler; error handler delegates when response already started
app.get('/items/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id); // ZodError -> 400 via handler
  res.json(await svc.get(id, { signal: AbortSignal.timeout(3000) }));
});
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err); // let Express close the socket
  const e = toAppError(err);              // maps ZodError/DB/timeouts to typed errors
  if (e.status >= 500) req.log.error({ err }, 'request failed');
  res.status(e.status).type('application/problem+json')
     .json({ title: e.title, status: e.status, requestId: req.id });
});
```

```js
// Graceful shutdown: flip readiness first, then stop accepting, drain, close clients
let stopping = false;
async function shutdown(sig) {
  if (stopping) return; stopping = true;
  readiness.fail();                                  // /readyz -> 503 so LB stops routing
  await sleep(5_000);                                // endpoint-propagation grace (match LB)
  setTimeout(() => { server.closeAllConnections(); process.exit(1); }, 15_000).unref();
  server.close(async () => { await Promise.allSettled([db.end(), redis.quit()]); process.exit(0); });
}
['SIGTERM', 'SIGINT'].forEach((s) => process.on(s, () => shutdown(s)));
```

| Pitfall | Effect | Fix |
|---|---|---|
| `stream.pipe()` chains | Errors don't propagate; leaked fds/sockets | `await pipeline(src, transform, dest)` from `node:stream/promises` |
| Ignoring `writable.write()` returning `false` | Unbounded memory growth | Wait for `'drain'` (or use `pipeline`) |
| `res.json(bigObject)` for large exports | Blocks loop while stringifying | Stream NDJSON/CSV, or paginate (`api-engineering`) |
| Error handler registered before routes | Never invoked | Register last |
| Timers/intervals without `.unref()` | Process never exits on shutdown | `unref()` housekeeping timers |
| `new Pool()` created per request or per module reload | Connection exhaustion | One pool per process, closed in shutdown |
| Reading secrets from CLI args | Visible in `ps` | Env vars or secret manager |

## Checks

- [ ] `express`/Node majors confirmed from lockfile and `engines`; Express 5 path/`req.body` changes verified via `context7`.
- [ ] `keepAliveTimeout`/`headersTimeout` exceed the LB idle timeout; every outbound `fetch` has `AbortSignal.timeout`.
- [ ] Error handler is last, checks `res.headersSent`, and never serializes `err.stack`/`err.message` for 5xx.
- [ ] Integration test sends `SIGTERM` during an in-flight request: it completes, readiness flips, pools close, exit code 0.

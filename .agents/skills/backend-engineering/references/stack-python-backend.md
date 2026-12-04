# Stack: Python Backend (Flask / FastAPI)

Server-side rules for Flask 3.1+ and FastAPI on Pydantic v2 and SQLAlchemy 2.0 (assumes Python 3.12+; `pyproject.toml` / lockfile win; match the existing framework, never add a second one).

## Rules & Decisions

### Framework & server choice
| Situation | Default | Why |
|---|---|---|
| Existing Flask app, mostly sync I/O | Flask + Gunicorn (`gthread` workers) | Predictable WSGI model; Flask `async def` views run each call in its own event loop and do not give ASGI-level concurrency |
| New API, heavy concurrent I/O, OpenAPI needed | FastAPI + Uvicorn | Native ASGI, Pydantic validation, generated schema |
| Kubernetes / containers | 1 worker per container, scale replicas | Simpler memory accounting and signal handling |
| Bare VM, multi-core | `uvicorn --workers N` or Gunicorn with the Uvicorn worker package | Processes, not tasks, use extra cores (GIL) |

- Never serve with `flask run`, `app.run()`, or `uvicorn --reload` in production.
- Gunicorn defaults bite: `--timeout 30` kills slow workers (raise deliberately, do not disable); add `--max-requests N --max-requests-jitter M` to bound leaks; `--preload` shares code but DB engines created before fork must be `dispose()`d in the post-fork hook.

### Async correctness (FastAPI/Starlette)
- `async def` only if the body `await`s; otherwise use plain `def` (runs in AnyIO's threadpool, default **40** tokens, so slow sync endpoints can exhaust it; tune with `anyio.to_thread.current_default_thread_limiter().total_tokens`).
- Never call blocking code in `async def`: `requests`, `time.sleep`, sync SQLAlchemy/psycopg2, `open().read()` on large files, CPU loops. Use `httpx.AsyncClient`, `asyncio.sleep`, async drivers (`asyncpg`, `psycopg[async]`), or `await asyncio.to_thread(...)` / a process pool for CPU work.
- Create one `httpx.AsyncClient` and one DB engine in `lifespan`, store on `app.state`, close after `yield`. `@app.on_event` is deprecated.
- `asyncio.create_task()` results must be referenced (set + done-callback) or the task can be garbage-collected mid-flight. FastAPI `BackgroundTasks` are in-process and not durable: use a queue (Celery/RQ/Arq) for work that must survive restarts.
- Use `asyncio.timeout()` (3.11+) / `TaskGroup` for deadlines and structured cancellation; never swallow `asyncio.CancelledError`.

### Validation & serialization (Pydantic v2)
- Request models: `ConfigDict(extra='forbid')`, bounded `Field(max_length=...)`, `StrictInt`/`StrictBool` where coercion is dangerous. Separate `Create`/`Update`/`Read` schemas; never reuse the ORM model as the response.
- Always set `response_model` (or return type) so unlisted fields (password hashes, internal flags) are filtered out. ORM → schema needs `from_attributes=True`.
- Settings via `pydantic-settings` `BaseSettings` (no defaults for secrets), cached with `@lru_cache`; override in tests with `app.dependency_overrides`, not by mutating env.
- Flask: validate every payload (`request.get_json(silent=True)` then schema), set `MAX_CONTENT_LENGTH`, load `SECRET_KEY` from env, and use `SECRET_KEY_FALLBACKS` (3.1+) when rotating.

### SQLAlchemy 2.0 async traps
| Trap | Effect | Fix |
|---|---|---|
| Lazy-loading a relationship on `AsyncSession` | `MissingGreenlet` error | `selectinload`/`joinedload` in the query, or `await session.run_sync(...)` |
| Default `expire_on_commit=True` with async | Attribute access after commit raises | `async_sessionmaker(engine, expire_on_commit=False)` |
| Session stored globally / shared across requests | Cross-request state, deadlocks | One session per request via `Depends` with `yield` |
| `create_engine` per request | Pool churn, connection exhaustion | One engine per process; `pool_size`, `max_overflow`, `pool_pre_ping=True`, `pool_recycle` below DB/LB idle limit |

## Patterns & Pitfalls

```python
# Bad: blocks the event loop, no timeout, leaks ORM internals, mass-assignment risk
@app.post("/users")
async def create(payload: dict, db=Depends(get_sync_db)):
    r = requests.get(f"https://kyc.example/{payload['email']}")
    user = User(**payload)
    db.add(user); db.commit()
    return user

# Good: strict schema, async I/O with timeout, filtered response, session via dependency
class UserIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: SecretStr = Field(min_length=12, max_length=128)

class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    email: EmailStr

@router.post("/users", response_model=UserOut, status_code=201)
async def create(body: UserIn, request: Request, db: AsyncSession = Depends(get_db)):
    async with asyncio.timeout(3):
        await request.app.state.http.get(f"https://kyc.example/{body.email}")
    return await users.create(db, body)   # service hashes password; see auth-and-authorization.md
```

```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.0))
    yield
    await app.state.http.aclose()
    await engine.dispose()
```

| Pitfall | Effect | Fix |
|---|---|---|
| Module-level `app = Flask(__name__)` plus extensions | Circular imports, hard tests | Application factory `create_app()`; extensions in `extensions.py` |
| `except Exception: pass` in handlers/tasks | Hidden failures | Log with context; map to typed `AppError` and a registered exception handler |
| Raising `HTTPException(detail=str(exc))` | Leaks internals | Use safe messages; log the exception server-side (`error-handling-and-resilience.md`) |
| Mutable default args / module-level mutable state | Shared across requests and workers | Per-request objects, `Depends`, or external store |
| `pickle`/`yaml.load`/`eval` on request data | RCE | `json`, `yaml.safe_load`, schemas |
| `DEBUG=True` / Werkzeug debugger reachable | Remote code execution | Config class per environment; debug off outside dev |

## Checks

- [ ] Flask/FastAPI/Pydantic/SQLAlchemy majors confirmed from the lockfile; `lifespan`, `ConfigDict`, `async_sessionmaker` APIs checked via `context7`.
- [ ] No blocking call inside `async def` (search the code for `requests.`, `time.sleep`, sync drivers); endpoints are `def` unless they `await`.
- [ ] Request models forbid extra fields, every route declares `response_model`, and engine/HTTP clients are created once and closed in `lifespan`.
- [ ] Production start command is Gunicorn/Uvicorn with explicit worker count, timeouts, and graceful-shutdown settings.

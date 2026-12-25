# Stack: Python Backend (Flask / FastAPI)

Traps for Flask 3.1+, FastAPI, Pydantic v2, and SQLAlchemy 2.0 (Python 3.12+; `pyproject.toml`/lockfile win).

## Rules & Traps

- **Production server:** never use `flask run`, `app.run()`, or `uvicorn --reload`. Containers: 1 worker/container and scale replicas. Gunicorn: `--timeout 30` kills slow workers; bound leaks with `--max-requests N --max-requests-jitter M`; with `--preload`, `dispose()` pre-fork DB engines in the post-fork hook.
- **Flask async caveat:** `async def` views run each call in its own loop — no ASGI-level concurrency; stick to `gthread` workers for sync I/O. Use `create_app()` factory + `MAX_CONTENT_LENGTH` + `SECRET_KEY_FALLBACKS` (3.1+) for rotation. Never expose Werkzeug debugger outside dev.
- **FastAPI async rules:**
  - `async def` **only** if it `await`s; plain `def` uses AnyIO's threadpool (default **40** tokens — tune `anyio.to_thread.current_default_thread_limiter().total_tokens`).
  - Never call `requests`, `time.sleep`, sync SQLAlchemy/psycopg2, or heavy CPU inside `async def` — use `httpx.AsyncClient`, `asyncio.sleep`, async drivers, or `asyncio.to_thread`.
  - Create one `httpx.AsyncClient` and one DB engine in `lifespan` (`@app.on_event` is deprecated), store on `app.state`, close after `yield`.
  - Hold a strong reference to `asyncio.create_task()` results (prevents mid-flight GC). `BackgroundTasks` are not durable — use a queue for must-survive jobs.
  - Use `asyncio.timeout()` (3.11+) / `TaskGroup`; never swallow `asyncio.CancelledError`.
- **Pydantic v2:** request models use `ConfigDict(extra='forbid')`, bounded `Field(max_length=...)`, `StrictInt`/`StrictBool` where coercion is risky. Separate `Create`/`Update`/`Read` schemas; always set `response_model` (`from_attributes=True`) so ORM internals never leak. Settings via `pydantic-settings` `BaseSettings` (no secret defaults) + `@lru_cache`; override in tests via `app.dependency_overrides`.
- **SQLAlchemy 2.0 async traps:**
  - Lazy loading on `AsyncSession` raises `MissingGreenlet` → use `selectinload`/`joinedload` or `session.run_sync(...)`.
  - Default `expire_on_commit=True` breaks post-commit attribute access → `async_sessionmaker(engine, expire_on_commit=False)`.
  - One session per request via `Depends` with `yield`; one engine per process with `pool_pre_ping=True` and `pool_recycle` < DB/LB idle.
- **Untrusted input:** never use `pickle`, `yaml.load`, or `eval` on request data (use `json`, `yaml.safe_load`). Never return `HTTPException(detail=str(exc))`.

## Checks

- [ ] Framework/Pydantic/SQLAlchemy majors confirmed from lockfile; APIs verified (`context7` or official docs).
- [ ] Zero blocking calls inside `async def`; endpoints are `def` unless they `await`.
- [ ] Request models forbid extra fields, routes declare `response_model`, clients/engines close in `lifespan`.
- [ ] Production command uses Gunicorn/Uvicorn with explicit workers, timeouts, and graceful shutdown.

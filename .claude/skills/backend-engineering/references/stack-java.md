# Stack: Java (Spring Boot)

Server-side rules for Java services on Spring Boot 3.x/4.x (assumes Java 21 or 25 LTS; the project's `release` level, toolchain, and Boot version win; Boot 4 / Jackson 3 migration details `(unverified)`).

## Rules & Decisions

### Version & build discipline
- Read the compiler level before writing code: `maven.compiler.release` / Gradle `java.toolchain.languageVersion` / CI JDK. Use `release` (not `source`+`target`) so APIs are restricted to that level. Commit and use `mvnw`/`gradlew`.
- Preview features (`--enable-preview`) tie class files to one JDK release; do not use them in production code without approval. Structured concurrency is still preview as of Java 25; scoped values are final.
- Versions come from the Spring Boot BOM/plugin; never use ranges, `LATEST`, or dynamic `1.+`. Changing Java level, JDK vendor, or Boot major is a dependency upgrade (approval required).
- Do not introduce Lombok, a new static analyzer, or a second mapper library as a side effect of a feature.

### Layering & Spring wiring
| Concern | Rule |
|---|---|
| Injection | Constructor injection only; `final` fields; no `@Autowired` on fields |
| Controllers | Thin: bind/validate (`@Valid`), call a service, return a DTO `record`; never return JPA entities |
| Transactions | `@Transactional` on **service** methods; read-only paths use `readOnly = true` |
| Config | `@ConfigurationProperties` records + `@Validated`; no scattered `@Value` for structured config |
| HTTP clients | `RestClient`/`WebClient` with explicit connect and read timeouts; `RestTemplate` only in legacy code |
| Errors | One `@RestControllerAdvice` mapping typed exceptions to `ProblemDetail`; never expose exception messages for 5xx |

### Spring traps
- `@Transactional` works through proxies: **self-invocation** (`this.save()`), `private`/package-private methods, and calls from `@PostConstruct` bypass it. Checked exceptions do **not** roll back by default; use `rollbackFor` or throw unchecked.
- `spring.jpa.open-in-view` defaults to `true` (holds a DB connection through view rendering). Set it to `false` and fetch what the DTO needs inside the service. Fix `LazyInitializationException` with fetch joins/`@EntityGraph`, not by re-enabling OSIV.
- N+1: default `@OneToMany` is lazy but loops trigger one query each; use `@EntityGraph`, `join fetch`, or batch size (query design: `database-engineering`). Never `FetchType.EAGER` on collections.
- `@Async` and `@Scheduled` use default executors (`@Scheduled` is single-threaded): define bounded `TaskExecutor`s, handle exceptions in `AsyncUncaughtExceptionHandler`, and make jobs idempotent for multi-instance deployments (ShedLock or a DB lock).
- Actuator: expose only `health`, `info`, and metrics endpoints (`management.endpoints.web.exposure.include`), on a separate management port or behind auth; enable liveness/readiness probes.
- Shutdown: `server.shutdown=graceful` plus `spring.lifecycle.timeout-per-shutdown-phase=30s`; keep it shorter than the orchestrator's termination grace period.
- Pools: HikariCP default max is 10. Size from measured concurrency and DB `max_connections` (`caching-and-performance.md`); set `connectionTimeout` below the request timeout.

### Concurrency
- Blocking I/O servers (MVC + JDBC): enable `spring.threads.virtual.enabled=true` on Java 21+ (Boot 3.2+) after load testing. Do not pool virtual threads or run CPU-bound work on them; cap downstream load with a `Semaphore` or the connection pool, since thread count is no longer the limiter.
- Pinning: `synchronized` around blocking calls pinned carrier threads on JDK 21–23; JEP 491 removed most of it in JDK 24+ (verify on the target JDK, use `ReentrantLock` on 21).
- `InterruptedException` is a cancellation request: propagate it or call `Thread.currentThread().interrupt()` before wrapping. Never swallow it.
- Every executor you create is shut down (`try`-with-resources or `shutdown` + `awaitTermination`); every wait has a timeout (`Future.get(t, u)`, `orTimeout`, `tryLock`).
- `CompletableFuture` async stages get an explicit executor (not the common pool) and explicit failure handling. `volatile` does not make `count++` atomic: use `LongAdder`/`AtomicInteger`.

### Exceptions & correctness
- Unchecked for programming/unrecoverable errors; checked only where callers can recover. Never catch `Throwable`/`Error`; no empty `catch`; always chain the cause; a `finally` never returns or throws.
- Money: `BigDecimal.valueOf`/`new BigDecimal("0.10")` or integer minor units; never `double`. Time: `java.time` with an injected `Clock`; no `Date`/`SimpleDateFormat`.
- `List.copyOf` at API boundaries (`Collections.unmodifiableList` is only a view). `Collectors.toMap` needs a merge function. Do not mutate a collection while iterating it.

## Patterns & Pitfalls

```java
// Bad: entity leaks to API, self-invocation skips the transaction, cause lost, swallows interrupt
@RestController class OrderController {
  @Autowired OrderRepository repo;
  @GetMapping("/orders/{id}") Order get(@PathVariable long id) { return repo.findById(id).get(); }
}
@Service class OrderService {
  void placeAll(List<Cmd> cmds) { cmds.forEach(this::place); }          // place() @Transactional ignored
  @Transactional void place(Cmd c) {
    try { gateway.charge(c); } catch (Exception e) { throw new RuntimeException("failed"); }
  }
}

// Good: DTO record, constructor injection, transaction at the entry point, cause preserved
record OrderView(long id, String status, BigDecimal total) {}

@RestController class OrderController {
  private final OrderService service;
  OrderController(OrderService service) { this.service = service; }
  @GetMapping("/orders/{id}") OrderView get(@PathVariable long id) { return service.view(id); }
}
@Service class OrderService {
  @Transactional
  public void placeAll(List<Cmd> cmds) { cmds.forEach(this::place); }
  private void place(Cmd c) {
    try { gateway.charge(c); }
    catch (GatewayException e) { throw new PaymentFailedException(c.orderId(), e); } // maps to 502/409 in advice
  }
}
```

| Pitfall | Effect | Fix |
|---|---|---|
| `spring.jpa.hibernate.ddl-auto=update` outside local dev | Uncontrolled schema drift | `validate` + Flyway/Liquibase (`database-engineering`) |
| Logging request/response bodies or `@ToString` on entities | PII/secrets in logs, lazy-load triggers | Log IDs; exclude sensitive fields |
| `@Cacheable` without TTL/size on in-JVM provider | Heap growth, stale data | Caffeine with `maximumSize` + `expireAfterWrite`; see `caching-and-performance.md` |
| `Optional.get()`, `default` branch in a sealed `switch` | Runtime failure; new variants unhandled | `orElseThrow`; list all permitted types |

## Checks

- [ ] Build files use `release`/toolchain, BOM-managed exact versions, and the committed wrapper; CI-equivalent `./mvnw -B verify` or `./gradlew check` passes.
- [ ] No entity returned from controllers; `open-in-view=false`; `@Transactional` boundaries verified by an integration test (rollback on failure).
- [ ] Every HTTP client, executor, and lock wait has an explicit timeout/bound; graceful shutdown and probes are configured.
- [ ] Spring Boot/JDK-specific properties (`spring.threads.virtual.enabled`, `ProblemDetail`) verified against the locked version via `context7`.

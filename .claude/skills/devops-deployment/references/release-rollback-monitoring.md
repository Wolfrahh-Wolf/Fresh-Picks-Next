# Release, Rollback & Monitoring

Delta rules for versioned releases, rollout and rollback strategy, rollback-safe schema handling, health probes, and the signals that trigger rollback (SemVer 2.0.0, Kubernetes/Cloud Run/Compose rollouts, Prometheus/OpenTelemetry).

## Rules & Decisions

### Versioning and tags
- The manifest version (`package.json`, `pyproject.toml`, `Chart.yaml`) is the source of truth; the tag is `v` + that exact string (`v1.4.0`, `v2.0.0-rc.1`).
- MAJOR also covers non-API breaks: removed or renamed env vars, dropped config keys, changed required infra, or a manual upgrade step. MINOR = backward-compatible feature; PATCH = fix. Derive the bump from Conventional Commits (`git-version-control` owns the convention).
- Annotated tags only (`git tag -a`); push the single tag (`git push origin vX.Y.Z`), never `git push --tags`. **Never move or delete a published tag**; ship a corrected PATCH.
- `CHANGELOG.md` format and entry rules belong to `technical-documentation`; here the rule is only: rename `[Unreleased]` to the version/date and commit **before** tagging.
- Pre-release gate, all on the exact commit being tagged: CI green (tests, lint, scan), image builds, manifest and changelog updated, the same digest deployed to staging and smoke-tested, no unresolved reviewer/security findings.
- Pass `workflow_dispatch` inputs through `env:`, validate against a SemVer regex, and compare with the manifest before tagging. A tag pushed with `GITHUB_TOKEN` will not trigger other workflows (see `cicd-pipelines.md`), so build and publish in the same workflow.

### Rollout strategy
| Strategy | Use when | Rollback | Trap |
|---|---|---|---|
| Rolling | Stateless, backward-compatible releases | Redeploy previous digest | N and N-1 run side by side; both must work on the live schema |
| Blue-green | Fast cutover, double capacity affordable | Flip LB back to blue | Shared DB: schema must serve both; DNS flips are slow, use LB |
| Canary | Risky change, traffic-based metrics available | Route to 0% | Needs automated analysis (Argo Rollouts/Flagger) on error rate and latency |
| Feature flag | User-facing behavior, risky logic | Toggle off | Flags rot; remove after the release window; flag state is config, test both paths |

### Rollback mechanics
- Rollback means redeploying the **previous immutable digest**. Retain at least the last 3 release images in the registry (explicit retention policy) so the target is always pullable.
- Platform commands (live changes, follow the approval policy in `AGENTS.md`):
  - Compose: pin the previous digest in the compose file, `docker compose up -d`.
  - Cloud Run: `gcloud run services update-traffic <svc> --to-revisions <prev>=100`; later deploys need `--to-latest` to resume normal routing.
  - Kubernetes: `kubectl rollout undo deployment/<name>` then `rollout status`.
- Traps: `rollout undo` does not revert ConfigMaps, Secrets, CRDs, or HPA changes; under GitOps (Argo CD/Flux) a manual undo is reverted by the next sync, so **revert the commit**; Cloud Run env-var changes create new revisions, so roll back config and image together.
- Schema compatibility decides whether rollback is possible. Ship breaking schema changes across releases: expand → migrate/backfill → verify → contract (drop). Migration authoring: `database-engineering` (`schema-and-migrations.md`).
- Define thresholds **before** each deploy and record them in `docs/DEPLOYMENT.md`:
  - Automatic: 5xx rate above baseline by X% for Y min (e.g. >2% for 5 min), p99 above SLO, `/readyz` failing 3 consecutive checks on the new version.
  - Manual: critical regression, security finding in deployed code, failed smoke test.
- Rehearse the rollback in staging before significant releases and time it against the RTO.
- Keep a short runbook: trigger, decision maker, command, verification, down-migration path if any.
- Post-rollback verification:
  - `/healthz` and `/readyz` return 200; error rate is back at the pre-deploy baseline.
  - Smoke suite is green and no new error patterns appear in logs.
  - Spot-check data if a down migration ran.
  - Record trigger, timeline, and cause; open a follow-up task before the next attempt.

### Health probes
| Probe | Checks | Rules |
|---|---|---|
| Liveness `/healthz` | Process not wedged | No I/O, <10 ms; never depends on a dependency (a DB outage must not restart every pod) |
| Readiness `/readyz` | Can serve traffic | Shallow, own dependencies only (pool/cache), timeout <2 s; never fan out to other services |
| Startup (Kubernetes) | Slow boots | Use `startupProbe` instead of inflating liveness delays |

- Probes are unauthenticated, return no sensitive data, and match the Compose `healthcheck` settings for parity. If readiness checks a shared DB, set a failure threshold so a blip does not eject every replica at once. Handler code and probe mechanics: `backend-engineering` (`error-handling-and-resilience.md`).

### Signals and alerting
- Logs: JSON with `level`, `timestamp`, `message`, `service`, `traceId`; one access line per request; redact secrets and PII; correlate via W3C `traceparent`.
- Metrics: the four golden signals (latency p50/p95/p99, traffic, 5xx rate, saturation). Labels are low-cardinality only (route template, method, status class), never user IDs or raw URLs. Prefer OpenTelemetry HTTP semantic names (`http.server.request.duration`) over ad hoc ones.
- Tracing: initialise the OpenTelemetry SDK before application imports (Node: `--import ./tracing.js`); sample in production with a parent-based ratio rather than 100%.
- Alert on symptoms (5xx rate, latency SLO burn, readiness, growing queue), not causes (CPU spikes).
  - Every alert has `for:`, a runbook URL, and routes to on-call.
  - Prefer multi-window burn-rate alerts for SLOs; prune alerts that never fire, quarterly.
- Post-deploy bake before declaring done:
  - Probes return 200 and the critical-path smoke test passes.
  - Error rate and p99 stay at or below the pre-deploy baseline for at least 5 minutes.

## Patterns & Pitfalls

```yaml
# Symptom alert with runbook, tolerant of transient spikes
- alert: HighErrorRate
  expr: |
    sum(rate(http_requests_total{job="api",status=~"5.."}[5m]))
      / sum(rate(http_requests_total{job="api"}[5m])) > 0.02
  for: 5m
  labels: { severity: page }
  annotations: { runbook: "https://docs.example.com/runbooks/api-5xx" }
```

| Pitfall | Effect | Fix |
|---|---|---|
| Drop/rename column in the same release as the code change | Previous image fails; rollback impossible | Expand/contract across releases |
| Old images garbage-collected | Rollback target unpullable | Retention of ≥3 releases |
| Rollback never rehearsed | Slow, error-prone incident | Stage rehearsal timed against RTO |
| Liveness depends on the DB | Mass restarts during a DB blip | Liveness has no I/O |
| User ID as a metric label | TSDB memory blowup | Bounded labels only |
| `git push --tags` or moving a tag | Consumers pinned to changed code | Single annotated tag; fix forward |

## Checks

- [ ] Tag equals the manifest version, is annotated, and was created only after the pre-release gate passed on that commit.
- [ ] Thresholds, rollback command, and previous digests (≥3) are recorded in `docs/DEPLOYMENT.md`; rollback rehearsed.
- [ ] Release N and N-1 both run against the deployed schema; any contract step is in a later release.
- [ ] `/healthz` has no I/O, `/readyz` is shallow, and at least one symptom alert with a runbook URL exists.

# Containers & Environments

Delta rules for production Dockerfiles (BuildKit), Compose v2, configuration/secret injection, environment parity, and hosting-target choice (Docker Engine 27+, Compose v2 plugin; project manifests and the locked platform win).

## Rules & Decisions

### Dockerfile
- First line `# syntax=docker/dockerfile:1`. Keep a `.dockerignore` (`.git`, `node_modules`, `.env*`, build output, tests): a missing one busts cache and can copy secrets into layers.
- **Build once per commit, deploy the same image digest to every environment.** Never rebuild per environment; differences come from injected config only.
- Pin base images by tag **and** digest (`node:<LTS>-alpine@sha256:<digest>`); let Renovate/Dependabot bump it. Never `latest`; never copy pinned versions from docs without resolving them.
- Dev dependencies belong to the build stage. `npm ci --omit=dev` *before* `npm run build` breaks builds that need dev tooling; produce the prod tree in a separate stage (`npm ci --omit=dev`) or `npm prune --omit=dev` (`--production` is deprecated).
- Layer order: manifests → install → source. Cache mounts persist package caches outside layers:

| Tool | `--mount=type=cache,target=` |
|---|---|
| npm / pnpm | `/root/.npm` / pnpm store dir |
| pip | `/root/.cache/pip` |
| Go | `/go/pkg/mod` + `/root/.cache/go-build` |
| apt | `/var/cache/apt` + `/var/lib/apt` with `sharing=locked` |

- apt + cache mounts: delete `/etc/apt/apt.conf.d/docker-clean` first and do **not** `rm -rf /var/lib/apt/lists/*` in that RUN (it defeats the mount); without mounts, do the cleanup. Never `apt-get upgrade`; do not pin apt package versions on rolling distros (they disappear), pin the base digest.
- Base choice: `distroless`/`alpine` by default; `debian-slim` when native modules need glibc (musl breaks some). Distroless has no shell, so no `wget`/`curl` `HEALTHCHECK`: rely on the orchestrator probe or a tiny in-image check binary.
- Runtime hardening: numeric `USER 10001:10001`, `COPY --chown`, never end on `USER root`; run with `read_only: true` + tmpfs `/tmp`, `cap_drop: [ALL]`, `no-new-privileges`.
- `CMD` in exec form so the app is PID 1 and receives `SIGTERM` (or `init: true`/tini); shell form swallows signals and kills graceful shutdown.
- Build-time secrets only via `RUN --mount=type=secret,id=...`; `ARG`/`ENV` values are readable in `docker history`.
- Scan the final image in CI (`trivy image --exit-code 1 --severity CRITICAL,HIGH --ignore-unfixed`). Exceptions are time-boxed with a tracking issue, never indefinite.

### Compose
- File `compose.yaml`, **no `version:` key**; gate on `docker compose config --quiet`.
- `depends_on` conditions: `service_started` (no readiness guarantee), `service_healthy` (needs a `healthcheck`), `service_completed_successfully` (one-shot migrations, `restart: "no"`).
- Every long-running service has a `healthcheck` with `start_period`; CI starts with `up --wait --wait-timeout 90 -d`.
- Base `compose.yaml` is production-shaped. `compose.override.yaml` (auto-merged) is **local only**: bind mounts, published DB ports, `profiles` for tools, `develop.watch` for hot-reload. CI/prod pass explicit `-f` files and never rely on the auto-merge.
- Named volumes for all state; `down -v` deletes them, so never run it on a shared environment. DB/cache networks use `internal: true`; never publish DB ports in the base file.
- File-based secrets via top-level `secrets:` (mounted at `/run/secrets`, read via `*_FILE`); `env_file` is config, not secret storage.
- Postgres major bumps are not tag edits: images from 18 changed the data directory layout and recommended mount path (unverified: read the image notes), and majors need `pg_upgrade` or dump/restore.

### Config and secrets
| Class | Examples | Home |
|---|---|---|
| Config | `PORT`, `LOG_LEVEL`, feature defaults | Committed (compose/platform config) |
| Secret | `DATABASE_URL`, `JWT_SECRET`, API keys | Platform secret store only; never in image, compose, or CI YAML |

- `.env.example` is committed, lists every variable with a placeholder and one-line comment; `.env` is git-ignored. Local setup is `cp .env.example .env && docker compose up`.
- Inject at runtime: ECS `secrets` (Secrets Manager ARN), Cloud Run `--set-secrets`, Kubernetes `secretKeyRef` (+ external-secrets/sealed-secrets), PaaS config vars. New secret version must exist **before** the restart; pin a version for explicit rotation, `latest` for pick-up on restart.
- Same variable names and types in every environment; allowed differences are credentials, resource sizes, and feature flags. Reach backing services by service name, never `localhost`.
- Validate config at startup and exit non-zero with names (not values) of bad variables; never log values. Env vars are visible via `docker inspect` and `/proc`; prefer mounted files for high-value secrets.

### Hosting target
| Category | Choose when | Trap |
|---|---|---|
| Static CDN | SPA, docs, pre-rendered sites | `index.html` must be `no-cache`; hashed assets `max-age=31536000, immutable`; SPA rewrite to `index.html` |
| Container platform (ECS/Cloud Run/Container Apps/Fly) | Stateless Dockerised APIs/workers | Missing memory limits cause OOM kills; default service accounts are over-privileged |
| PaaS | Small apps, no infra team | Free tiers sleep; DB add-ons have connection caps (use a pooler) |
| VM | Needs OS/kernel control or long-lived processes | Hand-patched snowflakes; manage via IaC and automatic patching, SSH read-only |

- Production containers:
  - ≥2 replicas, CPU/memory limits, autoscaling on CPU/RPS/concurrency (not memory).
  - Deploy by digest; probe settings match the Compose healthchecks; public ingress only.
- Cloud Run: `--concurrency` per runtime model, `--min-instances 1` for latency-sensitive services, a dedicated minimal service account.
- Everywhere:
  - HTTPS-only with HSTS; preview deployments send `X-Robots-Tag: noindex`.
  - Billing alerts are set; the hosting decision is recorded in `docs/ARCHITECTURE.md`.

## Patterns & Pitfalls

```dockerfile
# Bad: mutable base, build breaks, root, secret in image history, shell-form CMD
FROM node:latest
ARG NPM_TOKEN
COPY . .
RUN npm ci --omit=dev && npm run build
CMD node dist/server.js

# Good
# syntax=docker/dockerfile:1
FROM node:<LTS>-alpine@sha256:<digest> AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:<LTS>-alpine@sha256:<digest>
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=10001:10001 /build/dist /build/node_modules ./
USER 10001:10001
CMD ["node", "dist/server.js"]
```

| Pitfall | Effect | Fix |
|---|---|---|
| `depends_on` without `condition` | App connects before DB is ready | Healthcheck + `service_healthy` |
| Anonymous or bind-mounted data in prod | Data lost, host path missing | Named volumes; bind mounts only in override |
| Config validated lazily | Cryptic failure on first use | Schema-validate at boot, exit 1 |
| Rebuilding the image for staging then prod | Prod runs untested bytes | Promote the staged digest |
| Env var names differ between envs | Silent misconfiguration | One `.env.example`, identical names |

## Checks

- [ ] `docker run --rm <image> id` shows a non-root UID; final stage has no `USER root`; image scan passes.
- [ ] `docker compose config --quiet` exits 0 and `up --wait` reaches healthy.
- [ ] `.env.example` covers every variable; `.env` is ignored; no secret in image layers, ARG, or compose.
- [ ] Deploy references a digest or immutable tag, never `latest`.

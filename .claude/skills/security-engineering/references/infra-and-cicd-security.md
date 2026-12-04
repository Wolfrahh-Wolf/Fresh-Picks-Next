# Infrastructure and CI/CD Security Audit

Static security review of containers, Kubernetes manifests, CI/CD workflows, network exposure, cloud identity, and infrastructure as code (OWASP A02/A03:2025, GitHub Actions secure-use guidance; checked 2026-11-26). Writing Dockerfiles, pipelines, and hosting config is owned by `devops-deployment`. Flags marked `(unverified)` need confirmation via `context7`.

## Rules & Decisions

### Audit stance
- Review config statically; safe commands are read-only (render a compose file, a no-write dry-run plan that needs no remote state write or credentials).
- Never probe live, production, or third-party systems; never deploy, apply, change access control, secrets, or pipelines. Report setting, risk, and recommended change.

### Containers and compose
| Check | Expect | Report when |
|---|---|---|
| User | Final stage runs non-root | No `USER`, or `USER root` |
| Base image | Minimal, trusted, pinned by digest for production | `latest`, unknown publisher, full OS image |
| Stages | Multi-stage; no build tools, caches, or secrets in the final image | Compilers or source in the final stage |
| Secrets | None in layers, `ARG`/`ENV`, or copied files | `ARG PASSWORD`, `COPY .env`, key files |
| Build context | `.dockerignore` excludes `.git`, env files, keys | `COPY . .` with no ignore file |
| Privileges | No privileged mode; capabilities dropped; no host devices `(unverified flags)` | `privileged: true`, broad cap additions |
| Docker socket | Never mounted into app containers | Socket volume present (host control) |
| Ports | Only needed ones; data stores on loopback or private network | `"5432:5432"` (binds all interfaces) |
| Filesystem/limits | Read-only root where possible; CPU and memory limits | Writable everywhere, no limits |

- Compose: check `network_mode: host`, `env_file` secrets, shared volumes; put internal services on an internal network.
- Kubernetes: non-root, `allowPrivilegeEscalation: false`, dropped capabilities, no hostPath/host namespaces, resource limits, `automountServiceAccountToken: false` when the API is not called, least-privilege roles (no cluster-wide wildcards), default-deny network policies, secrets from a secrets mechanism, images by digest. Confirm fields for the cluster version.

### GitHub Actions and pipeline integrity
| Check | Expect | Report when |
|---|---|---|
| Token | Default read-only (`permissions: contents: read`), job-level elevation only | `write-all`, or a job with no explicit `permissions` |
| Third-party actions | Full-length commit SHA from the action's own repo | Tag/branch refs, SHA from a fork |
| `pull_request_target` / `workflow_run` | Never check out or run PR code in them | PR code runs in privileged context |
| Script injection | Untrusted values (titles, branch names, bodies, commit messages) passed via `env:` and quoted | `${{ github.event... }}` interpolated into `run:` |
| Secrets | Only in jobs that need them; protected environments with reviewers for production | Repo-wide secrets, printed values |
| Cloud access | Federated short-lived tokens (`id-token: write` only on that job) | Stored long-lived keys |
| Runners | Ephemeral; no self-hosted on public repos | Shared self-hosted runners with untrusted code |
| Repo controls | Protected default branch, required review/checks, restricted workflow edits, code scanning covering workflows | Anyone can edit workflows or push to main |
| Artifacts | Built in CI, checksummed, provenance, promote the tested artifact | Built on laptops, rebuilt for release |

- Anyone with repo write access can read repository secrets: keep CI credentials low-privilege. Other CI systems: same questions.

### Network and cloud
- Inventory ports, public endpoints, load balancers, DNS names from config; compare with `docs/ARCHITECTURE.md`. Databases, caches, queues, admin consoles, dashboards not internet-reachable; no `0.0.0.0/0` on admin or data ports.
- Segment tiers; restrict egress (limits SSRF and exfiltration); TLS terminates at a known point; staging/preview hosts not public with production-like data; flag dangling DNS records.
- Identity: per-workload roles with specific actions/resources; wildcard on production roles is a finding, unused permissions `low`; no root or human credentials for workloads.
- Storage private by default with public-access blocks; encryption on storage and backups; control-plane and data-access logs enabled, retained, alerted; prod separated from dev/test; record managed-service shared-responsibility gaps; spend and quota limits.
- IaC: no secrets, pinned module/provider versions, plan/diff review before apply, remote state encrypted and out of the repo. Running apply/destroy is gated: state action, target, risk, rollback, and ask.

## Patterns & Pitfalls

```yaml
# Bad: broad token, movable tag, untrusted text interpolated into a script
permissions: write-all
steps:
  - uses: some-org/deploy-action@v2
  - run: echo "Title is ${{ github.event.pull_request.title }}"
# Good: read-only default, pinned SHA, value passed through the environment
permissions:
  contents: read
steps:
  - uses: some-org/deploy-action@<FULL_COMMIT_SHA> # v2.x.y
  - env:
      PR_TITLE: ${{ github.event.pull_request.title }}
    run: echo "Title is $PR_TITLE"
```

```dockerfile
# Bad: floating tag, root, copies local env files
FROM node:latest
COPY . .
# Good: pinned base, lockfile install, non-root, narrow copy
FROM node:<VERSION>-slim@sha256:<DIGEST>
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
USER node
```

| Pitfall | Effect | Fix |
|---|---|---|
| Auditing app code only | Misconfiguration and pipeline compromise unseen | Include Dockerfiles, compose, manifests, workflows, IaC |
| Treating a container as a boundary by itself | Privileged flags and socket mounts defeat it | Check user, caps, mounts, network |
| Publishing DB ports for convenience | Direct data-store exposure | Loopback or private network |
| Running apply/deploy "to verify" | Unapproved production change | Static review and dry-run plans only |
| Trusting the internal network | One foothold reaches all services | Segment and authenticate service calls |

## Checks

- [ ] All Dockerfiles, compose files, manifests, workflows, and IaC in scope reviewed; none executed or applied.
- [ ] Non-root containers, no privileged mode or docker socket, no secrets in layers, images and actions pinned.
- [ ] Workflow tokens read-only by default; no privileged trigger runs PR code; no untrusted text in scripts.
- [ ] Data stores and admin interfaces not public; production roles have no wildcard permissions.

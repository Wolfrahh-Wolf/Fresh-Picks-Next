# CI/CD Pipelines

Delta rules for GitHub Actions pipelines: workflow shape, least-privilege permissions, injection and fork safety, OIDC, supply-chain pinning, caching, quality gates, and deploy jobs (resolve current action majors and SHAs from official release pages; never copy from examples).

## Rules & Decisions

### Workflow shape
- Files in `.github/workflows/`: `ci.yml` (PR + push to `main`), `release.yml` (tag or dispatch), `deploy.yml` (`workflow_dispatch`, one job per environment).
- Pipeline order is `lint → unit → integration → build-image → scan-image → push → deploy-staging → deploy-production`, each linked by `needs`. Build and push the image once; deploy jobs consume its digest.
- Set `timeout-minutes` on every job; pin the runner image (`ubuntu-24.04`) rather than `ubuntu-latest` so toolchain drift is a deliberate change.
- `concurrency`: CI uses `cancel-in-progress: true` per ref; deploys use one group per environment with `cancel-in-progress: false` (queue, never cancel a half-finished deploy).
- Keep jobs single-purpose so a failed deploy re-runs without re-running tests.

### Least privilege and untrusted input
- `permissions: {}` at workflow level; grant per job:

| Job needs | Permission |
|---|---|
| Checkout | `contents: read` |
| Push to GHCR | `packages: write` |
| Create release/tag | `contents: write` |
| OIDC cloud login | `id-token: write` (deploy job only) |
| Comment on PR | `pull-requests: write` |

- Never `write-all`; never leave permissions unset (repo default may be broad).
- **Script injection:** never interpolate `${{ github.event.* }}`, `${{ inputs.* }}`, branch names, or PR titles inside `run:`. Pass them through `env:` and quote the shell variable.
- Fork PRs: `pull_request` runs without secrets, which is correct. Never combine `pull_request_target` (has secrets) with a checkout of the PR head; that is remote code execution.
- Events created with `GITHUB_TOKEN` do not trigger other workflows (except `workflow_dispatch`/`repository_dispatch`). A bot-pushed tag will **not** start a `tags: ['v*']` workflow: do the work in the same workflow, use `workflow_call`, or use a GitHub App token.
- Never echo secrets; masking does not cover derived values (base64, substrings).

### Secrets, environments, OIDC
- Production and staging credentials are **environment** secrets. Protect `production` with required reviewers, disallow self-review, and restrict deployment branches to `main`/release tags. Repository secrets are for shared tooling tokens only.
- Replace static cloud keys with OIDC: `id-token: write` on the deploy job, and a trust policy whose `sub` is exact (`repo:<org>/<repo>:environment:production`), never a wildcard. One role per environment, short session duration, minimal IAM.
- Build and test jobs get no cloud credentials at all.

### Supply chain
- Pin every third-party action (and reusable workflow) to a full-length commit SHA with a `# vX.Y.Z` comment; mutable tags can be repointed (the March 2025 `tj-actions/changed-files` compromise, CVE-2025-30066, is the cautionary case). Run Dependabot/Renovate for `github-actions` weekly so pins keep moving.
- Image build: `docker/build-push-action` with `provenance` and `sbom` enabled; optionally sign with keyless cosign and verify the signature in the deploy job (policy decision, not a default).
- Scan before push; fixed CRITICAL/HIGH blocks the pipeline; time-boxed exceptions only.

### Caching
- Prefer `cache:` on setup actions (keyed on the lockfile hash); custom keys include `runner.os` + `hashFiles(lockfile)` with a `restore-keys` fallback.
- Docker layers: `cache-from/cache-to: type=gha,mode=max` (or a registry cache for big images). Release and deploy builds should not trust caches written by untrusted PR runs; build them clean or read-only.

### Quality gates
- Branch protection/rulesets require: tests, lint, image scan, plus spec lint when an OpenAPI document exists (rules in `api-engineering`). No auto-merge without green required checks.
- Lint workflows themselves in CI (`actionlint`).

### Deploy jobs
- Production deploys run only from `workflow_dispatch` or a release tag through the `production` environment (the approval policy lives in `AGENTS.md`).
- Deploy by digest (`image@sha256:...`), then smoke-test the target health endpoint in the same job with bounded retries.
- A failed smoke test fails the job and triggers the rollback path in `release-rollback-monitoring.md`.
- Staging must run the exact digest that production will receive.

## Patterns & Pitfalls

```yaml
# Bad: injectable, broad token, mutable tag
permissions: write-all
steps:
  - uses: actions/checkout@v4
  - run: echo "Releasing ${{ inputs.version }}" && ./release.sh ${{ inputs.version }}

# Good: least privilege, pinned action, input via env
permissions: {}
jobs:
  release:
    permissions: { contents: write }
    steps:
      - uses: actions/checkout@<full-sha>  # vX.Y.Z
      - env:
          VERSION: ${{ inputs.version }}
        run: |
          [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || exit 1
          ./release.sh "$VERSION"
```

```yaml
# Deploy job: environment gate, OIDC only here, digest, smoke test
deploy-production:
  needs: deploy-staging
  environment: { name: production, url: "${{ vars.PROD_URL }}" }
  permissions: { id-token: write, contents: read }
  concurrency: { group: deploy-production, cancel-in-progress: false }
  steps:
    - run: ./scripts/deploy.sh "$IMAGE_DIGEST"
      env: { IMAGE_DIGEST: "${{ needs.build.outputs.digest }}" }
    - run: curl --fail --retry 10 --retry-delay 6 --retry-all-errors "$PROD_URL/readyz"
      env: { PROD_URL: "${{ vars.PROD_URL }}" }
```

| Pitfall | Effect | Fix |
|---|---|---|
| Production credentials as repository secrets | Any workflow with write access can read them | Environment secrets + reviewers |
| `cancel-in-progress: true` on deploy concurrency | Half-applied deploy | Queue deploys per environment |
| Tag created by `GITHUB_TOKEN` expected to trigger `release.yml` | Release workflow never runs | Single workflow, `workflow_call`, or App token |
| OIDC `sub` wildcard (`repo:org/*`) | Any repo in the org assumes the role | Exact repo + environment |
| Copying SHAs from blog posts or old docs | Unreviewed or stale code | Resolve from the action's release page |

## Checks

- [ ] `actionlint` passes; every third-party action is a full SHA and Dependabot covers `github-actions`.
- [ ] `permissions: {}` at top; only the deploy job has `id-token: write`; no untrusted `${{ }}` inside `run:`.
- [ ] `production` environment has required reviewers; the deploy job uses a digest and ends with a smoke test.
- [ ] Image scan gates the push; staging ran the digest that production receives.

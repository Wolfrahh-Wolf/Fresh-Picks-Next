---
name: security-engineering
description: "Use when threat modeling or auditing high-risk changes: OWASP Top 10:2025, ASVS, STRIDE, auth/IDOR, secrets exposure, dependency advisories, containers, or CI/CD pipeline security."
---

# Security Engineering

Delivers evidence-based, read-only security audits and secure-design guidance with traceable findings and a clear verdict.

## When to use

- Reviewing or auditing high-risk changes: auth, sessions, tokens, payments, secrets, migrations, infrastructure, dependencies.
- Building a threat model or trust-boundary review for a feature that crosses a boundary.
- Checking authorization (object, function, tenant), API risks, input sinks, data protection, or logging.
- Assessing dependency advisories, supply chain risk, container, or CI/CD pipeline configuration.
- Writing findings, severity ratings, and the final audit report.

## Do not use for

- Implementing authentication, RBAC, sessions, or error handling: load `backend-engineering`.
- API contract, versioning, and rate-limit design: load `api-engineering`.
- Query, schema, index, or migration design: load `database-engineering`.
- Writing Dockerfiles, pipelines, rollout, or monitoring: load `devops-deployment`.
- General code-quality review without a security focus: load `code-review`.

## References

Open only what the task needs (max 4 total). There is no `stack-*` reference; use the project's locked versions from `docs/TECH-STACK.md`.

| Read | When |
|---|---|
| [references/threat-model-and-owasp.md](references/threat-model-and-owasp.md) | Scoping, data flow diagrams, STRIDE, risk ranking, OWASP Top 10:2025 / ASVS mapping |
| [references/auth-api-data-security.md](references/auth-api-data-security.md) | Auth, sessions, tokens, authorization matrix, tenancy, API Top 10, input sinks, encryption, logging, DB roles |
| [references/secrets-and-deps.md](references/secrets-and-deps.md) | Secret handling and exposure response, advisories, reachability, supply chain, pinning |
| [references/infra-and-cicd-security.md](references/infra-and-cicd-security.md) | Dockerfiles, compose, Kubernetes, workflows, network exposure, cloud identity, IaC |
| [references/audit-reporting.md](references/audit-reporting.md) | Scope statement, severity, evidence, finding template, coverage and report verdicts, fix verification |

## Standards

- Audit is read-only: use static review and safe local checks; never deploy, apply, rotate, revoke, rewrite history, or edit code, secrets, access control, or pipelines.
- Trace every finding from source to sink with file and line; a claim without a traced path is a question, not a finding.
- State likelihood and impact separately and rate with the shared matrix; a threat becomes a finding only with evidence.
- Cover all ten OWASP Top 10:2025 categories as evaluated, not applicable (with reason), or not assessable; cite editions and `v5.0.0-` ASVS ids.
- Enforce deny by default with function-level and object-level checks; derive tenant and owner from the verified session, never the request.
- Fix algorithms, issuer, and audience on token verification; hash passwords with Argon2id (or accepted alternatives); never store tokens in script-readable storage.
- Defend at the sink: bound parameters, argument arrays, context-aware encoding, path containment, and destination allowlists.
- Keep secrets out of repositories, images, client bundles, logs, and reports: report location and type only, and rotate before cleaning history.

## Verification

- [ ] Nothing was changed: no edits to code, secrets, access control, pipelines, or history; every check run was static or safe-local, with command and result recorded.
- [ ] Every finding has file and line plus a traced source-to-sink path; untraceable claims were dropped or turned into questions.
- [ ] Likelihood and impact are stated separately, severity follows the shared matrix, and each threat became a finding only with evidence.
- [ ] All ten OWASP Top 10:2025 categories show a result, a not-applicable reason, or a not-assessable reason, with editions and ASVS ids cited.
- [ ] Authorization is deny by default with tenant and owner from the verified session; token verification fixes algorithms, issuer, and audience; password hashing and token storage meet the standard.
- [ ] Each input sink has its named defence (bound parameters, argument arrays, encoding, path containment, destination allowlist) or a finding.
- [ ] No secret value, personal data, internal hostname, or exploit code appears in the report; secrets are given as location and type only.

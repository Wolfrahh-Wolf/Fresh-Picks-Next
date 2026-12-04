# Threat Model and OWASP Mapping

Threat modelling depth, STRIDE, risk ranking, and how to map code evidence to OWASP Top 10:2025, API Security Top 10:2023, and ASVS 5.0.0 (project-mandated editions win; editions last confirmed 2026-11-26).

## Rules & Decisions

### Size the model to the change
| Change | Depth | Output |
|---|---|---|
| New field/endpoint inside an already-modelled flow | Boundary checklist only | Notes in the task file |
| Feature crossing a boundary (login, upload, payment, webhook, import/export) | One data flow diagram + STRIDE per element | Threat table in `docs/ARCHITECTURE.md` |
| New component, third-party integration, auth or tenancy change, new infra | Full model, alternatives compared | Threat table + ADR in `docs/adr/` |

- Time-box it; record unmodelled areas as coverage gaps instead of guessing.
- Redo the model on: new entry point, boundary, data class, third party, code-executing dependency, auth/tenancy change, incident, or a finding that exposed a missed flow.

### Procedure (four questions, each with an exit check)
1. **What are we working on?** Numbered elements (`E1` entity, `P1` process, `D1` store, `F1` flow), every boundary-crossing flow marked and labelled with its data class.
2. **What can go wrong?** STRIDE applied per element; each threat names element + boundary.
3. **What will we do?** Each threat has a mitigation, a detection, or a named owner who accepted it. Only the user accepts residual risk.
4. **Good enough?** Every mitigation maps to a test with a negative case; every element was visited.

### Trust boundaries (always boundaries)
- Any user input (body, query, header, cookie, file, URL, token claim); reads from a store another process can write; third-party calls and webhooks.
- Tenant↔tenant, user↔admin, CI↔production, developer machine↔CI; service↔service on a shared/flat network (network location is not trust).
- At each crossing ask: authenticated? authorized for *this object*? validated? logged? A missing answer is a candidate finding.

### STRIDE applicability
| Element | Apply | Question |
|---|---|---|
| External entity | S, R | Can the caller impersonate someone, or deny an action? |
| Process | S, T, R, I, D, E | Can it be impersonated, tampered, starved, or escalated? |
| Data store | T, I, D (+R if logs) | Can it be altered, leaked via backups/caches/logs, or exhausted? |
| Data flow | T, I, D | Is data changeable or readable in transit? |

- Managed/cloud services: add a shared-responsibility pass (what the provider owns vs. what the project must configure).

### Ranking (state likelihood and impact separately)
- Likelihood: `low` needs prior privilege; `medium` needs a normal user or plausible misconfig; `high` needs an anonymous caller or common mistake.
- Impact: `low` one user, low sensitivity; `medium` many users or one user's sensitive data; `high` cross-tenant, money, takeover, critical integrity.

| Likelihood \ Impact | low | medium | high |
|---|---|---|---|
| high | medium | high | critical if exploitable now, else high |
| medium | low | medium | high |
| low | low | low | medium |

- A threat is not a finding until code or config evidence shows the weakness. Rate chain links on their own evidence; mention the chain in impact.
- Mitigation order: eliminate → prevent → detect → recover. Write each as an acceptance criterion with a negative case.

### OWASP Top 10:2025 deltas that change audits
| Item | Rule |
|---|---|
| SSRF | Folded into **A01**; for APIs also API7:2023. Do not file it as its own category |
| A02 Misconfiguration | Now #2: include Dockerfiles, compose, manifests, workflows, IaC in scope |
| A03 Supply Chain | Covers build and distribution compromise, not just CVEs: check pinning, provenance, pipeline permissions |
| A09 Logging **and Alerting** | Logging with no owned alert is a finding |
| A10 Exceptional Conditions (new) | Fail-open authz, partial transactions, resource leaks on error, internals in errors |

- Every audit records all ten categories as **evaluated** (result), **not applicable** (reason tied to files reviewed), or **not assessable** (what is missing).
- Cite `OWASP A01:2025`, `API1:2023`; add a CWE only when confirmed.
- ASVS: cite `v5.0.0-<chapter>.<section>.<req>` (ids change between versions); state the level (L1 any app, L2 most business apps with sensitive data, L3 highest assurance). Look ids up in the 5.0.0 CSV before citing; chapter numbers from secondary summaries are `(unverified)`.

## Patterns & Pitfalls

```
Bad:  "Looks like an OWASP issue."   |  A04: not applicable
Good: "[high] Download route lacks owner check
       Category: OWASP A01:2025, API1:2023 (CWE-639 confirmed)"
      "A04: not applicable, no sensitive data stored in the 6 changed files"
```

| Pitfall | Effect | Fix |
|---|---|---|
| Diagram without boundaries | STRIDE degrades into a generic list | Mark every boundary; run the four crossing questions |
| Modelling only the intended user | Misses the abuser (enumeration, scraping, bulk use) | Name an abusive actor per entry point |
| Threats reported as findings without evidence | Inflated severity, lost trust | Promote only with file/line or config evidence |
| Citing 2021 names or SSRF as A10 | Report disagrees with current edition | Use 2025 ids and name the edition |
| "A03 satisfied" because the scan is clean | Misses install scripts, unpinned actions, malicious packages | Also review pinning and pipeline access |
| Mitigation with no test | Control silently regresses | Add a negative test as acceptance criterion |

## Checks

- [ ] Assets, actors, entry points, stores, outbound calls listed; diagram has numbered elements and marked boundaries.
- [ ] STRIDE applied per element; likelihood and impact stated separately.
- [ ] All ten 2025 categories have a result, reason, or gap; ASVS ids carry the version.
- [ ] Model recorded in owning docs, or flagged for the `architect`.

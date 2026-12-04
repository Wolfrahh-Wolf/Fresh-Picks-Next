# Audit Reporting

How to state scope, rate severity, gather evidence, and write findings and the final report so they fit the standard report format and `AGENTS.md` quality gates (identifiers checked against OWASP Top 10:2025 and API Top 10:2023 on 2026-11-26).

## Rules & Decisions

### Scope statement (write first)
- State: change audited (task, files, revision range), assets, actors, entry points, trust boundaries, data classes, standards with editions and ASVS level, inputs received, inputs missing, assumptions.
- Adopt the brief's scope if given; otherwise derive it from changed files and `docs/ARCHITECTURE.md` and say so. Missing critical inputs → list which checks could not run.
- Audit only the user's project via static review and safe local checks; tools that install, use the network, or write files need approval first.

### Severity (use the scale from `threat-model-and-owasp.md`; justify likelihood and impact separately)
| Severity | Typical examples |
|---|---|
| `critical` | Cross-tenant read by any user; committed live cloud key; unauthenticated admin function |
| `high` | Missing object check on sensitive data; session not rotated at login; reachable vulnerable dependency with attacker input |
| `medium` | No rate limit on an expensive operation; sensitive header values in logs needing log access |
| `low` | Hardening, unreachable advisory, missing defence in depth |

- Map through the matrix in `threat-model-and-owasp.md`. Catastrophic impact that needs existing root is not `critical`: the precondition lowers likelihood.
- Never inflate theory; express uncertainty with the confidence field. Rate each finding on its own evidence; describe chains in impact.
- Open `critical`/`high` block completion until fixed and re-audited, or the user explicitly accepts the risk.

### Evidence standard
- Every finding cites file and line (or config item) plus the traced path: source, controls found or absent, sink. No location and no trace → drop it or turn it into a question.
- Safe checks are fine (project tests, rendered config, dependency tree, approved scanner); record command and result.
- Never include secret values, personal data, or internal hostnames (`<API_TOKEN>`); no exploit code or payload collections. The auditor describes a needed negative test; the implementer writes it.
- Separate **introduced** from **pre-existing** issues; pre-existing ones do not block this change unless it makes them reachable or worse.

| Confidence | Use when |
|---|---|
| `confirmed` | Path traced and no control seen, or a safe check showed it |
| `probable` | Code strongly indicates it; a framework default or deployed setting unverified |
| `needs verification` | Static review cannot settle it; state the test (dynamic, runtime, provider setting) |

### Finding format (security-auditor)
```
[severity] <title naming the defect, not the standard>
Location: <file:line or configuration>
Category: <OWASP A01:2025 / API1:2023 / confirmed CWE>
Evidence: <code path or check>
Impact: <what happens, to whom>
Likelihood: <preconditions and attacker capability>
Remediation: <specific change + how to verify: named test, re-scan, config check>
Confidence: confirmed | probable | needs verification
```
- Task-file row: `Severity | Source | Finding | Status`. The reviewer uses a different finding shape.

### Coverage and verdict
- OWASP coverage is one line per category: `evaluated, <result>`, `not applicable, <reason>`, or `not assessable, <reason>`, each tied to files. A generic checklist unrelated to the code proves nothing.
- List coverage gaps (what was not checked and why) and pre-existing issues separately from introduced findings.

| Verdict | Use when | Never |
|---|---|---|
| `fix required` | One or more open `critical` or `high` findings in scope | Downgrade to `pass` because a fix looks obvious |
| `pass` | No open `critical` or `high` in scope; still list coverage and gaps | Write "the system is secure" |
| `unable to audit` | Missing context, inaccessible files, or scope too large for real assurance; state exactly what is missing | Give a cursory "looks fine" |

### Verifying a fix
- Any source change voids earlier results for the affected area; re-audit that area, not only the finding.
- Mark a finding verified only on evidence: code reading, a passing negative test, or a clean re-scan. Also check the fix opened no new issue.

## Patterns & Pitfalls

```text
Bad:  [critical] Broken access control (OWASP A01)
      Evidence: share endpoint looks insecure.
      Remediation: improve authorization.

Good: [critical] Share endpoint does not check document ownership
      Location: src/routes/share.ts:37
      Category: OWASP A01:2025, API1:2023
      Evidence: handler loads the document by id and creates a link; no comparison with the
        session user or tenant; any authenticated user can share any document id.
      Impact: any user can read any tenant's documents through a generated link.
      Likelihood: any authenticated user, one request; exploitable now.
      Remediation: load by id plus tenant and owner, return 404 when absent; add cross-user and
        cross-tenant negative tests; re-audit the route.
      Confidence: confirmed
```

| Pitfall | Why it hurts | Do instead |
|---|---|---|
| Severity from impact alone | Everything becomes `critical` | State likelihood and impact, then map |
| Report lists only findings | False confidence in unexamined areas | Always state coverage and gaps |
| Introduced and pre-existing issues mixed | Blocks work for old problems or hides new ones | Two separate lists |
| Finding closed after a fix without re-audit | Fix may be incomplete or open a new hole | Re-audit the area with evidence |
| Title names the standard ("A01 issue") | Reader cannot tell the defect | Title the defect itself |

## Checks

- [ ] The scope statement lists inputs missing and assumptions, and names standards with editions.
- [ ] Each finding has category with edition, specific remediation with a verification step, and a confidence value.
- [ ] The verdict matches the verdict table, and pre-existing issues and coverage gaps are listed apart from findings.

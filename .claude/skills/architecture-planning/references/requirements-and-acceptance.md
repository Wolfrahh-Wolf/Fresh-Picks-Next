# Requirements and Acceptance Criteria

Rules for eliciting, writing, and verifying requirements and acceptance criteria for `docs/PRD.md` and task files; tool- and stack-neutral.

## Rules & Decisions

### Elicitation order
- Exhaust brief, `docs/PRD.md`, code, tests, and git history first; ask only what they cannot answer.
- Batch every blocking question in one message, each with a default ("Assuming X unless you say otherwise").
- Record each unconfirmed inference in an assumption register: ID, statement, confirmation path, owner.
- Elicitation is finished when every must-have has a testable statement, every conflict is quoted and escalated, and the rest is **open** with an owner.

| Gap | Technique | Example question |
|---|---|---|
| Goal unclear | Outcome, then "so that" once | "What can a user do after this ships that they cannot now?" |
| Vague quality word | Ask for a number and a screen | "What p95 would make search 'too slow', on which page?" |
| Scope edge | Ask for the nearest thing that is out | "Existing accounts too, or new only?" |
| Edge cases unknown | Walk the lifecycle | "What if the user submits twice or the email exists?" |
| Existing behavior unclear | State the observed fact | "Export drops empty-date rows today. Intended?" |

### Ambiguity rewrites
| Pattern | Before | After |
|---|---|---|
| Vague degree | "Search should be fast" | "NFR-009: Search shall return in <=800 ms at p95 on a 1M-record index, measured at the API." |
| Unbounded | "Large uploads" | "FR-021: The system shall accept JPEG/PNG/WebP up to 10 MB." |
| Escape wording | "as needed", "if possible" | State the trigger or delete the clause |
| Compound | "validates and stores and notifies" | Split into three IDs |
| Passive, no actor | "The record is deleted" | Name who deletes it and when |
| Comparative, no baseline | "faster", "improved" | Baseline value and target value |
| Undefined term | "active user" | Glossary entry with a testable definition |

### Requirement rows
- Prefixes: `FR` function, `NFR` quality, `CON` constraint (cite source), `IF` interface, `DR` data/retention, `BR` business rule. IDs are never renumbered or reused.
- Use one modal convention per project (`shall` binding, `should` needs a priority and reason). Match the existing docs.
- EARS forms: ubiquitous "The X shall Y"; event "When T, the X shall Y"; state "While S, ..."; unwanted "If C, then the X shall Y"; optional "Where F, ...".
- Required attributes: ID, one-sentence statement, priority (Must/Should/Could/Won't), source, verification (test, inspection, analysis, demonstration), status. Only the user sets `approved`.

### Quality targets
- Every `NFR` needs metric, target, measurement condition, and method, for example "p95 < 300 ms at 200 req/s on the reference environment, load test".
- Derive targets from measured traffic or a stated business need; if neither exists, mark **open** with an owner. Never invent thresholds.
- Conflicting qualities (security vs friction, encryption vs search) are recorded as a trade-off with both quoted and escalated, never silently resolved.

### Acceptance criteria
| Format | Use when |
|---|---|
| Checklist line `(FR-040) ...` | One simple single-step check |
| Given/When/Then | Behavior depends on state, with trigger and outcome |
| Decision table | Many input combinations |
| Measured threshold | Quality attribute |

- Observable means visible at a boundary (response, UI, stored result a user sees), not internal state.
- Given sets state, When is one action, Then asserts one outcome. Several Whens means several scenarios.
- Cover each category or mark it **open**: invalid input, boundary (limit and limit+1), empty/null, duplicate/retry, permission (other user's data), wrong state, concurrency, dependency failure, time (expiry, DST), data change (existing records).
- Prefix each criterion with its requirement ID so it can be traced and pruned.
- Weakening a criterion to make a task pass is a defect: escalate, and only the user approves the change.

## Patterns & Pitfalls

```text
Bad:  Login works. Errors are handled gracefully. Upload is fast.
Good: (FR-012) Given a locked account, when the owner submits the correct password,
      then the response is 423 and no session cookie is set.
      (FR-014) Submitting an empty form returns 422 naming each missing field.
      (NFR-004) A 10 MB upload shows "Done" within 5 s for 95% of attempts on the reference network.
```

| Pitfall | Effect | Fix |
|---|---|---|
| Happy path only | Failure behavior decided by accident in code | Add error, boundary, permission cases or mark **open** |
| Criteria describe implementation ("row inserted in `orders`") | Unverifiable from outside, locks design | "Order appears in history with status Paid" |
| UI-procedural steps ("click Save") | Breaks on every UI change | Declarative domain wording |
| Same text under Given and Then | Step matchers collide | Reword so each text has one meaning |
| Silent rewrite of existing requirements | Author cannot see what changed | Report defect with ID, quote, and rule broken |
| Adding "helpful" extra requirements | Scope grows without consent | Raise as a numbered open question |

```gherkin
# Good: one behavior, declarative, concrete data, boundary pair
Scenario Outline: Upload size limit (FR-021)
  Given a signed-in member
  When the member uploads a <size> JPEG
  Then the upload is <result>
  Examples:
    | size          | result                    |
    | 10 MB         | accepted                  |
    | 10 MB + 1 B   | rejected with error 413   |
```

### Writing criteria into a task file
- Put criteria under the task's `Acceptance criteria` heading as `- [ ] (FR-021) ...`; each line is checkable by someone who did not write it.
- Quality criteria name the load, data, and environment; "p95 < 300 ms" with no load profile is incomplete, so mark it **open**.
- Definition of done for a requirement: criteria pass, verification method run, evidence recorded, status moved by the user only.

## Checks

- [ ] No vague, unbounded, compound, or passive statements remain; terms are in the glossary.
- [ ] Every `NFR` has metric, target, condition, and method, or is **open**.
- [ ] Every criterion maps to an ID, is observable, and each requirement has a non-happy-path case.

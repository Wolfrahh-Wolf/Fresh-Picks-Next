# Test Design and Doubles

Case-selection techniques (classes, boundaries, decision tables, states, properties) and test doubles, fixtures, clocks, and randomness for Jest 30, Vitest 5, pytest 9, `unittest.mock`, Hypothesis 6, fast-check; mock reset/restore semantics changed across majors, so confirm with context7 (unverified for your version).

## Rules & Decisions

### Deriving cases
- List inputs and outputs, classes per input (including invalid), boundaries, then interacting conditions (decision table) or history (state model). Every case traces to a criterion or a named risk; if the criterion is silent (what happens at 35.5, at exactly 10 MB), mark it open and ask, never assert a guess.
- One representative per equivalence class, plus on, just-inside, and just-outside each ordered boundary (two-sided range: up to six cases; one-sided: three). Inclusive versus exclusive is a requirement question.
- Always probe: sizes (0, 1, limit, limit+1), empty/single/many collections, expiry instant ±1 unit, month ends, leap day, DST, money in integer minor units, Unicode, whitespace-only, double submit, stale data, wrong role, other tenant's data, pre-change records.

| Technique | Use when | Cases |
|---|---|---|
| Decision table | Several conditions combine | One per row (2^n; merge only provably irrelevant conditions with a dash); unfillable row = open question |
| State transitions | Behavior depends on history | Every valid transition, plus invalid events in risky states (cancel after ship, pay twice) |
| Pairwise | Inputs multiply (browser x role x locale) | Every value pair once; heuristic, not a guarantee; state what you skipped |
| Error guessing | Always, weighted by risk | Payments, auth, personal data, migrations get more cases |

### Property-based tests
Use for whole-domain rules (parsing, encoding, normalizing, money arithmetic) where the rule can be stated without re-implementing the function; skip for business examples and slow tests.

| Shape | Statement |
|---|---|
| Round trip | `decode(encode(x)) == x` |
| Invariant | Sort keeps length and elements |
| Idempotence | `f(f(x)) == f(x)` |
| Oracle | Fast result equals trivially correct slow version |
| Metamorphic | Adding an item raises the total by its price |

- Record the seed or shrunk counterexample and pin it as a plain example (`@example("")` in Hypothesis; seed/path in `fc.assert` parameters). Constrain generators to the domain instead of filtering most inputs away. Keep `numRuns` modest in routine suites. fast-check integer ranges take a constraints object (`fc.integer({ min: 0, max: 100 })`); confirm for the installed major.

### Real or double
Default real. Replace only when the collaborator is slow, non-deterministic, side-effecting (email, charge, writes outside temp), unavailable, or its failure is hard to trigger. Order: real, then fake (working in-memory), then stub (canned input), then spy/mock only when the outgoing call is the specified behavior.

| Kind | Verifies calls | Use |
|---|---|---|
| Dummy | No | Fills a signature |
| Stub | No | Controls input (rate, user record) |
| Spy | After the fact | Check an outgoing message happened |
| Mock | As the assertion | The interaction is the behavior |
| Fake | Usually no | In-memory repository, outbox, fake clock |

- Never mock: the unit under test, pure functions, value objects, private helpers, or a large third-party client at full surface (wrap it in an adapter you own, double the adapter, test the adapter once against the real library at a higher level).
- Prefer outcome assertions over calls; assert only the arguments that matter; no "called N times" or call order unless the spec says so. Stub data must look real: correct types, edge values, the real error types.
- Keep doubles honest: Python `create_autospec`, `patch(..., autospec=True)`, `spec_set`; TypeScript doubles typed against the real interface; `spyOn` on a real object over a free-standing `fn()`; share a contract test between the fake and the real implementation. A fake needing its own tests means use the real dependency one level up.

### Runner mechanics and traps
| Runner | Trap | Rule |
|---|---|---|
| Jest | `jest.mock` is hoisted; factory may only use out-of-scope variables named `mock*` | Use `jest.requireActual` for partial mocks |
| Jest | `restoreAllMocks` restores only `spyOn` mocks; assigned `jest.fn()` leaks | `spyOn`, or config `restoreMocks`/`resetMocks`/`clearMocks` |
| Vitest | `vi.mock` hoisted; factory runs before top-level code | `vi.hoisted(() => ({ fn: vi.fn() }))`; partial: `importOriginal` |
| Vitest | `vi.setSystemTime` and `vi.stubGlobal` persist across tests | Reset in `afterEach`, or `unstubGlobals`/`vi.unstubAllGlobals()` |
| Vitest | `spyOn` on a module export does not redirect calls inside that module | Inject the dependency or mock the module |
| pytest | Patched where defined, not where looked up | `monkeypatch.setattr(notify, "send_email", fake)` in the importing module |
| pytest | `monkeypatch.setattr("pkg.mod.name", v)` raises if missing | `raising=False` only when intended |
| `unittest.mock` | Wrong-signature calls pass on bare `Mock` | `create_autospec`; `AsyncMock` for coroutines |

Everything a test changes (patches, spies, fake timers, env, globals, temp files, handlers) must be undone by the framework mechanism (config option, fixture teardown, `monkeypatch`, `afterEach`), not a reset at the end of the body, which a failure skips.

### Fixtures, clocks, randomness
- Inline the values that explain the expectation; builders/factories with overrides for the rest (`makeOrder({ isMember: true })`); minimal data (one user, one order); no shared mutable fixtures at module or session scope; fake values (`sam@example.test`), never real data or secrets. Setup longer than the test means too many collaborators.
- Time: inject a clock (`now()` or clock object) first; fake runtime timers only when code reads `Date.now()` or `setTimeout` directly. Pin the zone; test expiry one unit before, at, and after; use async advance variants for promise-based code; never compute `now` in the test with the same call the code makes.
- Randomness and ids: inject the generator; assert length, range, uniqueness; normalize generated ids and timestamps before whole-object comparison.
- Network safety net: a pytest autouse fixture or a Jest/Vitest setup file that fails any real outbound request in unit tests.

## Patterns & Pitfalls

```ts
// Bad: asserts internals; passes when the hash call happens even if the result is wrong
const repo = { save: jest.fn(), findByEmail: jest.fn().mockResolvedValue(null) };
await new UserService(repo as any, hasher as any).register('sam@example.test', 'pw');
expect(repo.save).toHaveBeenCalledWith({ email: 'sam@example.test', password: 'h' });

// Good: in-memory fake, outcome assertion
const users = new InMemoryUsers();
await new UserService(users, new FakeHasher()).register('sam@example.test', 'correct horse');
expect((await users.findByEmail('sam@example.test'))!.passwordHash).not.toBe('correct horse');
```

```python
# pytest: patch where looked up, signature-bound
fake_send = create_autospec(mailer.send_email, return_value=True)
monkeypatch.setattr(notify, "send_email", fake_send)
notify.notify_owner("owner@example.test", "Plan")
fake_send.assert_called_once_with("owner@example.test", subject="Plan updated")
```

| Pitfall | Fix |
|---|---|
| Expected value computed with the production formula | Hand-computed literal |
| Parametrizing unrelated behaviors into one table | One behavior per test or table |
| Property that copies the implementation | Round trip, invariant, or oracle |
| Unrecorded property seed | Pin the counterexample as an example test |
| Fake timers left on | Restore in `afterEach` or fixture teardown |

## Checks

- [ ] Every class has a case, every ordered boundary has on/inside/outside cases, open questions are listed.
- [ ] Each double has a stated reason, is bound to the real signature, and restores automatically.
- [ ] Time and randomness come from an injected source or a restored fake; no live network.
- [ ] Mocking APIs were confirmed against the installed major version.

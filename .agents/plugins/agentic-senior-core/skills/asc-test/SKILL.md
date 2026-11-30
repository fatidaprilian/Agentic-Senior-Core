---
name: asc-test
description: >
  Trigger this skill when the user is: debugging errors or crashes, investigating bugs, writing unit/integration/E2E tests, UAT checklists, AI evals, or fixing flaky tests. Also trigger when user says: "write a test", "TDD", "fix this bug", "why is this failing", "error 500", "flaky test", "E2E test", "playwright", "AI eval", "LLM eval", "UAT", "regression test", "contract test", "fitness function", "bikin tes", "tes konsistensi", "cegah drift", "benerin bug", "kok error", "kenapa gagal", "tes gagal terus". Also trigger on files matching: `*.test.*`, `*.spec.*`, `tests/*`, `__tests__/*`, or `e2e/*`.
---

# Testing, TDD & Verification (`asc-test`)

Enforces reproduction-first bugfixing, small verified test increments, root-cause debugging, and fresh runner verification before claiming fixes or features work.

---

## 1. Test-Driven Development Protocol

> **Core protocol:** Bugfixes require a failing reproduction test before editing production code. For new features, build in small, steady, test-verified increments (write tests first when contracts are clear, or immediately alongside each small unit; deferring testing until the end is disallowed).

Follow the Red-Green-Refactor cycle across focused increments:
1. **RED:** Write a minimal failing test (mandatory before touching production code on bugfixes; preferred for new contracts). Run it and confirm it fails for the expected reason.
2. **GREEN:** Write the minimum production code necessary to make the test pass.
3. **REFACTOR:** Clean up code structure while keeping the test suite green.

---

## 2. Verification Gate & Reference Loading

Reference paths below are relative to this skill's directory (`.../skills/asc-test/`); prepend its folder path when calling `read_file`.

1. **Load Matching Reference First:** Before debugging unfamiliar failures, writing new test suites, or auditing test quality, read the matching tier reference (skip reference loading only when adding a routine assertion to an existing test file whose pattern is already clear):

### Core References (Load First)
| Testing Domain / Trigger | Mandatory Reference Path |
|---|---|
| Debugging runtime errors, 500 crashes, or unknown failures | `references/systematic-debugging.md` |
| Writing unit tests / Red-Green-Refactor cycle | `references/tdd-cycle.md` |
| Behavior testing, boundary isolation & mocking | `references/test-design.md` |
| Bug reproduction, root-cause verification & regression proof | `references/regression-proof.md` |

### Specialized / Opt-In References
| Specialized Domain | Mandatory Reference Path |
|---|---|
| API contract compatibility (OpenAPI/Pact) & DB migration round-trips | `references/contract-and-migration.md` |
| Concurrency idempotency, fault injection & pool exhaustion resilience | `references/resilience-chaos.md` |
| Generative property invariants & boundary fuzzing | `references/property-testing.md` |
| Mutation testing on critical billing, auth, or state-machine code | `references/mutation-testing.md` |
| Latency budgets, k6 soak & concurrency load testing | `references/performance-budgets.md` |
| Playwright E2E, `@axe-core/playwright` a11y & multi-user contexts | `references/e2e-playwright.md` |
| Acceptance criteria, UAT checklists & edge case quads | `references/uat.md` |
| Flaky tests, timing race conditions & bounded repeat stress checks | `references/flaky-tests.md` |
| AI / LLM feature evaluations, golden datasets, `pass^k` & judge calibration | `references/ai-evals.md` |

Load the matching reference before writing new assertions or declaring test claims.

2. **Never make a claim regarding test status without fresh execution evidence:**

```
┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐
│ 1. IDENTIFY CMD  │ ───► │  2. RUN FRESH    │ ───► │ 3. CONFIRM CLAIM │
└──────────────────┘      └──────────────────┘      └──────────────────┘
Locate exact test         Execute runner, read      State pass/fail with
command in project        exit code directly        raw exit code & logs
```

1. **Identify the Command:** Determine the exact test command from `package.json`, `Makefile`, `pytest.ini`, or project manifests.
2. **Execute Fresh:** Run the command in the current turn. Past execution results or assumptions are invalid.
3. **Confirm Claim:** Read the raw exit code and failed assertion count before reporting results.

---

## 3. Rationalization Prevention Table

| Rationalization | Fallacy | Operational Rule |
|---|---|---|
| *"The change is too trivial to test."* | Trivial changes cause silent regressions. | Write the test. If it takes 2 minutes to write the fix, it takes 2 minutes to write the test. |
| *"I'll write tests after the whole feature is done."* | Deferred testing mirrors implementation bugs. | Verify each small increment with automated tests before moving on, and always write a failing reproduction test before editing production code on bugfixes. |
| *"It's just UI / frontend wiring."* | Visual wiring has state logic. | Form validation, button states, and error handling are pure logic and testable. |
| *"Mocking this dependency is too hard."* | Architecture smells. | Difficulty in testing indicates tight coupling. Extract pure functions or use in-memory fakes. |
| *"Tests take too long to run."* | Slowness masks bugs. | Run the focused sub-suite during development; run the full suite before handoff. |

---

## 4. Testing Decision Tree

Select the lowest testing tier that validates the requirement:

```
                       Is this pure business logic or algorithm?
                                     │
                     ┌───────────────┴───────────────┐
                    YES                              NO
                     │                               │
             ┌───────────────┐        Does it involve database, cache, or HTTP APIs?
             │ 1. UNIT TEST  │                       │
             └───────────────┘               ┌───────┴───────┐
                                            YES              NO
                                             │               │
                                     ┌───────────────┐   Does it involve browser UI or
                                     │2. INTEGRATION │   multi-step user journeys?
                                     └───────────────┘       │
                                                     ┌───────┴───────┐
                                                    YES              NO
                                                     │               │
                                             ┌───────────────┐ ┌───────────┐
                                             │ 3. E2E (TEST) │ │  4. UAT   │
                                             └───────────────┘ └───────────┘
```

---

## 5. Verification & Handoff Sweep

Before declaring any coding or testing task complete:
1. **Reference Compliance:** Confirm constraints from the loaded `references/*.md` file were applied.
2. **Regression Proof:** For bugfixes, confirm the test failed without the fix and passes with it.
3. **Whole-Suite Run:** Execute the full test suite (`ascx npm test` or project test runner); confirm exit code 0.
4. **No Assertions Weakened:** Verify no existing test assertions were deleted or commented out to simulate success.
5. **Mutation Sanity:** For critical authorization or business logic, verify tests catch condition inversion.
6. **Hermetic State:** Ensure tests clean up temporary files, database records, and environment variables.


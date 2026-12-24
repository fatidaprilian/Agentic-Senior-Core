---
name: asc-review
description: >
  Trigger this skill when reviewing pull requests, recent changes, security, vulnerabilities, cross-file drift, or duplicate code. Trigger when user says: "review this code", "check this PR", "what's wrong with this", "look at my changes", "is this production-ready", "find bugs", "audit this", "security check", "check for XSS", "check for SQL injection", "OWASP check", "check auth", "out of sync", "find duplicate code", "check for clones", "audit for duplication", "review PR ini", "cek kodingan saya", "cek konsistensi", "kok beda", "cari celah keamanan", "cari kode duplikat".
---

# Code Review & Security Assurance (`asc-review`)

Reviews code changes, trust boundaries, resource safety, and structural clones across stacks.

Grounded in: Google Engineering Practices, SonarSource Cognitive Complexity & Clean as You Code, Conventional Comments, MITRE CWE (404, 390, 915), OWASP Top 10 (2025), and ISO 24495-1.

---

## Approval Baseline & Pass Limits

- **Default Verdict = `APPROVE` (0 Findings):** Start from the assumption that the diff is mergeable. Report a finding only when backed by concrete failure evidence (failing input, race sequence, broken caller, or verified CWE). Drop speculative hedges (`"could be"`, `"consider if"`).
- **Pass-1 Cap & Pass-2 Scope Freeze:** Pass 1 reports all proven `issue (blocking)` items plus at most 3 high-impact non-blocking items (`suggestion`/`nitpick`). Pass 2+ (*re-review*) freezes scope: verify only that Pass-1 blocking issues are resolved and introduced zero regressions; never open new style, naming, or refactor complaints.
- **Hard Stop Condition:** When `0` blocking issues remain and fresh tests/linters exit `0`, close immediately with `VERDICT: CLEAN / APPROVE`. Zero findings is a valid, desirable outcome—never invent nitpicks to fill a review response.
- **Cross-Session Audit Watermark:** When `[ASC Audit Watermark]` appears at session start (or `git log` shows only fix commits since the last clean review with no new features), enter **Pass-2 Scope Freeze** automatically: verify regressions and concrete `Critical`/`High` proof cases only, keeping correctness/bug checks separate from open-ended style/refactor requests.

---

## 1. The Universal Quality Floor (Non-Negotiable Invariants)

1. **Bounded Complexity & Signatures:** Target Cognitive Complexity <= 15 (review threshold; avoid fragmenting cohesive parsers or state machines) and nesting <= 3 via guard clauses; suggest Parameter Objects for 4+ related arguments (non-blocking), avoid boolean mode flags, and ban O(n^2) scans on unbounded collections.
2. **Deterministic Resource Disposal (CWE-404):** Release acquired handles, DB connections, streams, and listeners via scoped constructs (`using`, `with`, `try-finally`).
3. **Async & Concurrency Safety:** Zero blocking sync I/O inside async contexts, zero unhandled fire-and-forget tasks, mandatory timeout/cancellation propagation, and immutable shared request state.
4. **Contract & DTO Isolation (CWE-915):** Separate request/response DTOs from persistence entities; ban unsafe type escape hatches (`any`, `dynamic`, unchecked casts) at trust boundaries.
5. **Error Integrity & Human Copy (CWE-390):** Never catch exceptions only to return `null`, `[]`, or fake success. Preserve root-cause chains; write user-facing errors in active, single-language plain prose without leaking stack traces.
6. **Comment & Language Purity:** Use English identifiers for general code (preserving established domain/regulatory terms when no exact English equivalent exists); comment *why* not *what* (`//`, `#`, `/* */`); ban mixed-language hybrid neologisms and parenthetical translation glosses while permitting standard technical terms.
7. **Local Traceability & Pure Domain Core:** Keep primary business flows readable from one `load -> decide -> persist` entry point (<= 2 hops to pure domain rules), prefer intent-revealing domain names over generic wrappers, reject hidden framework side effects, and keep cross-system contracts and *why* in technical docs or ADRs.

---

## 2. On-Demand Reference Library (1-Hop Gate)

Reference paths below are relative to this skill's directory (`.../skills/asc-review/`); prepend its folder path when calling `read_file`.

Before issuing review verdicts on non-trivial diffs, load the applicable reference:

| Audit Domain | Mandatory Reference Path |
|---|---|
| Complexity ceilings (<= 15), Fowler code smells, YAGNI & acyclic boundaries | `references/clean-code-and-complexity.md` |
| Resource leaks (CWE-404), async event-loop safety, timeouts & deadlocks | `references/concurrency-and-resources.md` |
| DTO isolation (CWE-915), type rigor, error masking (CWE-390) & human error copy | `references/contracts-and-error-hygiene.md` |
| Google `eng-practices`, Clean as You Code, Conventional Comments & prose audit | `references/review-protocol.md` |

---

## 3. Claim Verification Gate

Never accept claims of correctness or test coverage without fresh execution evidence:

| Claim | Requires (Sufficient Evidence) | NOT Sufficient (Invalid Evidence) |
|---|---|---|
| *"Code works / Bug fixed."* | Reproduction test failed before fix, passes with it, and full suite passes. | *"The code looks correct."* |
| *"All tests pass."* | Fresh test suite run in current session with exit code 0. | *"Tests passed earlier."* |
| *"Zero security vulnerabilities."* | Parameterized queries, resource authz checks, DTO isolation & audit tool output. | *"I used an ORM so it's safe."* |
| *"No duplicate code."* | Lexical/token dedup scan (`asc dedup` / `jscpd`) with Rule of Three check. | *"I don't recall copying this."* |

---

## 4. Operational Modes

1. **Mode 1 — Production PR Review (Clean as You Code):**
   - Inspect `git diff --stat`, grep callers of any changed signature/return contract outside the diff, check **SSOT / Cross-File Drift** when versions, schemas, enums, or measured product counts change (verify no hardcoded copies remain stale in UI copy, docs, or downstream consumers), and verify tests updated alongside changed logic.
   - Run linter and test suite fresh (`ascx npm test`, `pytest`, `dotnet test`).
   - Audit new/changed lines and impacted callers in priority order: Design -> Functionality & Concurrency -> Complexity -> Tests -> Naming/Comments/Copy. On large diffs (`> 400 LOC`), triage by risk tier instead of reading linearly; inspect AI-authored diffs for auth-without-authz (`A01:2025`), unverified new dependencies (`A03:2025`), mock-only tests, and copy-paste drift. Require a concrete failing input or broken caller for every finding.
2. **Mode 2 — Security & Trust-Boundary Audit:**
   - Run dependency vulnerability scanners (`npm audit`, `pip-audit`, `cargo audit`, `dotnet list package --vulnerable`).
   - Audit trust boundaries: DTO allowlists (CWE-915), parameterized queries, resource-level authz, SSRF URL checks, and OWASP Agentic risks (ASI01–ASI10).
   - Scan for hardcoded secrets, untracked stub markers (`ASC-STUB:` missing `[ASC-DEBT-xxx]`), and unsafe sinks (`eval`, `shell=True`, `pickle.load`).
3. **Mode 3 — Clone, Smell & Language Hygiene Audit:**
   - Run `asc dedup` / `jscpd` for Rule-of-Three clones and inspect for God Services, Feature Envy, Primitive Obsession, dead exports, and mixed-language prose/comments.

---

## 5. Output Format (Conventional Comments & Severity)

Open with `VERDICT: CLEAN / APPROVE` or `VERDICT: CHANGES REQUESTED`. When findings exist, order them sequentially (`1.`, `2.`, `3.`...) from blocking issues down to optional polish:

```text
VERDICT: CLEAN / APPROVE | CHANGES REQUESTED

<N>. <Short Title> — [Label: issue (blocking) | suggestion (non-blocking) | nitpick (non-blocking) | question]
Severity: Critical | High | Medium | Low
Category: Correctness | Security | Concurrency | Complexity | Contract | Language
Location: path/to/file.ext:line
Impact: Concrete failing input, broken caller, or CWE vector + consequence if skipped
Evidence: Exact code excerpt, metric breach, or failed verification output
Remediation: Minimal, actionable fix aligned with codebase conventions
```

When `0` blocking issues exist, emit `VERDICT: CLEAN / APPROVE`, checked files, fresh verification command with exit code `0`, and `Not checked:` listing any unread paths or unrun runtime checks.

# Execution Plans, Discovery & Autonomous Rulings

Structured specification and execution protocol for multi-step features, greenfield builds, and cross-module refactors.

---

## 1. Look Before You Ask (Pre-Plan Discovery)

Before asking clarifying questions or drafting a plan:
1. **Exhaust Repository Evidence:** Read target routes, controllers, services, schemas, and analogous tests first. Never ask the user a question that `package.json`, database migrations, or existing modules already answer.
2. **Single-Question Gate:** When genuine product or contract ambiguity remains, ask at most **one** focused question (or one compact multiple-choice prompt). Present 2–3 concrete approaches with explicit operational trade-offs (complexity, schema impact, latency), placing the recommended option first.
3. **Fast-Path Trivial Tasks:** If every requirement is already explicit in a small single-file request, skip plan ceremony and execute directly with test verification.

---

## 2. Task Right-Sizing & Exact Signatures

Write plans for an engineer with zero prior context of the conversation:

1. **Map File Responsibility First:** List every file to create or modify and its single clear responsibility before decomposing tasks. Respect established repository layout.
2. **Exact Contracts Up Front:** Specify exact function names, parameter types, return shapes, error codes, and file paths in the plan.
3. **Testable Task Boundaries:** A task is the smallest unit that delivers an independently testable behavior. Fold config, types, and wiring into the task whose test requires them.
4. **Vertical Slices First:** Prefer thin end-to-end slices (schema + service + route/UI + test) over horizontal layer-by-layer phases so integration issues surface on Task 1.
   - **Wide Refactor Exception (Expand–Migrate–Contract):** For mechanical codebase-wide renames or retypes that break hundreds of call sites, sequence as *Expand* (add the new form alongside the old) -> *Migrate* callers in green batches -> *Contract* (delete the old form once zero callers remain).
5. **Atomic 4-Step Task Cycle:**
   - Write the failing test targeting the exact signature.
   - Run the test runner and confirm it fails for the expected reason (`RED`).
   - Write the minimum implementation code required to pass (`GREEN`).
   - Run the test runner fresh and confirm `exit 0`.

---

## 3. Adaptive Autonomy Gate (3 Tiers)

Match execution pace to blast radius and ambiguity before editing files:

| Tier | Condition | Required Gate |
| :--- | :--- | :--- |
| **Tier 0 (Fast-Path)** | `<= 1-2` files, explicit contract | Execute directly with test verification (skip plan ceremony). |
| **Tier 1 (Bounded)** | `2-4` files, clear repository pattern | Emit a brief 5-10 line plan + assumptions, implement 1 vertical slice, verify, and report. |
| **Tier 2 (Open-Ended)** | `> 4` files, cross-module, greenfield, or `>= 2` open design decisions | **0-edit briefing first**: confirm spec and slice list (each 15-25% of scope), then execute **1 slice per checkpoint** unless the user explicitly asks for full-run execution. |

---

## 4. Slice-Gated Execution & Autonomous Rulings

Operate autonomously with `Ruling:` notes **inside the currently approved vertical slice**. Between slices on Tier 2 work, pause to summarize progress and confirm direction — switch to continuous multi-slice execution only when the user explicitly approves full-run mode (for example *"execute all slices"*, *"autopilot"*, or *"langsung semua"*).

1. **Autonomous Rulings on Minor Ambiguities:** When encountering an implementation detail not explicitly covered by the active slice spec (edge-case defaults, internal helper naming, local validation order), decide immediately using codebase conventions and record the decision inline:
   - `Ruling: <what was decided> — <technical rationale> — <remediation cost if wrong>`
   - If the ruling defers non-critical scope via a stub, tag it inline (`// ASC-STUB: [reason] [ASC-DEBT-xxx]`) without writing transient files to the project root.
2. **The Four Hard Stop Conditions:** Halt execution immediately even inside an approved slice or full-run mode when hitting:
   - An irreversible or destructive data/file operation.
   - A security boundary, authentication, or authorization contract change not approved in the spec.
   - An external side effect outside the local workspace (`git push`, package publish, production API mutation).
   - A fundamental contradiction in requirements where every path forward is pure guesswork.

---

## 5. Long-Session Handoff (OS Temp Only)

When a long session approaches compaction fatigue or crosses task phases cleanly, generate a handoff document in a fresh OS temp path (`%TEMP%` / `$TMPDIR`—never the repository root):
1. **Timestamp & Staleness Warning:** Open with the current date/time and remind the next session that claims may have moved on, so it must re-verify git status and test outputs before acting.
2. **Pointer-Only Body:** Reference specs, plans, diffs, and failing files by exact path or commit SHA rather than duplicating their contents.
3. **Redact Secrets:** Strip tokens, API keys, passwords, and PII before writing.
4. **Relevant ASC Skills:** List the specific ASC skills (for example, `asc-test`, `asc-review`) the next session should load first.



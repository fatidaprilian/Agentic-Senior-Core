# Code Review Protocol, Clean as You Code & Language Hygiene

Operational workflow for conducting fast, objective code reviews grounded in Google Engineering Practices (`google/eng-practices`), SonarQube Clean as You Code, Conventional Comments (`conventionalcomments.org`), and ISO 24495-1 Plain Language.

---

## 1. Google Standard of Code Review & Clean as You Code

1. **Progress Over Perfection:** Approve a change list (PR) once it measurably improves overall system code health, even if minor optional polish remains. Never hold up delivery for subjective preferences not backed by project standards.
2. **Audit Priority Order:** Inspect changes in strict descending order of operational impact:
   1. **Design & Architecture:** Boundary separation, dependency direction, module cohesion, **Local Traceability Check** (primary input -> business decision -> side effects -> failure path readable within <= 2 hops without wrapper chains or hidden framework magic), and zero YAGNI bloat.
   2. **Functionality & Concurrency:** Edge cases, async safety, resource disposal, null/boundary handling, transaction atomicity.
   3. **Complexity & Maintainability:** Cognitive complexity <= 15, nesting <= 3, zero Rule-of-Three duplication.
   4. **Tests:** Meaningful happy-path and failure-mode assertions matching changed behavior (no mocked units under test or relaxed assertions).
   5. **Naming, Comments & Copy:** Intent-revealing domain identifiers (no generic `process`/`handle`/`Manager`/`Helper` names on domain flows), rationale-only comments, documentation boundary alignment (*what/how* in code/tests, *why* and cross-system flows in docs/ADRs), and single-language purity.
3. **Clean as You Code (New-Diff & Caller Focus):** Apply strict blocking gates to added/modified lines and any untouched caller broken by a changed signature, return value, or contract (grep callers before approval). Pre-existing debt untouched by the PR should be logged separately (or tagged when deferred) rather than blocking unrelated bug fixes or features.
4. **Large-Diff Triage (`> 400 LOC`):** Defect detection drops sharply past ~400 changed lines. When reviewing large diffs, triage by risk tier (DB migrations & schemas -> auth/DTO boundaries -> concurrency & transactions -> domain logic -> UI/wiring) rather than inspecting line-by-line from top to bottom or flooding output with minor style nitpicks.
5. **AI-Authored Diff Blind Spots:** Treat high-velocity AI-generated diffs as unverified drafts that frequently compile and pass happy-path tests while hiding defects: check explicitly for *auth-without-authz* (authenticated routes missing object/tenant ownership checks, `A01:2025`), unverified new packages (slopsquatting, `A03:2025`), tests that assert only mock interactions instead of real contracts, and copied helper blocks accumulating across files.
6. **Two-Axis Review Mode (Large or Spec-Backed PRs):** Evaluate **Standards** (repo conventions and maintainability smells, where project standards override generic taste) and **Spec** (missing requirements, scope creep, or mismatched behavior citing exact spec lines) in separate, unmerged passes or isolated subagents so clean style never masks spec divergence.

---

## 2. Conventional Comments Classification

Label every review finding explicitly so authors know immediately what blocks merge and what is optional:

| Label | Meaning & Merge Impact | Example |
|---|---|---|
| `issue (blocking)` | Correctness bug, security risk, resource leak, CWE violation, or missing critical test. Must be resolved before merge. | `issue (blocking): Unclosed database stream in export handler (CWE-404); wrap in a scoped using/finally block.` |
| `suggestion (non-blocking)` | Concrete architectural or readability improvement with rationale. Author may adopt or defer. | `suggestion (non-blocking): Extract these 4 filter arguments into a QueryOptions object to keep signatures readable.` |
| `nitpick (non-blocking)` | Trivial formatting, naming polish, or optional simplification. Never blocks merge. | `nitpick (non-blocking): Rename tmpVal to normalizedTotal for clarity.` |
| `question` | Request for clarification when intent or operational constraints are unclear from the diff. | `question: Does this retry loop share an idempotency key with the upstream payment webhook?` |

### Concrete-Case Gate & Triage Output

- **No Case, No Finding:** Every blocking issue or suggestion must cite a concrete input, race sequence, or broken caller causing wrong behavior; ban vague style taste or `"consider..."` noise.
- **Numbered Findings & Consequence:** Number findings sequentially (`1.`, `2.`, `3.`...) across severity groups and state what breaks if skipped so authors can act selectively (for example, *"fix 2 and 4"*).
- **Mandatory `Not checked:` Footer:** Close every review with a `Not checked:` line naming unread modules or unexecuted runtime checks.

### Re-Review Scope & Termination

- **Approve-by-Default Framing:** Treat merge approval as the baseline; require falsifiable evidence before downgrading to `CHANGES REQUESTED`.
- **Concrete Proof Rule:** Every `Critical` or `High` finding must cite a concrete triggering input, broken caller (`file:line`), or failing test case; drop speculative phrasing automatically.
- **Pass-1 / Pass-2 Freeze & Escalation:** Pass 1 = full audit (all blocking + max 3 non-blocking); Pass 2 = verify Pass-1 fixes + check regressions only (scope frozen — zero new nitpicks or refactors). If a blocking fix still fails on Pass 2, halt the loop and escalate the design decision to the author.
- **Cross-Session Convergence & Audit Separation:** A clean `0`-finding review is complete, not lazy. Separate *correctness/security audits* (require execution-backed proof: triggering input, trace, or failing test) from *open-ended refactor/polish* (opt-in only). When `[ASC Audit Watermark]` signals the current commit already passed review in a prior session without new feature diffs, start directly in Pass-2 Scope Freeze (`Critical`/`High` proven blockers and regressions only).
- **Clean Exit Template:** When `0` blocking issues exist and verification passes, emit:

```text
VERDICT: CLEAN / APPROVE
Checked: <files/diff>
Verified: <command> (exit code 0)
Not checked: <unread modules or unrun checks, or "none">
```

### Human-Tone PR Review Comments

Write review comments as a direct colleague rather than a template generator:
- Skip ritual praise (`"Great job overall!"`, `"This is a solid PR that..."`) and generic AI filler (`"comprehensive"`, `"robust"`, `"seamless"`).
- State the concrete failure scenario first, then give the smallest fix or alternative.
- Ask concise questions when design trade-offs are genuinely ambiguous rather than dictating taste.

---

## 3. Language Purity & Human-by-Design Hygiene Audit

Audit all comments, identifiers, error strings, UI labels, and documentation across the diff:

- **English Identifiers Everywhere (With Domain Exceptions):** Keep class, function, variable, and file names in English without emojis for general technical code; preserve established repository domain/regulatory terms (`NPWP`, `PPh21`) when no exact English equivalent exists.
- **Comment *Why*, Never *What* (`//`, `#`, `/* */`):** Reject decorative ASCII banners (`// =====`, `# =====`), procedural step narration (`// Step 1:`, `# Step 1:`), and signature echoes. Preserve comments explaining non-obvious constraints, invariants, concurrency hazards, or protocol contracts.
- **Plain Language & Surface Consistency (ISO 24495-1):** Keep every user-facing string, error payload, and prose block in one primary language using vocabulary familiar to the target audience:
  - Permit standard technical domain terms engineers use natively (`endpoint`, `webhook`, `token`, `cache`, `payload`); reject clumsy literal translations and hybrid neologisms combining Indonesian affixes with English roots (`meng-generate`, `di-submit`, `mengupload`, `terupdate`).
  - Ban parenthetical translation glosses appended to terms (`"Kelola Aset (Asset Management)"`, `"Simpan (Save)"`).
  - Prefer direct active verbs over light-verb nominalizations (`validates` over `performs validation on`; `to` over `in order to`) and reject unasked anticipatory disclaimers or utopian closers.
  - Ban LLM prose tells catalogued by WikiProject AI Cleanup: buzzwords (`seamless`, `robust`, `supercharge`, `cutting-edge`, `delve`, `pivotal`, `crucial`, `next-generation`), synthetic tricolon cadences (`Fast. Simple. Secure.`), and rebuttal tropes (`Not just a X, it's a Y`).

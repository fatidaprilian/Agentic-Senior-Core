# Architecture & Philosophy

## How Skills & Hooks Work (Multi-Tier Architecture)

Agentic Senior Core operates on a two-tier architecture:

### 1. Instructional Layer (Universal — Works Across 23+ AI Tools)
- **Canonical Plugin Bundle**: Rules, skills, and hooks in `.agents/plugins/agentic-senior-core/` distribute across Google Antigravity, Claude Code, Cursor, Windsurf, Copilot, Codex, Kiro, Roo, OpenCode, Zed, Aider, and others.
- **7 Default Meta-Skills + 3 Opt-In (< 150 lines per router, orthogonal `Workflow HOW` × `Domain WHAT` composition)**:
  - *Workflow (`HOW`)*:
    1. `/asc-develop` *(Feature Planning & Delivery)*: Greenfield scaffolding, brownfield features, 3-tier adaptive autonomy with slice-gated execution (`references/execution-plans.md`), subagent orchestration (`references/subagent-orchestration.md`), and refactoring; composes with domain skills for stack invariants.
    2. `/asc-test` *(Testing & Debugging)*: 4-phase systematic root-cause debugging (`references/systematic-debugging.md`), Iron Law of TDD, verification gates, regression proofs, Playwright E2E (`storageState`, `page.clock`), `Testcontainers`, and AI evals (`references/ai-evals.md`).
    3. `/asc-review` *(Code Review & Static Security)*: Production PR reviews, bounded convergence (`Pass-2 Scope Freeze` + `auditWatermark`), deep vulnerability audits (OWASP / ASI), and token-level clone deduplication.
  - *Domain (`WHAT`)*:
    4. `/asc-backend` *(System Design & Backend)*: System design (`6-step lightweight ADR`, modular monolith default, `references/system-design.md`) and backend engineering for REST/GraphQL endpoints, SQL indexing/Outbox/transactions/migrations, and service resilience.
    5. `/asc-ui` *(Frontend Engineering)*: Deterministic frontend engineering: pre-JSX language lock, Copy Deck & Data Assignment Table (`references/copy-deck.md`), anti-card-soup data-to-structure mapping (`references/data-to-structure.md`), 4-state contracts & WCAG 2.2 AA (`references/states-and-a11y.md`), token reuse (including `@theme`), `min-h-dvh` mobile containment, `INP <= 200ms`, and single-language microcopy.
    6. `/asc-deploy` *(Deployment & Infra)*: Deployment and infrastructure standards for Docker, CI/CD, Kubernetes, Vercel/Edge, Coolify/VPS, and cPanel hosting.
  - *Opt-In Audits*:
    7. `/asc-qa` (Opt-In): Exploratory QA, live browser/product validation (audit-only by default), Proof-of-Bug triage, ISO/IEC 25010 health scoring, and Go/No-Go release readiness gates.
    8. `/asc-pentest` (Opt-In): Authorized dynamic security verification: Dual-View ledger, scope/redirect/budget brakes, prompt-injection framing, BOLA/IDOR matrices, OAuth 2.1/Passkeys, `CSWSH`, AI/Agentic probes (`references/ai-agentic-security.md`, `ASI01–ASI10`), and OWASP API Top 10 stateful fuzzing.
    9. `/asc-seo` (Opt-In): Technical SEO & Search Engineering: smart `audit-only` / build-on-request mode, HTTP/`robots.txt`/canonical/sitemap/SSR parity, active 2026 JSON-LD with allowlisted official doc lookup, `hreflang` reciprocity, CWV engineering, `asc preview --seo`, and 4-phase migrations.
  - *Meta & Setup*:
    10. `/asc` *(Meta, Setup & Learning)*: Orthogonal skill routing map, codebase convention fingerprinting, adaptive preferences, debt tracking, host adapters, and skill authoring with subagent pressure-testing (`references/writing-skills.md`).
- **Dual Triggering**:
  - **Natural Language Triggering**: Host checks YAML `description` keyword triggers across English and Indonesian symptom phrases.
  - **Slash Command Triggering**: Explicit invocation via `/asc`, `/asc-develop`, `/asc-review`, `/asc-test`, `/asc-backend`, `/asc-deploy`, `/asc-ui`, `/asc-pentest`, `/asc-qa`, or `/asc-seo`.

### 2. Active Enforcement Layer (Deterministic Hooks)
Pure host-agnostic evaluation engines live under `hooks/core/` (`pre-tool-eval.cjs`, `post-edit-eval.cjs`, `dedup-eval.cjs`, `evidence-store.cjs`, `session-context.cjs`), wrapped by thin protocol adapters in `hooks/hosts/{antigravity,claude,codex,cursor}/`:
- **Google Antigravity Lifecycle Hooks (`<plugin_root>/hooks.json`)**:
  - `SessionStart`: Resets `turnBlastRadius`, runs stale prior-session disk outcome checks (`flushUnaddressedHits`), compiles weekly summaries (`evidence-rollup.json`), evaluates 3-bucket auto-tuning (`evidence-store.cjs`), and injects `team-guest` zero-footprint rules, ranked frozen preferences (`project > global`), `[ASC Audit Watermark]` when the current `HEAD` already passed `asc-review`, 2-slot learning/`[ASC Scout]` nudges, `codebase-profiler.cjs` stack summary, and the UI Component Registry (`rules/` loads natively via plugin config).
  - `PreInvocation`: Re-injects periodic ladder + security reminders (`ladder-pulse.js`) on coding turns and loads the UI Component Registry when switching to UI work mid-session.
  - `PreToolUse`: Inspects polyglot manifest edits (`package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `Gemfile`) and shell commands—blocking pipe-to-shell commands, pre-write hardcoded secrets, AI commit/PR boilerplate, unvetted dependencies, and insecure/unverified `git clone` targets, while requiring explicit `force_ask`/`ask` confirmation for destructive POSIX/PowerShell commands, git `commit`/`push`, and new `.asc/`/`.agents/` files in `team-guest` repos.
  - `PostInvocation`: Runs diff-scoped `Edit` and full `Write` enforcement covering 46 AI slop/accessibility/code-hygiene patterns, OWASP XSS/SQLi/command-injection/eval patterns, mixed neutral Tailwind families, unwrapped `<table>` elements, UI Card Soup, layout shell collisions, page copy defects, advisory `[ASC Microcopy Note]` checks (`checkMicrocopyQuality`), `[ASC Blast Radius]` slice checkpoints (`>= 5` production files or `>= 250` net LOC), test-integrity tampering, blind bug edits without prior reproduction, and `jscpd` clone scanning (`dedup-gate.js`) with `force_continue` escalation for critical injection, test-integrity, and structural UI alerts.
  - `Stop`: Blocks turn completion (`NO_TOOL_CALL` / `model_stop`) when source code was modified without a subsequent passing verification command (including completed background `run_command` tasks), records `verification_outcome`, enforces `page-copy-audit.cjs` in `block` mode, checks `Scope Drift` (strictly blocking unrequested sensitive files while respecting planned multi-file approvals), records out-of-repo `auditWatermark` when `asc-review` emits `VERDICT: CLEAN / APPROVE`, resets `turnBlastRadius`, triggers event-gated `[ASC Reflect]` on correction/revert/friction signals, and reconciles pending outcomes (including inline `// asc-ignore:<ruleId>` overrides) against files on disk, guarded by `continuationActive` and `executionNum` anti-loop caps.
- **Claude Code (`hooks/hooks.json`), OpenAI Codex CLI (`hooks/codex-hooks.json`), & Cursor (`hooks/hosts/cursor/`)**:
  - `SessionStart` (with `SubagentStart` & Claude `PreCompact`), `PreToolUse` gates, `PostToolUse` enforcement + `jscpd` clone scanning (`mode: "block"` supported natively), and `Stop` verification/reflection/`auditWatermark` parity via shared `hooks/core/stop-eval.cjs`.
- **Universal Git Pre-Commit Hook**:
  - Opt-in globally via `asc global --with-git-hook` (`~/.asc/global-hooks/pre-commit`) or per-repo via `asc adapter`, checking secrets, merge conflicts, oversized files, untracked stubs, syntactic rules, and `jscpd` duplicates across all host environments.
- **Cache-Safety Invariant**:
  - Injections are append-only and deterministic to preserve LLM prompt caches (PointFive, arXiv:2607.12161). Hooks never rewrite earlier conversation turns.

---

## Grounded In

Every rule and skill workflow derives from established engineering literature:

| Domain | Standards & Citations |
|---|---|
| Security & Audit | OWASP Top 10 (2025), OWASP ASVS v5.0, CWE, CVSS, OWASP Agentic Top 10 (ASI01-ASI10) |
| Code Review | OWASP Risk Rating Methodology, Google Engineering Practices (Code Review Guide) |
| Architecture | Clean Architecture, Hexagonal Architecture, Google SRE System Design (Fail-fast invariants, fail-safe dependencies) |
| Workflows | Spec-Driven Development (SDD), RPI (HumanLayer) |
| Refactoring | Fowler's Refactoring, Rule of Three, YAGNI (Kent Beck) |
| Database | Fowler's Money Pattern, UTC timestamp convention, migration versioning |
| Accessibility & UI States | WCAG 2.2 AA, W3C WAI-ARIA 1.2 / APG, Nielsen Norman Group UX Heuristics (#1 Visibility, #9 Error Recovery) |
| UI/UX Engineering & Anti-Slop | Nielsen Norman Group (Microcopy & Scannability), Refactoring UI (Hierarchy & Spacing), Apple HIG & Google Material 3 (Action Semantics), W3C I18n / Localization Best Practices |
| Exploratory QA & Microcopy | Rapid Software Testing (HTSM, SBTM, SFDPOT, HICCUPPS), ISO/IEC 25010, GOV.UK Content Style Guide, Shopify Polaris Content Guidelines |
| Technical SEO & Search Engineering | Google Search Central docs & Search Gallery, RFC 9309 (`robots.txt`), Sitemaps Protocol, BCP 47 (`hreflang`), Schema.org, web.dev Core Web Vitals, `addyosmani/web-quality-skills` |
| Resilience & Fallbacks | AWS Well-Architected Reliability Pillar (REL05-BP01), Nygard's Release It!, Fowler's Circuit Breaker |
| Technical Debt | Cunningham's Debt Metaphor (1992), Fowler's Technical Debt Taxonomy |
| Clone & Dedup | GitClear Analysis (211M LOC), token-level clone detection via `jscpd` |
| Adaptive Preferences | TRACE (arXiv:2606.13174) correction mining, Khroma/Deezer cold-start preference elicitation |
| Instruction Design | Low instruction density for LLM compliance — IFScale (arXiv:2507.11538), OctoBench (arXiv:2601.10343, ACL 2026) |

---

## Migration from v4.x

Clean up legacy v4 artifacts (`.agent-context/`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`):

```bash
# Preview files to remove
asc clean --dry-run

# Execute cleanup
asc clean
```

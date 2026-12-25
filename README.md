<p align="center">
  <img src="docs/assets/banner.jpg" alt="ASC — No slop anymore." width="100%" />
</p>

<div align="center">

[![Tests](https://github.com/fatidaprilian/Agentic-Senior-Core/actions/workflows/publish.yml/badge.svg)](https://github.com/fatidaprilian/Agentic-Senior-Core/actions/workflows/publish.yml)
[![npm version](https://img.shields.io/npm/v/%40ryuenn3123%2Fagentic-senior-core.svg)](https://www.npmjs.com/package/@ryuenn3123/agentic-senior-core)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

### Keep your AI coding agent from writing slop, leaking secrets, or skipping tests.

*Runtime hooks and practical engineering rules for Claude Code, Google Antigravity, OpenAI Codex CLI, GitHub Copilot CLI, Cursor, Windsurf, Gemini CLI, and more.*

</div>

---

## Quick Start

Start with a single native plugin install or single-host setup—no global multi-editor writes required unless you ask for them:

### Claude Code (Native Plugin Marketplace)

```text
/plugin marketplace add fatidaprilian/Agentic-Senior-Core
/plugin install agentic-senior-core@agentic-senior-core
```

### Single Host CLI or Single Project

```bash
# Install CLI globally
npm install -g @ryuenn3123/agentic-senior-core@latest

# Configure one host (zero per-project files)
asc global --antigravity   # or --claude, --codex, --copilot, --opencode, --roo

# Update CLI and automatically re-sync only already-installed hosts/adapters
asc update   # npm install -g @ryuenn3123/agentic-senior-core@latest also auto-syncs global installs

# Or generate project-local rules for an instruction-tier editor in one repo
npx @ryuenn3123/agentic-senior-core adapter --cursor   # or --windsurf, --cline, --zed, --roo
```

### Configure All Supported Hosts + Optional Git Hook

```bash
asc global --all
asc global --with-git-hook   # opt-in global pre-commit hook (~/.asc/global-hooks/pre-commit)
```

> [!WARNING]
> **Global shared-file writes:** `asc global --codex` and `asc global --opencode` overwrite `~/.codex/AGENTS.md` and `~/.config/opencode/AGENTS.md` (the CLI prints a warning when replacing an existing non-ASC file), and `asc global --with-git-hook` sets `git config --global core.hooksPath`. All other global targets (including Antigravity plugins, Claude, Cursor hooks merge, Roo, Kilo, and Copilot) write only to isolated `agentic-senior-core` paths or merge cleanly without touching `~/.gemini/GEMINI.md` or your existing skills/rules.

### Uninstalling

```bash
asc uninstall --all               # Remove workspace adapters, global installs, and global git hooks
asc uninstall --all --purge-data  # Also remove out-of-repo preferences, evidence, and tee cache
npm uninstall -g @ryuenn3123/agentic-senior-core
```

**[Full Installation Guide](docs/INSTALLATION.md)** for Windows, macOS/Linux, Trust Review in Codex CLI, and per-host details.

---

## Why Hooks Instead of Prompts Alone

Prompt instructions fade across long coding sessions and never physically stop an agent from running a bad command. ASC pairs concise engineering rules with deterministic Node.js lifecycle hooks that intercept tool calls before execution, inspect actual file edits afterward, and hold turn completion until changes are verified.

### What Mechanical Hooks Catch

| Stage | Trigger | Enforced Guardrails |
|---|---|---|
| **Pre-Tool (`PreToolUse`)** | Shell commands & file edits/writes | Hard-blocks pipe-to-shell (`curl \| bash`, `irm \| iex`), hardcoded secrets/private keys before disk writes, unverified `git clone` (HalluSquatting), AI commit/PR writing boilerplate/emojis/vague subjects, and redundant dependencies across `package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, and `Gemfile`. Requires explicit user confirmation (`force_ask` / `ask`) for `git commit`/`push`, destructive POSIX/PowerShell commands (`git reset --hard`, root/wildcard `rm -rf` or `Remove-Item`, `DROP`/`TRUNCATE`), and creating `.asc/`, `.agents/`, or `CONVENTIONS.md` files in `team-guest` repos. |
| **Post-Edit (`PostInvocation` / `PostToolUse`)** | Diff-scoped `Edit` & full `Write` | Checks 46 AI slop, accessibility, and code-hygiene patterns (`catch {}` swallowing / CWE-390, TypeScript `as any` / `@ts-ignore`, `min-h-screen`, raw hex colors, mixed neutral Tailwind palettes, unwrapped `<table>` elements, missing `<img>` `alt`, clickable `<div>`), OWASP XSS/SQLi/command-injection/eval sinks, UI Card Soup (`>= 2` bordered card grids), layout shell collisions, page copy defects, advisory `[ASC Microcopy Note]` (vague CTAs, unhelpful errors, ambiguous confirmations), `[ASC Blast Radius]` checkpoints (`>= 5` production files or `>= 250` net LOC), test-integrity tampering, blind bug edits without reproduction, and `jscpd` clone detection. Forces continuation on critical security, test-integrity, and structural UI findings. |
| **Turn Completion (`Stop`)** | Normal agent finish (`NO_TOOL_CALL` / `model_stop`) | Blocks turn completion if source code was modified without running a fresh passing verification command afterward, if the last test/build failed (`Self-Healing Gate`), or when unrequested sensitive files (`lockfile`, CI workflows, migrations, `.env`) or wide blast radius trigger the `Scope Drift` gate. Records out-of-repo `auditWatermark` when `asc-review` emits `VERDICT: CLEAN / APPROVE`, resets `turnBlastRadius`, and triggers event-gated `[ASC Reflect]` on correction/revert/friction signals, guarded by `continuationActive` and retry caps. |
| **Git Pre-Commit (Opt-In)** | `asc global --with-git-hook` or `asc adapter` | Blocks staged secrets, `.env` files, merge conflict markers, oversized files (`> 500 KB`), untracked `ASC-STUB:`/`TODO` markers, and duplicated source blocks (`jscpd`). |

---

## The Decision Ladder

Every active session loads the universal rule file and applies a 6-step filter before writing new code:

1. Does this need to be built at all?
2. Does the codebase already have this? Reuse it.
3. Does the stdlib or native platform cover it? Use it—unless a house component already exists.
4. Does an already-installed dependency solve it?
5. Can this be one straightforward function?
6. Only then: write the minimum code that works.

### Before / After

<details>
<summary><b>Without ASC</b> — common AI-generated endpoint</summary>

```javascript
app.post('/users', (req, res) => {
  const { name, email, password } = req.body;
  // Missing input validation, SQL injection, plaintext password, stack leak
  const query = `INSERT INTO users (name, email, password)
                 VALUES ('${name}', '${email}', '${password}')`;
  db.run(query, (err) => {
    if (err) {
      res.status(500).json({ error: err.message, stack: err.stack });
    } else {
      res.json({ name, email, password, message: 'User created' });
    }
  });
});
```
</details>

<details>
<summary><b>With ASC</b> — same prompt, rules + hooks active</summary>

```javascript
app.post('/users', authenticate, async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const hash = await bcrypt.hash(password, 12);
  const stmt = db.prepare(
    'INSERT INTO users (name, email, password) VALUES (?, ?, ?)'
  );
  stmt.run(name, email, hash);
  res.status(201).json({ name, email });
});
```
</details>

---

## Benchmarks (Indicative)

Measured against baseline without rules/hooks on `claude-opus-4-6` (`n=1–2` per task; see [benchmarks/RESULTS.md](benchmarks/RESULTS.md) for raw logs, limitations, and headless Antigravity CLI `copyAuditViolations=0` verification):

| Task Category | LOC Delta | Tokens | Duration |
|---|---|---|---|
| Simple tasks (`greenfield-api`, `refactor-bloat`) | `0%` | `-3%` to `-8%` | `-2%` to `-13%` |
| Complex tasks (`auth-endpoint`, `crud-refactor`) | **`-18%`** | **`-12%` to `-30%`** | **`-18%`** |

In a `v6.27.3` isolated 3-arm `agy` pilot (`gemini-3.8-flash-medium`, `n=1` directional with global plugin disabled via canary verification), `asc-new` scored `100/100` on `UI` pressure (`slop=0`, `reused=2`, vs. `55/100` baseline), passed `4/4` `R3` security checks at `360s` (vs. `0/4` baseline), and preserved single-language Indonesian on `D-override-ID` at `-30.1%` tokens vs. `6.27.2` (full table and caveats in [benchmarks/RESULTS.md](benchmarks/RESULTS.md)).

---

## Zero-Footprint Configuration

ASC runs with zero repository files by default. On startup, it inspects repository context read-only—distinguishing strong signals (`CODEOWNERS`, PR/MR templates, human multi-author Git history over `100` commits after filtering known AI-agent bots and `.mailmap` aliases) from weak starter signals (`.husky`, `AGENTS.md`/`CLAUDE.md`, `components.json` with proven single-author `>= 5`-commit protection)—to select `solo` or `team-guest` defaults (`team-guest` disables subjective aesthetic UI notes while keeping security, engineering, and accessibility checks active).

Per-project overrides, codebase fingerprints, and evidence learning logs live outside the repository under `~/.config/agentic-senior-core/projects/<repoHash>/` (respecting `$XDG_CONFIG_HOME` on Linux/macOS, keyed by Repo Identity `remote.origin.url` / `git-common-dir` with automatic `path -> git-common-dir -> remote` migration so worktrees, clones, and cross-IDE switches stay in sync while excluding OS temp folders):

```bash
asc doctor                           # Verify manifests, run live hook dry-runs, and measure latency
asc profile --scan                   # Fingerprint stack, layers, import flow, and test conventions
asc profile --set team-guest         # Force team-guest zero-footprint mode
asc insights [--anonymize]           # Inspect 3-bucket gate rates, verification stats, and tuning
asc insights --scout-payload         # Export anonymized clusters for Host-LLM rule distillation
asc learn candidates | approve <id>  # Review or approve staged Scout candidates (evidenceCount >= 2)
asc learn off|on|dismiss|clear       # Toggle, snooze nudges (14d), or wipe per-repo learning
asc learn promote                    # Review context-free rules eligible across >= 2 repos
```

Repositories that explicitly adopt ASC can optionally commit `.asc/dedup-config.json` or `.asc/dependency-allowlist.json` in the project root. **[Configuration Guide](docs/CONFIGURATION.md)**

---

## Commands & Skills

ASC ships 10 orthogonal workflows (7 active by default + 3 opt-in: `/asc-pentest`, `/asc-qa`, and `/asc-seo`, all with `disable-model-invocation: true`). **Workflow skills (`HOW`)** govern planning, testing, and review, while **Domain skills (`WHAT`)** supply stack standards — for cross-stack features they compose together instead of competing:

| Command | Category | Domain Focus | Operational Mechanism |
|---|---|---|---|
| `/asc-develop` | Workflow (`HOW`) | Feature Planning & Delivery | Greenfield scaffolding, brownfield features, 3-tier adaptive autonomy with slice-gated execution, subagent dispatch, and refactoring. |
| `/asc-test` | Workflow (`HOW`) | Testing & Debugging | 4-phase root-cause debugging, TDD, Playwright E2E, Testcontainers, AI evals (`pass^k`), and regression proofs. |
| `/asc-review` | Workflow (`HOW`) | Quality & Static Security | PR reviews, bounded convergence (`Pass-2 Scope Freeze` + cross-session `auditWatermark`), OWASP / ASI security audits, cross-caller safety, and clone deduplication. |
| `/asc-backend` | Domain (`WHAT`) | System Design & Backend | 6-step lightweight ADR, modular monolith default, REST/GraphQL endpoints, RFC 9457, SQL indexing/Outbox/fencing, and resilience. |
| `/asc-ui` | Domain (`WHAT`) | Frontend Engineering | Anti-card-soup mapping (`<ol>`, `<table>`, `divide-y`), Terminology Glossary, Slot Contracts, advisory microcopy audit, token reuse, 4 data states, and WCAG 2.2 AA. |
| `/asc-deploy` | Domain (`WHAT`) | Deployment & Infra | Multi-stage Docker, CI/CD pipelines, Kubernetes probes, Vercel/Edge, VPS, and cPanel hosting targets. |
| `/asc-qa` | Opt-In Audit | Exploratory QA & Release | Explicit `/asc-qa` invocation only: default `audit-only` exploratory charters (SBTM/SFDPOT/HICCUPPS), Browser Discovery Ladder (`asc preview` before Playwright), Proof-of-Bug triage, ISO/IEC 25010 health score, and Go/No-Go gates. |
| `/asc-pentest` | Opt-In Audit | Security Verification | Explicit `/asc-pentest` invocation only: Dual-View ledger, prompt-injection framing, redirect/budget brakes, DAST, OAuth 2.1/Passkeys, CSWSH, AI/Agentic (`ASI01–ASI10`), BOLA/IDOR, fuzzing, and exploit-to-regression bridge. |
| `/asc-seo` | Opt-In Audit | Technical SEO Engineering | Explicit `/asc-seo` invocation only: smart `audit-only` / build-on-request mode, HTTP/`robots.txt`/canonical/sitemap/SSR parity, active 2026 JSON-LD with allowlisted official doc lookup, `hreflang`, CWV, `asc preview --seo`, and 4-phase migrations. |
| `/asc` | Meta & Setup | Meta, Setup & Learning | Orthogonal skill routing map, codebase fingerprinting, adaptive preferences, debt scanning, skill pressure-testing, and host adapters. |

### Lifecycle Hook Manifests by Host

- **Google Antigravity (App, CLI, IDE)**: Root [hooks.json](.agents/plugins/agentic-senior-core/hooks.json) + `hooks/hosts/antigravity/` (`SessionStart`, `PreInvocation`, `PreToolUse`, `PostInvocation`, `Stop`).
- **Claude Code**: `.claude-plugin/plugin.json` + [hooks/hooks.json](.agents/plugins/agentic-senior-core/hooks/hooks.json) + `hooks/hosts/claude/` (`SessionStart`, `SubagentStart`, `PreToolUse`, `PostToolUse`, `PreCompact`, `Stop`).
- **OpenAI Codex CLI**: `.codex-plugin/plugin.json` + [hooks/codex-hooks.json](.agents/plugins/agentic-senior-core/hooks/codex-hooks.json) + `hooks/hosts/codex/` (`SessionStart`, `SubagentStart`, `PreToolUse`, `PostToolUse`, `Stop`, with `commandWindows` support).
- **Cursor**: `hooks/hosts/cursor/` (`sessionStart`, `beforeShellExecution`, `preToolUse`, `postToolUse`, `stop`).
- **OpenCode**: [lib/opencode-plugin/agentic-senior-core.js](lib/opencode-plugin/agentic-senior-core.js) (V2 `setup(ctx)` + legacy V1 `server` plugin lifecycle with standalone `host: 'opencode'` evidence tracking, auto-demotion parity, and `[ASC Audit Watermark]` injection on `session.context`).
- **GitHub Copilot CLI**: `hooks/copilot-hooks.json`.

---

## Documentation Index

- **[Installation & Supported Hosts](docs/INSTALLATION.md)** — Setup for Claude Code, Antigravity, Codex, Copilot, Cursor, OpenCode, Roo Code, and 18+ editors.
- **[Configuration Overrides](docs/CONFIGURATION.md)** — Out-of-repo profiles, `ASC_CACHE_SAFE=1`, optional `.asc/dedup-config.json`, and dependency/repository allowlists.
- **[Architecture & Philosophy](docs/architecture.md)** — Two-tier design, lifecycle hook contracts, prompt-cache safety, and standard citations.
- **[Agent Portability](docs/agent-portability.md)** — Host capability matrix across plugin-tier and instruction-tier tools.
- **[Benchmarks](benchmarks/RESULTS.md)** — Token, LOC, and UI audit measurements with methodology notes.
- **[Grounding](docs/GROUNDING.md)** — Empirical references behind every rule (OWASP, Google Engineering Practices, USENIX).

---

## Works With Other Plugins

ASC focuses on security boundaries, architectural layering, testing discipline, API/database contracts, accessibility, infrastructure, and resilience. Pair it with minimal style or token-tuning plugins without conflict.

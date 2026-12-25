# Contributing to Agentic-Senior-Core

Thanks for helping make AI coding agents follow real staff-engineer discipline.

---

## What You Can Contribute

| Type | Canonical Location | Notes |
|---|---|---|
| Core rule refinement | `.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md` | Single source of truth for always-on rules |
| Skill guidance | `.agents/plugins/agentic-senior-core/skills/<skill>/references/<topic>.md` | Keep strictly to the 10 canonical skills; add topic depth under `references/` |
| Hook / learning engine | `.agents/plugins/agentic-senior-core/hooks/core/` | Host-agnostic logic (`pre-tool-eval.cjs`, `post-edit-eval.cjs`, `dedup-eval.cjs`, `evidence-store.cjs`, `session-context.cjs`) |
| Host hook adapter | `.agents/plugins/agentic-senior-core/hooks/hosts/<host>/` | Thin protocol wrappers for `antigravity`, `claude`, `codex`, and `cursor` |
| Slash command | `.agents/plugins/agentic-senior-core/commands/<skill>.md` + `.toml` | Keep `.md` and Gemini `.toml` synced with the matching skill |
| CLI & IDE adapters | `lib/cli/commands/` (`adapter.mjs`, `global.mjs`, `learn.mjs`, `insights.mjs`, `profile.mjs`) | Out-of-repo profile, evidence store, and IDE adapter generators |
| Bug fixes & tests | `tests/*.test.mjs` | Include reproduction and regression coverage |

---

## Content Quality & CI Invariants

Every rule and skill update must be specific, verifiable, and free of bloat:

1. **Rule Budget & Behavioral Anchors:** Keep `.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md` concise (`<= 12,000` chars) and preserve the required behavioral markers validated by `node scripts/sync-check.mjs`.
2. **Strict 10-Skill Invariant:** ASC ships **7 default skills + 3 opt-in skills** (`asc`, `asc-develop`, `asc-review`, `asc-test`, `asc-backend`, `asc-deploy`, `asc-ui`, `asc-pentest`, `asc-qa`, `asc-seo`). Do not add an 11th top-level skill—add domain guides inside an existing skill's `references/` directory (note: `asc-review/references/` and `asc-ui/references/` are locked at strictly `4` references; `asc-test`, `asc-pentest`, `asc-qa`, and `asc-seo` reference lists are verified in `tests/pentest-structure.test.mjs`, `tests/qa-structure.test.mjs`, and `tests/seo-structure.test.mjs`).
3. **Router & Trigger Budgets:**
   - Every `SKILL.md` router must stay `<= 150` lines (`asc-ui/SKILL.md` `<= 130` lines).
   - Every `description` in YAML frontmatter must be trigger-only (`Trigger this skill when...`), `<= 650` characters, and non-overlapping across skills (`eval/routing-eval.json`).
4. **Plain Prose & Evidence Grounding:** Write direct engineering prose without AI buzzwords or promotional filler (`tests/review-structure.test.mjs` scans all `skills/**/*.md`). Cite primary empirical sources or specs in `docs/GROUNDING.md` when adding threshold claims.

---

## Adding or Updating Host Support

### Plugin-Tier Manifests

| Host | Manifest / Entry Path | Format |
|---|---|---|
| Google Antigravity | `.agents/plugins/agentic-senior-core/plugin.json`, `hooks.json` | Strict protojson schema + plugin manifest |
| Claude Code | `.agents/plugins/agentic-senior-core/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `.agents/plugins/agentic-senior-core/hooks/hooks.json` | JSON (`CLAUDE_PLUGIN_ROOT`, exec-form hooks) |
| OpenAI Codex CLI | `.agents/plugins/agentic-senior-core/.codex-plugin/plugin.json`, `.agents/plugins/agentic-senior-core/hooks/codex-hooks.json` | JSON (`$PLUGIN_ROOT` + `commandWindows`) |
| Gemini CLI | `gemini-extension.json`, `.agents/plugins/agentic-senior-core/commands/*.toml` | JSON context config + TOML commands |
| Hermes | `plugin.yaml`, `__init__.py` | YAML + Python |
| OpenCode / Kilo Code | `lib/opencode-plugin/agentic-senior-core.js`, `lib/kilo-plugin/` | JS plugin modules |

### Instruction-Tier Hosts (Generated On Demand)

Instruction-tier adapter files (`.cursor/rules/`, `.devin/rules/`, `.continue/rules/`, `.clinerules/`, `.github/copilot-instructions.md`, `.kiro/steering/`, `.zed/rules/`, `.roo/rules/`, `.openhands/microagents/`, `CONVENTIONS.md`) are **not** committed to this repository. They are generated on demand by `asc adapter` or `asc global` directly from `.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md`.

When adding a new host or CLI target:
1. Keep shared evaluation logic inside `hooks/core/` and place host-specific JSON/exit-code formatting inside `hooks/hosts/<host>/`.
2. Update `lib/cli/commands/adapter.mjs`, `lib/cli/commands/global.mjs`, and `lib/cli/commands/status.mjs` as needed.
3. Add or update contract tests in `tests/` (always isolate `ASC_CONFIG_HOME` to a temp directory in tests).
4. Update `docs/agent-portability.md`, `docs/INSTALLATION.md`, and `README.md`.

---

## Local Development & Architecture (`v6.x`)

The npm package is published under `@ryuenn3123/agentic-senior-core`, while the GitHub repository is hosted under `fatidaprilian`.

```text
.agents/plugins/agentic-senior-core/
  plugin.json                   <-- Antigravity plugin manifest
  .claude-plugin/plugin.json    <-- Claude Code plugin manifest
  .codex-plugin/plugin.json     <-- Codex CLI plugin manifest
  hooks.json                    <-- Antigravity protojson lifecycle hooks
  rules/agentic-senior-core.md  <-- Single source of truth for always-on rules
  skills/<skill>/               <-- 9 canonical skills + 1-hop references/
  commands/<skill>.{md,toml}    <-- Claude/Antigravity (.md) & Gemini (.toml) commands
  hooks/core/                   <-- Shared pre-tool, post-edit, dedup, evidence & session engines
  hooks/hosts/                  <-- Per-host wrappers (antigravity, claude, codex, cursor)
  hooks/lib/                    <-- Static security, duplicate, stub, and UI pattern catalogs
.claude-plugin/marketplace.json <-- Claude Code marketplace catalog
lib/cli/commands/               <-- asc CLI commands (global, adapter, doctor, profile, learn, insights)
scripts/sync-check.mjs          <-- Rule markers, 9-skill base, and version manifest validator
eval/routing-eval.json          <-- Skill trigger routing dataset
tests/*.test.mjs                <-- Structure, hook contract, CLI, and security suites
```

```bash
git clone https://github.com/fatidaprilian/Agentic-Senior-Core.git
cd Agentic-Senior-Core
node scripts/sync-check.mjs
npm test
```

---

## PR Process

1. **Branch** from `main` (e.g., `feat/add-system-design-checks` or `fix/hook-windows-path`).
2. **Verify** both `node scripts/sync-check.mjs` and `npm test` pass with zero failures or skipped tests.
3. **Commit** using direct Conventional Commits (`<= 72`-character subject, no emojis or AI boilerplate).
4. **Describe** what changed, why, and which tests verified it when opening a PR.

---

## Questions?

Open an issue describing the problem or convention you want to add and the failure mode it prevents.

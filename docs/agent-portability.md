# Agent Portability

ASC supports 23+ AI coding hosts at two tiers.

## Plugin-tier hosts

Full plugin support: hooks inject rules on every session, skills and commands are available on demand. No per-project files needed.

| Host | Plugin path | Hooks | Skills | Commands |
|------|------------|-------|--------|----------|
| Claude Code | `.agents/plugins/agentic-senior-core/.claude-plugin/` + `.claude-plugin/marketplace.json` | `hooks/hooks.json` | `skills/` | `commands/*.md` |
| Codex CLI | `.agents/plugins/agentic-senior-core/.codex-plugin/` | `hooks/codex-hooks.json` (`Bash`, `apply_patch`) | `skills/` | `commands/*.md` |
| Gemini CLI | `gemini-extension.json` | N/A (reads context file) | `skills/` | `commands/*.toml` |
| Hermes | `plugin.yaml` | `__init__.py` (Python) | `skills/` | N/A |
| OpenCode | `lib/opencode-plugin/agentic-senior-core.js` | JS Plugin (`context`, `compaction`, `tool.execute.before`, `shell.create.before`, `permission.evaluate`) | Via `asc global --opencode` / `asc adapter --opencode` | N/A |
| Google Antigravity | `.agents/plugins/agentic-senior-core/` | `hooks.json` | `.agents/plugins/.../skills/` | `commands/*.md` (invoked via `/<skill>`) |

## Instruction & Adapter Hosts

Generated on-demand by `asc adapter`. Hosts with native runtime hook files receive both rules and hook configs.

| Host | Adapter path | Format |
|------|-------------|--------|
| Cursor | `.cursor/rules/agentic-senior-core.mdc`, `.cursor/hooks.json` | MDC (`alwaysApply: true`) + Cursor Agent Hooks v1 |
| Devin Desktop | `.devin/rules/agentic-senior-core.md` | Markdown (preferred over Windsurf) |
| Windsurf (legacy) | `.windsurf/rules/agentic-senior-core.md` | Markdown |
| Cline | `.clinerules/agentic-senior-core.md` | Markdown |
| GitHub Copilot (VS Code) | `.github/copilot-instructions.md` | Markdown |
| Kiro | `.kiro/steering/agentic-senior-core.md` | Markdown |
| Continue | `.continue/rules/agentic-senior-core.md` | Markdown |
| Zed | `.zed/rules/agentic-senior-core.md` | Markdown (also reads AGENTS.md natively) |
| Aider | `CONVENTIONS.md` | Markdown |
| Kilo Code | `.kilo/rules/agentic-senior-core.md`, `.kilo/plugin/agentic-senior-core.js` | JS Plugin & Markdown |
| OpenCode | `AGENTS.md`, `.opencode/plugins/agentic-senior-core.js`, `.opencode/skills/` | Markdown, JS Plugin & Skills |
| Roo Code | `.roo/rules/agentic-senior-core.md`, `.roo/skills/` | Markdown & Skills |
| OpenHands | `.openhands/microagents/agentic-senior-core.md` | Markdown |


## Host capability matrix

ASC classifies hosts into 4 explicit capability tiers so fallback limiting is clear when runtime hooks are absent:

| Tier | Hosts | Runtime Guardrails & Recommended Fallback |
|------|-------|-------------------------------------------|
| **Tier 1 (Full Hooks)** | Antigravity, Claude Code, Codex CLI, Cursor | `SessionStart`, `PreToolUse` / `beforeShellExecution`, `PostToolUse` / `PostInvocation`, and `Stop` (where supported) |
| **Tier 2 (JS Plugin)** | OpenCode, Kilo Code | Context + compaction injection, `auditWatermark` injection (OpenCode V2 `session.context`), `tool.execute.before` / `shell.create.before` / `permission.evaluate` secret/dep/commit guard, `session.idle` |
| **Tier 3 (Skills Only)** | Gemini CLI, Roo Code, OpenClaw | Static rules + on-demand skills; pair with `asc install-git-hook` (`PreToolUse`/`Stop` unavailable) |
| **Tier 4 (Instruction-Only)** | Windsurf, Cline, GitHub Copilot VS Code, Kiro, Continue, Zed, Aider, OpenHands | Static rules only; pair with `asc install-git-hook` and CI quality gates (`asc status` surfaces fallback hint) |

### Hook event support by host

| Event | Claude Code | Codex CLI | Cursor | Google Antigravity |
|-------|------------|-----------|--------|-------------------|
| Session start | `SessionStart` | `SessionStart` | `sessionStart` (`additional_context`) | `SessionStart` (`injectSteps`) |
| Subagent start | `SubagentStart` | `SubagentStart` | N/A | N/A |
| Pre tool / shell | `PreToolUse` (`permissionDecision`, `updatedInput`) | `PreToolUse` (`Bash`, `apply_patch`, `updatedInput`) | `beforeShellExecution`, `preToolUse` (`permission`, `updated_input`) | `PreToolUse` (`decision`, `overwrite`) |
| Post tool use | `PostToolUse` | `PostToolUse` (`apply_patch` supported) | `postToolUse` | `PostToolUse` (outputs `{}`) |
| Pre invocation | N/A | N/A | N/A | `PreInvocation` (`injectSteps` / `terminate`) |
| Post invocation | N/A | N/A | N/A | `PostInvocation` (`injectSteps` + `force_continue`) |
| Stop | `Stop` (`decision: block`) | `Stop` (`decision: block`) | `stop` (`followup_message`) | `Stop` (`decision: continue/allow`) |

**Cross-Session Audit Watermark parity:** Antigravity, Claude Code, Codex CLI, and Cursor record `auditWatermark` into out-of-repo `learning-state.json` when `asc-review` emits `VERDICT: CLEAN / APPROVE`; Antigravity, Claude Code, Codex CLI, Cursor (`sessionStart`), and OpenCode V2 (`session.context`) inject `[ASC Audit Watermark]` when the active `HEAD` matches the reviewed commit.

### Context protection & compaction support

| Host | Auto-wrap rewrite | Compaction ledger | Notes & limits |
|---|---|---|---|
| Claude Code | `PreToolUse` (`updatedInput.command`) | `PreCompact` + `SessionStart` (`source === 'compact'`) | Requires `ascx` on `PATH`; skips `short` sessions and piped commands |
| Google Antigravity | `PreToolUse` (`overwrite.CommandLine`) | `PreInvocation` (`ladder-pulse.js`) | Compaction recovery triggers after transcript CHECKPOINT / long phase |
| OpenCode V2 | `shell.hook("create.before")` (`event.command`) + `tool.hook("execute.before")` (`event.input`) | `session.hook("compaction")` (`event.system`) | Global and project plugins share `id: "agentic-senior-core"`; piped shell commands stay untouched |
| Codex CLI | `PreToolUse` (`updatedInput.command`) | `SessionStart` (`source === 'compact'`) | Respects Codex 4,000-char `additionalContextLimit` (capped at 3,900 chars) |
| Cursor | `preToolUse` (`updated_input.command` for `Shell`/`Bash`) | `sessionStart` | Default `.cursor/hooks.json` routes `Shell` through `beforeShellExecution`, which supports allow/ask/deny without command rewrite |

### ASC fix applicability

| Fix | Hook-capable hosts | Instruction-only hosts |
|-----|-------------------|----------------------|
| Enforcement hook (1.1) | Yes — PostToolUse | Not possible |
| Style reframe (1.2) | Applied | Applied |
| Progressive disclosure (1.3) | Yes — skill loading | Partial — always-on only |
| Behavioral anchor (1.6) | Applied | Applied |

## Antigravity rule format

Antigravity rules are Markdown files with YAML frontmatter. The `trigger` field controls when the rule activates:

| Trigger | Behavior |
|---------|----------|
| `always_on` | Loaded on every session (used by ASC) |
| `manual` | Only when explicitly invoked |
| `model_decision` | Agent decides based on `description` |
| `glob` | Only for files matching `globs` pattern |

ASC uses `trigger: always_on` for the universal rules file. Rules are limited to 12,000 characters per file.

Antigravity plugin bundles live at `.agents/plugins/<name>/` (workspace) or `~/.gemini/config/plugins/<name>/` (global). Each bundle contains `plugin.json`, optional `rules/`, `skills/`, and `hooks.json`.

## Adding a new host

1. Identify the host's plugin manifest format (JSON, YAML, TOML, or Python) or instruction-tier path
2. If the host supports runtime hooks, reuse engines in `.agents/plugins/agentic-senior-core/hooks/core/` and add a thin adapter in `hooks/hosts/<host>/`
3. If the host is instruction-tier, wire it into `lib/cli/commands/adapter.mjs`, `global.mjs`, and `status.mjs`
4. Ensure any new manifest path stays listed in `package.json` `files` and passes `node scripts/sync-check.mjs`
5. Add contract tests in `tests/` (isolating `ASC_CONFIG_HOME` to temp storage)
6. Update this document, `CONTRIBUTING.md`, `docs/INSTALLATION.md`, and `README.md`

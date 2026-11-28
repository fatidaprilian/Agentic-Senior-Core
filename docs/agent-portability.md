# Agent Portability

ASC supports 23+ AI coding hosts at two tiers.

## Plugin-tier hosts

Full plugin support: hooks inject rules on every session, skills and commands are available on demand. No per-project files needed.

| Host | Plugin path | Hooks | Skills | Commands |
|------|------------|-------|--------|----------|
| Claude Code | `.claude-plugin/` | `hooks/hooks.json` | `skills/` | `commands/*.md` |
| Codex CLI | `.codex-plugin/` | `hooks/codex-hooks.json` (`Bash`, `apply_patch`) | `skills/` | `commands/*.md` |
| Copilot CLI | `.github/plugin/` | `hooks/copilot-hooks.json` | `skills/` | `commands/*.md` |
| Gemini CLI | `gemini-extension.json` | N/A (reads context file) | `skills/` | `commands/*.toml` |
| Devin | `.devin-plugin/` | `hooks/hooks.json` | `skills/` | N/A |
| Hermes | `plugin.yaml` | `__init__.py` (Python) | `skills/` | N/A |
| OpenCode | `.opencode/plugins/` | JS Plugin (`context`, `compaction`, `tool.execute.before`, `session.idle`) | `.opencode/skills/` | N/A |
| OpenClaw | `.openclaw/skills/` | N/A | `.openclaw/skills/` | N/A |
| Antigravity | `.agents/plugins/agentic-senior-core/` | `hooks.json` | `.agents/plugins/.../skills/` | N/A (skills invoked via `/<skill>`) |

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
| **Tier 2 (JS Plugin)** | OpenCode, Kilo Code | Context + compaction injection, `tool.execute.before` secret/dep/commit guard, `session.idle` |
| **Tier 3 (Skills Only)** | Gemini CLI, Roo Code, OpenClaw | Static rules + on-demand skills; pair with `asc install-git-hook` (`PreToolUse`/`Stop` unavailable) |
| **Tier 4 (Instruction-Only)** | Windsurf, Cline, GitHub Copilot VS Code, Kiro, Continue, Zed, Aider, OpenHands | Static rules only; pair with `asc install-git-hook` and CI quality gates (`asc status` surfaces fallback hint) |

### Hook event support by host

| Event | Claude Code | Codex CLI | Cursor | Google Antigravity |
|-------|------------|-----------|--------|-------------------|
| Session start | `SessionStart` | `SessionStart` | `sessionStart` (`additional_context`) | `SessionStart` (`injectSteps`) |
| Subagent start | `SubagentStart` | `SubagentStart` | N/A | N/A |
| Pre tool / shell | `PreToolUse` (`permissionDecision`) | `PreToolUse` (`Bash`, `apply_patch`, `exit 2` + `stderr`) | `beforeShellExecution`, `preToolUse` (`permission`) | `PreToolUse` (`decision: allow/deny/ask/force_ask`) |
| Post tool use | `PostToolUse` | `PostToolUse` (`apply_patch` supported) | `postToolUse` | `PostToolUse` (outputs `{}`) |
| Pre invocation | N/A | N/A | N/A | `PreInvocation` (`injectSteps` / `terminate`) |
| Post invocation | N/A | N/A | N/A | `PostInvocation` (`injectSteps` + `force_continue`) |
| Stop | N/A (future) | N/A (future) | N/A (future) | `Stop` (`decision: continue/allow`) |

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

1. Identify the host's plugin manifest format (JSON, YAML, TOML, or Python)
2. Create the manifest file at the host's standard path
3. If the host supports hooks, wire `session-start.js` and `subagent-start.js`
4. If the host supports skills, point to `skills/` or copy SKILL.md files
5. Add the path to `package.json` `files` array
6. Add a test assertion in `tests/adapter.test.mjs`
7. Update this document and `README.md`

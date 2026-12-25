# Installation & Supported Hosts

Agentic Senior Core supports 23+ AI coding agents across two enforcement layers:
1. **Instructional Layer**: Universal staff-engineer rules & on-demand skills loaded directly into the AI context.
2. **Mechanical Enforcement Layer**: Deterministic gates that prevent security and quality violations (such as duplicate dependencies, unauthorized git commits/pushes, and unverified git clones) from executing.

## Host Enforcement Matrix

| Host / AI Coding Tool | PreToolUse Real-Time Hard-Block | PostToolUse Advisory Nudge | Git Pre-Commit Deterministic Gate | Prompt-Level Rules |
|---|:---:|:---:|:---:|:---:|
| **Claude Code** | Active | Active | Active (opt-in `--with-git-hook`) | Always-on |
| **OpenAI Codex CLI** | Active | Active | Active (opt-in `--with-git-hook`) | Always-on |
| **Google Antigravity (App, IDE, CLI)** | Active (`decision: deny` / `force_ask`) | Active (`PostInvocation` & `Stop` verification gate) | Active (opt-in `--with-git-hook`) | Always-on |
| **GitHub Copilot CLI** | Active | Active | Active (opt-in `--with-git-hook`) | Always-on |
| **Cursor** | Active (PreToolUse) | Advisory (post-edit) | Active (opt-in `--with-git-hook`) | Always-on |
| **Windsurf, Kiro, Cline, Zed, Roo, Continue, etc. (18+ Hosts)** | None (Host API limitation) | None | Active (opt-in / `asc adapter`) | Always-on (Adapter) |

---

### Step 1: Install / Update the package

To install or forcefully update to the absolute latest version:

```bash
npm install -g @ryuenn3123/agentic-senior-core@latest
```

> [!TIP]
> **Why not `npm update -g`?** npm's update command aggressively respects SemVer restrictions and local cache, which can trap you on older patch versions. Always use `@latest` to forcefully pull the absolute newest build.

---

### Step 2: Set up for your AI tool

**Terminal agents** (Claude Code, Codex, Gemini, Copilot CLI) = install once, always-on, zero per-project files.
**IDE agents** = one file per project via `asc adapter`, or install once globally via `asc global` (below).

<details>
<summary><b>Claude Code</b> (terminal agent)</summary>

Rules load automatically via plugin hooks. No per-project files needed.

From inside Claude Code, add the marketplace then install:

```
/plugin marketplace add fatidaprilian/Agentic-Senior-Core
/plugin install agentic-senior-core@agentic-senior-core
```

Or from your terminal shell:

```bash
claude plugin marketplace add fatidaprilian/Agentic-Senior-Core
claude plugin install agentic-senior-core@agentic-senior-core
```

Or install as an auto-loading skills-directory plugin (`~/.claude/skills/agentic-senior-core/`):

```bash
asc global --claude
```

After install, every Claude Code session injects the rules on startup -- including subagents.

</details>

<details>
<summary><b>Codex CLI & Extension</b> (terminal & IDE agent)</summary>

Install via Codex plugin command:

```bash
codex plugin marketplace add fatidaprilian/Agentic-Senior-Core
codex plugin install agentic-senior-core
```

Or install global rules and plugin marketplace catalog via ASC CLI:

```bash
asc global --codex
```

Rules and hooks load automatically on every session with zero per-project files.

> [!IMPORTANT]
> **OpenAI Codex Hook Trust Review Note:**
> OpenAI Codex enforces a cryptographic SHA-256 trust model for all plugin hooks to prevent unauthorized script execution. Upon initial installation, Codex UI/TUI will prompt you to review and **Trust** the lifecycle hooks (`SessionStart`, `SubagentStart`, `PreToolUse`, `PostToolUse`).
> Once trusted, Codex records the SHA-256 hash in `~/.codex/config.toml` under `[hooks.state]` and executes without prompting again.

</details>

<details>
<summary><b>Gemini CLI</b> (terminal agent)</summary>

Auto-detected. Gemini CLI reads `gemini-extension.json` from the installed package and loads the canonical plugin rule. Commands are available as `.toml` format (`/asc`, `/asc-develop`, `/asc-review`, `/asc-test`, `/asc-backend`, `/asc-deploy`, `/asc-ui`, `/asc-pentest`, `/asc-qa`, `/asc-seo`).

</details>

<details>
<summary><b>Copilot CLI</b> (terminal agent)</summary>

Plugin files ship at `.github/plugin/`. After global npm install, register the plugin per your Copilot CLI version. Rules inject via hooks on every session.

</details>

<details>
<summary><b>Cursor</b> (IDE)</summary>

Run from your project root:

```bash
asc adapter --cursor
```

This copies one file to `.cursor/rules/agentic-senior-core.mdc` with official YAML frontmatter (`alwaysApply: true`). Cursor reads it automatically on every session. Repeat per project.

</details>

<details>
<summary><b>Windsurf / Devin Desktop</b> (IDE)</summary>

Windsurf was acquired by Cognition and renamed to Devin Desktop. Use `--devin` for the preferred path:

```bash
asc adapter --devin
```

This copies one file to `.devin/rules/agentic-senior-core.md` with `trigger: always_on` frontmatter. For legacy Windsurf installations:

```bash
asc adapter --windsurf
```

Repeat per project — or install once globally with `asc global --windsurf` (writes to modern `~/.windsurf/rules/agentic-senior-core.md` and legacy `~/.codeium/windsurf/memories/global_rules.md`, applying to all workspaces).

</details>

<details>
<summary><b>Cline</b> (VS Code extension)</summary>

```bash
asc adapter --cline
```

Copies one file to `.clinerules/agentic-senior-core.md`. Repeat per project — or install once globally with `asc global --cline` (rules land in `~/Documents/Cline/Rules/`, apply to all projects).

</details>

<details>
<summary><b>GitHub Copilot</b> (VS Code extension)</summary>

```bash
asc adapter --copilot
```

Copies one file to `.github/copilot-instructions.md` with `applyTo: '**'` frontmatter. Repeat per project — or install once globally with `asc global --copilot` (user-level instructions file in your VS Code profile, applies to all workspaces).

</details>

<details>
<summary><b>Kiro</b> (IDE)</summary>

```bash
asc adapter --kiro
```

Copies one file to `.kiro/steering/agentic-senior-core.md` with official `inclusion: always` frontmatter. Repeat per project. A global option exists (`asc global --kiro` → `~/.kiro/steering/`).

</details>

<details>
<summary><b>Continue</b> (VS Code extension)</summary>

```bash
asc adapter --continue
```

Copies one file to `.continue/rules/agentic-senior-core.md`. Repeat per project.

</details>

<details>
<summary><b>Zed</b> (IDE)</summary>

```bash
asc adapter --zed
```

Copies one file to `.zed/rules/agentic-senior-core.md`. Zed also reads `AGENTS.md` natively, so this is optional if you already have AGENTS.md in your project. Repeat per project.

</details>

<details>
<summary><b>Aider</b> (terminal agent)</summary>

```bash
asc adapter --aider
```

Copies one file to `CONVENTIONS.md` at project root. Aider reads this automatically. Repeat per project — or set it once globally in `~/.aider.conf.yml` with an absolute path into the npm package (`read: <npm root -g>/@ryuenn3123/agentic-senior-core/.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md`). That pointer auto-updates with `npm update -g`.

</details>

<details>
<summary><b>Kilo Code</b> (VS Code extension)</summary>

```bash
asc global --kilocode
```

**Recommended (Global)**: Installs native plugin to `~/.config/kilo/plugin/agentic-senior-core.js` and rules to `~/.config/kilo/rules/agentic-senior-core.md` (and Windows `%APPDATA%\kilo\`). Kilo Code loads global plugins automatically across all workspaces with zero per-project maintenance.

*Optional per-project setup:* `asc adapter --kilocode` generates local `.kilo/plugin/agentic-senior-core.js` and `.kilo/rules/agentic-senior-core.md` in the current workspace.

</details>

<details>
<summary><b>Roo Code</b> (VS Code extension)</summary>

```bash
asc adapter --roo
```

Generates `.roo/rules/agentic-senior-core.md` and installs 7 core meta-skills into `.roo/skills/`. Repeat per project — or install once globally with `asc global --roo` (`~/.roo/rules/` and `~/.roo/skills/`).

</details>

<details>
<summary><b>OpenHands</b></summary>

```bash
asc adapter --openhands
```

Copies one file to `.openhands/microagents/agentic-senior-core.md`. Repeat per project — or install once globally with `asc global --openhands` (`~/.openhands/microagents/`, loaded in all conversations for CLI/headless/dev modes; Docker runs need the directory mounted).

</details>

<details>
<summary><b>Google Antigravity (2.0, IDE, and CLI)</b></summary>

**Option A -- workspace rules (per project for 2.0 and IDE only):**

Copy the bundled plugin into your project's `.agents/plugins/` directory:

```bash
# Create the directory first, then copy the canonical bundle
mkdir -p .agents/plugins

# From the npm package (after Step 1)
cp -R "$(npm root -g)/@ryuenn3123/agentic-senior-core/.agents/plugins/agentic-senior-core" .agents/plugins/
```

PowerShell (Windows):
```powershell
New-Item -ItemType Directory -Force .agents\plugins
Copy-Item -Recurse "$(npm root -g)\@ryuenn3123\agentic-senior-core\.agents\plugins\agentic-senior-core" .agents\plugins\
```

Antigravity IDE and 2.0 read the bundled rule automatically with `trigger: always_on`. *(Note: Antigravity CLI does not support workspace plugins, use Option B for CLI).*

**Option B -- global install (all projects and ALL clients):**

One command (works on all platforms):

```bash
asc global --antigravity
```

This automatically stages the plugin bundle (skills, rules, and hooks) for:
- **Antigravity 2.0 & IDE** (`~/.gemini/config/plugins/agentic-senior-core/`)
- **Antigravity CLI** (`~/.gemini/antigravity-cli/plugins/agentic-senior-core/`)

If you previously installed to legacy locations (v5.8.4 or earlier), the old paths are cleaned up automatically.

> Note: `npm update -g` refreshes the npm package only. The global copy does not auto-update -- re-run `asc global --antigravity` after each update.

> **WSL / dual-environment:** `asc global --antigravity` writes to the HOME directory of the current environment. If you use both Windows native and WSL, run it separately in each terminal.

</details>

<details>
<summary><b>OpenCode</b></summary>

Install globally for OpenCode across all repositories:

```bash
asc global --opencode
```

This installs global rules to `~/.config/opencode/AGENTS.md`, the native plugin to `~/.config/opencode/plugins/agentic-senior-core.js`, and all skills to `~/.config/opencode/skills/`.

For a specific repository only:

```bash
asc adapter --opencode
```

This writes `AGENTS.md` at the project root, `.opencode/plugins/agentic-senior-core.js`, and `.opencode/skills/`.

</details>

<details>
<summary><b>Devin / Hermes / OpenClaw</b></summary>

Plugin manifests ship in the npm package at their standard paths (`.devin-plugin/`, `plugin.yaml`, `.openclaw/skills/`). After global npm install, each host auto-discovers or manually register per host docs.

</details>

<details>
<summary><b>All IDE adapters at once</b></summary>

```bash
asc adapter --all
```

Generates adapter files for Cursor, Devin Desktop, Windsurf, Cline, Copilot, Kiro, Continue, Zed, Aider, Kilo Code, OpenCode, Roo Code, and OpenHands in one go.

</details>

---

## Supported Hosts Summary

| Host | Type | Install | Per-project files? |
|------|------|---------|-------------------|
| Claude Code | Terminal agent | `/plugin install` | No |
| Codex CLI | Terminal agent | `codex plugins install` | No |
| Gemini CLI | Terminal agent | Auto-detected | No |
| Copilot CLI | Terminal agent | Plugin registration | No |
| Devin | Terminal agent | Auto-detected | No |
| Hermes | Terminal agent | Plugin registration | No |
| OpenCode | Terminal agent | `asc global --opencode` / `asc adapter --opencode` | No (global) / Yes (local) |
| OpenClaw | Terminal agent | Auto-detected | No |

| Antigravity IDE | IDE | `asc global --antigravity` | No (global) |
| Antigravity CLI | Terminal agent | `agy plugin install` | No |
| Cursor | IDE | `asc adapter --cursor` | Yes (1 file) — or paste User Rules once |
| Devin Desktop | IDE | `asc adapter --devin` | Yes (1 file) |
| Windsurf (legacy) | IDE | `asc global --windsurf` | No (global) — or `asc adapter --windsurf` |
| Cline | VS Code ext | `asc global --cline` | No (global) — or `asc adapter --cline` |
| GitHub Copilot | VS Code ext | `asc global --copilot` | No (global) — or `asc adapter --copilot` |
| Kiro | IDE | `asc adapter --kiro` | Yes (1 file) — global via `asc global --kiro` (buggy in some builds) |
| Continue | VS Code ext | `asc adapter --continue` | Yes (1 file) — or global config.yaml rules |
| Zed | IDE | `asc adapter --zed` | Yes (1 file) — or default rule in Rules Library |
| Aider | Terminal agent | `asc adapter --aider` | Yes (1 file) — or `read:` pointer in `~/.aider.conf.yml` |
| Kilo Code | VS Code ext | `asc global --kilocode` | No (global) — or `asc adapter --kilocode` |
| Roo Code | VS Code ext | `asc global --roo` | No (global) — or `asc adapter --roo` |
| OpenHands | Agent | `asc global --openhands` | No (global) — or `asc adapter --openhands` |

---

### Global install (all projects, zero project files)

Most IDE tools also support user-level rules that apply to **every project** — no files in any repo root. One command installs all user-level rules (add `--with-git-hook` to also configure a **Smart Global Git Pre-Commit Hook** at `~/.asc/global-hooks/pre-commit` via `git config --global core.hooksPath` without polluting team `.git/hooks` directories):

```bash
asc global --all
```

> [!WARNING]
> **Global shared-file behavior before running `asc global`:**
> - **Overwritten shared files:** `--codex` overwrites `~/.codex/AGENTS.md` and `--opencode` overwrites `~/.config/opencode/AGENTS.md` (back up custom global instructions first; the CLI warns if an existing non-ASC file is replaced).
> - **Merged shared configs (existing entries preserved):** `~/.cursor/hooks.json`, `~/.codex/config.toml`, and `~/.agents/plugins/marketplace.json`.
> - **Global Git config (opt-in `--with-git-hook` only):** sets `git config --global core.hooksPath` to `~/.asc/global-hooks` (delegates to local repo hooks first).
> - **Isolated paths (no user file overwrites):** Antigravity installs into `~/.gemini/config/plugins/agentic-senior-core/` and `~/.gemini/antigravity-cli/plugins/agentic-senior-core/` and does **not** touch `~/.gemini/GEMINI.md`; Claude, Cline, Roo, Kilo, Kiro, OpenHands, Windsurf (skips existing legacy `global_rules.md`), and Copilot use dedicated `agentic-senior-core` files or skill subfolders.

| Tool | Global location | Notes |
|------|----------------|-------|
| Google Antigravity (2.0, IDE, CLI) | `~/.gemini/config/plugins/...` and `~/.gemini/antigravity-cli/plugins/...` | Plugin bundle (skills, hooks, rules) |
| Codex CLI & Extension | `~/.codex/AGENTS.md` and `~/.agents/plugins/` | Global rules and plugin marketplace catalog |
| Cline | `~/Documents/Cline/Rules/` | Toggleable in the Cline rules panel |
| Kilo Code | `~/.kilocode/rules/` | Or point `instructions:` in `~/.config/kilo/kilo.jsonc` at the npm package path — that variant auto-updates |
| Kiro | `~/.kiro/steering/` | Some builds have global-steering loading bugs; fall back to `asc adapter --kiro` |
| OpenHands | `~/.openhands/microagents/` | CLI/headless/dev modes; Docker runs need the mount |
| Windsurf / Devin Desktop | `~/.codeium/windsurf/memories/global_rules.md` | 6,000-char global limit (ASC rules fit); skipped if you already have your own file |
| GitHub Copilot (VS Code) | VS Code profile `prompts/` folder | Installed as a user `*.instructions.md` with `applyTo: '**'` |
| Roo Code | `~/.roo/rules/` & `~/.roo/skills/` | Global rules and 7 core meta-skills |

Tools without a global rules **file** (manual one-time setup instead):

- **Cursor** — Settings → Rules → User Rules: paste the contents of `.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md` (plain text field; a global rules directory is still a Cursor feature request).
- **Zed** — Rules Library in the Agent Panel: create a rule from `.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md` and mark it as default (paper clip icon).
- **Continue** — add a rules block to the global `config.yaml`.
- **Aider** — add `read: <absolute path to npm package>/.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md` in `~/.aider.conf.yml`. This is a live pointer: it auto-updates with `npm update -g`, no re-copy ever.

Global rules load first; per-project adapter files (if present) take precedence on conflicts in every tool that supports both.

### Updating

Already installed? Always force-install the latest release build with `@latest`:

```bash
npm install -g @ryuenn3123/agentic-senior-core@latest
```

Terminal agent plugins pick up the new version automatically on next session. Global installs and IDE adapter files are static copies — after updating, re-run `asc global --all` once and `asc adapter --all` in each project that uses per-project files. (Aider's `read:` pointer and Kilo's `kilo.jsonc` path variant auto-update — nothing to re-run.)

### Uninstalling

Remove ASC cleanly without touching custom rules, hooks, or skills from other tools:

```bash
# Preview what would be removed first
asc uninstall --all --dry-run

# Remove workspace adapter files & git hooks in the current project
asc uninstall

# Remove all global host installs & ~/.asc/global-hooks (preserves preferences/cache)
asc uninstall --global

# Or target a single global host
asc uninstall --global --antigravity   # or --opencode, --codex, --cursor, --claude, ...

# Remove workspace adapters, all global installs, and out-of-repo ASC state
asc uninstall --all --purge-data

# Finally remove the CLI package (and any marketplace-managed plugins if used)
npm uninstall -g @ryuenn3123/agentic-senior-core
```

If you installed via native plugin marketplaces or configured manual rule hosts:
- **Claude Code marketplace**: `claude plugin uninstall agentic-senior-core@agentic-senior-core`
- **Codex CLI marketplace**: `codex plugin uninstall agentic-senior-core`
- **Manual rules**: remove ASC text from Cursor User Rules, Zed Rules Library, Continue `config.yaml`, or the `read:` line in `~/.aider.conf.yml`.

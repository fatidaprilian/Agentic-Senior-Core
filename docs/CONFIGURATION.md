# Configuration Overrides

By default, Agentic Senior Core's hooks (Duplicate-Code detection and Dependency protection) are **ON** and actively running. They use sane default configurations that work perfectly for most projects.

> [!NOTE]
> **You do NOT need to create a configuration file to turn features on.** 
> All hooks operate silently in the background with their default settings as soon as you install ASC in your agent.

You only need to configure `.asc/` if you want to **override** the default behavior (e.g., ignoring specific folders or whitelisting a specific dependency).

## Zero-Footprint Out-of-Repo Configuration (Default)

To avoid adding ASC-specific files into shared or team repositories, per-project profiles, codebase caches, dependency allowlists, `bootstrap` preferences, and evidence logs are stored outside the repository under `$ASC_CONFIG_HOME` (or `$XDG_CONFIG_HOME/agentic-senior-core` on Linux/macOS, defaulting to `~/.config/agentic-senior-core`):

```text
~/.config/agentic-senior-core/projects/<projectHash>/
├── config.json
├── codebase-profile.json
├── dependency-allowlist.json
├── adaptive_preferences.json
├── evidence.jsonl
├── evidence-rollup.json
├── learning-state.json
├── pending-candidates.json
├── session-budget/
└── tee/
```

**Repo Identity Key & Temp-Folder Guard:** `<projectHash>` is resolved deterministically without spawning `git` via normalized `remote.origin.url` (with embedded `user:pass@` credentials stripped) → fallback `git-common-dir` (so `git worktree` checkouts and multi-IDE switches share history directly) → fallback workspace path (case-sensitive on Linux, case-insensitive on Windows). When a repository advances from `path` → `git-common-dir` → `remote.origin.url`, out-of-repo project stores migrate automatically (with read-only legacy fallback in OpenCode). Workspaces under OS temp directories (`os.tmpdir()`, `/tmp`, `/var/tmp`, `%LOCALAPPDATA%\Temp`) never persist orphan project folders unless `ASC_CONFIG_HOME` is explicitly set.

ASC automatically inspects repository signals read-only—separating strong collaboration signals (`CODEOWNERS`, PR/MR templates, human multi-author git history over `100` commits after filtering known AI-agent bots and collapsing `.mailmap` aliases via `%aN|%aE`) from weak starter signals (`.husky/`, `lefthook.yml`, `AGENTS.md`/`CLAUDE.md`, `components.json` with proven single-author `>= 5`-commit protection)—to switch between `solo` and `team-guest` defaults (`team-guest` disables subjective aesthetic UI slop notes while preserving security, engineering, and accessibility checks). If a manual `solo` override conflicts with newly detected team signals, `SessionStart` and `asc profile` surface a notice to run `asc profile --reset`.

Use `asc profile` to inspect or override settings without touching the repository root:

```bash
asc profile                          # Show detected context and out-of-repo store path
asc profile --scan                   # Scan conventions and cache codebase-profile.json
asc profile --set team-guest         # Force team-guest zero-footprint mode
asc profile --ui-aesthetic on|off    # Toggle subjective aesthetic slop notes
asc profile --copy-audit advisory    # Set Stop copy audit mode (advisory | block | off)
asc profile --allow-dep uuid         # Allow a dependency in out-of-repo allowlist
asc profile --reset                  # Return to automatic read-only detection
```

## Evidence Learning & Privacy Controls (`asc insights` / `asc learn`)

Evidence-backed learning is **ON by default** across Antigravity and OpenCode (`host`-tagged per record) and strictly isolated per repository:

- **Outcome Buckets, Verification Tracking & Auto-Tuning:** `evidence.jsonl` (auto-capped at 2,000 lines, `60`-day default window, with weekly summaries compiled into `evidence-rollup.json` on `SessionStart`) records `hook_hit`, `hook_outcome` (`confirmed_fix`, `explicit_override`, `unaddressed`), `verification_outcome`, `git_revert`, and `explicit_correction`. Pending outcomes are re-checked against actual files on disk (including inline `// asc-ignore:<ruleId> -- <reason>` overrides) at `Stop` and stale `SessionStart`. Metrics separate `overrideRate` (`explicit_override`), `fixRate` (`confirmed_fix`), and `ignoreRate` (`unaddressed`) instead of collapsing them: rules with `>= 5` settled outcomes auto-demote noisy `block` gates (`NOISY` at `>= 15%` override rate, fast-path after `3` consecutive overrides) and flag `LOW-IMPACT` `advisory` rules when `overrideRate >= 30%` or `ignoreRate >= 80%` with `fixRate < 10%`; protected security rules (`pre-write-secret`, `shell-pipe-to-shell`, `git-clone-insecure`, `sec-*`) never auto-demote.
- **Ranked Frozen Preferences & Passive Shadow Mode:** `asc learn shadow <ruleId>` tracks candidate rules silently (`SHADOW`) without user-facing noise. Approved preferences inject at `SessionStart` ranked by source (`project` before `global`), verification confidence, and recency.
- **Out-of-Repo Slice & Audit Watermark State (`learning-state.json`):** Zero files are written into the target repository root. `learning-state.json` stores transient `turnBlastRadius` counters (auto-reset on `SessionStart` and `Stop`, firing an advisory `[ASC Blast Radius]` nudge once per turn at `>= 5` production files or `>= 250` net LOC) and `auditWatermark` (`commitSha`, `scope`, `verdict`, `blockingCount`, `ts`) so re-auditing the same `HEAD` in a new session enters `Pass-2 Scope Freeze` automatically.
- **Host-LLM Scout & Explicit Promotion:** `asc insights --scout-payload` packages anonymized behavioral clusters for the active LLM host to distill without extra API keys. Candidates (`pending-candidates.json`) surface in a 2-slot `[ASC Scout]` nudge once `evidenceCount >= 2` and require explicit approval via `asc learn approve <id>`. Project-specific paths, schemas, and notes stay locked in `<projectHash>`; only context-free rules (`contextFree: true`) verified across `>= 2` distinct repos appear for global promotion (`asc learn promote --approve`), and `asc insights --anonymize` outputs share-safe reports.

```bash
asc insights                              # View 3-bucket rates, verification stats, reverts, and tuning
asc insights --anonymize                  # Strip workspace paths/repo names for shareable diagnostics
asc insights --scout-payload [--mark-distilled]  # Export anonymized clusters for Host-LLM distillation
asc learn status                          # Show learning mode, shadow rules, and pending candidates
asc learn record --summary "..."          # Save a preference with context-leak checking
asc learn record --provisional --summary "..."  # Save a 21d provisional rule (15-rule cap, auto-graduates)
asc learn undo [<id|pattern>]             # Revert the latest or specified learned rule
asc learn override <ruleId>               # Record an explicit false-positive override for a rule
asc learn shadow <ruleId> [--off]         # Test a rule silently in passive shadow mode
asc learn stage --summary "..."           # Stage a Host-LLM Scout candidate into pending-candidates.json
asc learn candidates                      # List pending Host-LLM Scout candidates
asc learn approve <id> | reject <id>      # Approve or reject a staged candidate rule
asc learn promote [--approve <n>]         # Review or approve context-free global rules across >= 2 repos
asc learn dismiss [--all]                 # Snooze/dismiss active learning nudge (14d)
asc learn off|on [--global]               # Disable or re-enable learning per repo or globally
asc learn clear [--all]                   # Wipe project (or all) evidence logs in one command
```

## Optional In-Repo `.asc/` Folder (Opt-In for Solo / ASC-Adopted Repos)

If a repository explicitly adopts ASC and wants overrides committed to Git, create an `.asc/` folder in the repository root. Hooks check out-of-repo configuration first and fall back to `.asc/` when present.

### `dedup-config.json`

This file controls the behavior of the Duplicate-Code gate (`jscpd` scanner) that runs every time an AI agent edits a file.

Create `.asc/dedup-config.json`:
```json
{
  "mode": "advisory",
  "minTokens": 30,
  "ignoreDirs": ["tests", "migrations", "generated", "node_modules"]
}
```

- **`mode`**: `advisory` (default) injects a soft reminder (`systemMessage` in Antigravity, `additionalContext` in Claude/Codex). `block` enforces a blocking gate (`force_continue` in Antigravity, `{ decision: "block" }` in Claude Code, or deny in Codex/Copilot), forcing the agent to resolve duplication before proceeding.
- **`minTokens`**: The minimum token match threshold for considering a block of code duplicated (default: 30).
- **`ignoreDirs`**: Folders to skip during scanning to improve performance and avoid false positives.

### `dependency-allowlist.json`

This file provides an escape hatch for the Dependency Gate and Git Clone Gate:
1. **Dependencies**: By default, ASC hard-blocks `block`-tier packages that duplicate standard library or platform features (`left-pad`, `is-odd`, `node-fetch`, `rimraf`) and issues contextual advisories for `review`-tier packages (`lodash`, `moment`, `uuid`). Allowlist justified packages here.
2. **Repositories (HalluSquatting Mitigation)**: ASC hard-blocks `git clone` to unverified repositories. Whitelist trusted repositories here.

Create `.asc/dependency-allowlist.json`:
```json
{
  "allowedDependencies": [
    "lodash",
    "uuid"
  ],
  "allowedRepositories": [
    "https://github.com/my-org/my-private-lib",
    "trusted-org/common-utils"
  ]
}
```

Any dependency or repository listed here will bypass the hard-block and proceed successfully.

## Context Protection (`ascx` Auto-Wrap & Compaction Ledger)

ASC keeps long-session tool output compact without adding MCP tool schemas or native SQLite dependencies:

- **Automatic 3-Phase Session Budget (Default-On):** After Stage 1 security gates allow a command, hooks track tool calls and transcript size per session in out-of-repo `session-budget/`:
  - `short` (`<= 11` tool calls and `< 120 KB` transcript): passthrough (`ascx` auto-wrap stays off for zero latency overhead).
  - `medium` (`12-34` tool calls or `>= 120 KB`) and `long` (`> 34` tool calls, `>= 350 KB`, or post-compaction): safe non-piped verification commands (`git status/diff`, `npm test/build/install`, `tsc`, `rg`, `pytest`, `go test`, `cargo test`, `curl`, `node <file>`) automatically wrap via `ascx`, provided `ascx` is present on `PATH`.
- **On-Demand Raw Slices (`ascx inspect`):** Raw full output for compressed commands is isolated per project under `~/.config/agentic-senior-core/projects/<projectHash>/tee/`. Use `ascx inspect --list`, `ascx inspect <12-hex-id> --grep "<pattern>"`, or `--lines A-B` / `--tail N` (hard-capped at 80 lines / 4,000 chars per call).
- **Deterministic Compaction Recovery:** On compaction boundaries (`PreCompact`, `SessionStart(compact)`, OpenCode `session.hook("compaction")`), ASC injects pinned invariants, sanitized `git status --porcelain -uall` paths, latest verification outcome, and recent `tee` IDs without copying raw file/stdout text.
- **Coexistence Warning (`context-mode`):** MCP tools such as `context-mode` (`ctx_execute`) execute shell/code inside an MCP server and bypass host shell `PreToolUse` gates. If you install `context-mode` alongside ASC, disable or restrict `ctx_execute` while ASC guardrails are active.

## Environment Variables

### `ASC_CACHE_SAFE=1` & `ASC_AUTO_WRAP=0`

PointFive (arXiv:2607.12161; 2,908 paired runs) showed that overly aggressive compression can increase billed cost if it breaks prompt-cache locality.

- **`ASC_CACHE_SAFE=1`**: switches `ascx` to near-passthrough mode (emits raw output with the audit footer) and skips hook auto-wrap.
- **`ASC_AUTO_WRAP=0`**: disables `PreToolUse` / `shell.create.before` command wrapping while keeping security gates, `ascx inspect`, digest adapters, and compaction ledgers active.

```bash
# PowerShell
$env:ASC_CACHE_SAFE = "1"
$env:ASC_AUTO_WRAP = "0"
$env:ASC_LEARN_MODE = "ephemeral"   # or "off"

# POSIX shell (Linux/macOS)
export ASC_CACHE_SAFE=1
export ASC_AUTO_WRAP=0
export ASC_LEARN_MODE=ephemeral     # keeps session signals in tmp only
```

---

## Static Analysis & SAST Recommendations (P7)

While ASC provides zero-dependency real-time security pattern detection (scanning for unvalidated SSRF destinations, direct log injection, and hardcoded credentials), for deep repository-wide SAST scanning we recommend integrating:

- **Semgrep (OWASP Top 10 ruleset)**: Add `semgrep --config p/owasp-top-ten` to your CI pipeline or local git pre-commit hooks for comprehensive taint tracking.
- **`eslint-plugin-security` (Node/TypeScript)**: Catch prototype pollution, unsafe regular expressions, and non-literal fs/child_process calls at lint time.
- **Bandit (Python)**: Static analysis for Python AST security vulnerabilities.

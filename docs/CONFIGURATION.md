# Configuration Overrides

By default, Agentic Senior Core's hooks (Duplicate-Code detection and Dependency protection) are **ON** and actively running. They use sane default configurations that work perfectly for most projects.

> [!NOTE]
> **You do NOT need to create a configuration file to turn features on.** 
> All hooks operate silently in the background with their default settings as soon as you install ASC in your agent.

You only need to configure `.asc/` if you want to **override** the default behavior (e.g., ignoring specific folders or whitelisting a specific dependency).

## Zero-Footprint Out-of-Repo Configuration (Default)

To avoid adding ASC-specific files into shared or team repositories, per-project profiles, dependency allowlists, and `bootstrap` preferences are stored outside the repository at:

```text
~/.config/agentic-senior-core/projects/<projectHash>/
├── config.json
├── dependency-allowlist.json
└── adaptive_preferences.json
```

ASC automatically inspects repository signals read-only (`CODEOWNERS`, `.husky/`, `lefthook.yml`, `components.json`, multi-author git history) to switch between `solo` and `team-guest` defaults (`team-guest` disables subjective aesthetic UI slop notes while preserving security, engineering, and accessibility checks).

Use `asc profile` to inspect or override settings without touching the repository root:

```bash
asc profile                          # Show detected context and out-of-repo store path
asc profile --set team-guest         # Force team-guest zero-footprint mode
asc profile --ui-aesthetic on|off    # Toggle subjective aesthetic slop notes
asc profile --copy-audit advisory    # Set Stop copy audit mode (advisory | block | off)
asc profile --allow-dep uuid         # Allow a dependency in out-of-repo allowlist
asc profile --reset                  # Return to automatic read-only detection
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

## Environment Variables

### `ASC_CACHE_SAFE=1` — cache-safe ascx mode

PointFive (arXiv:2607.12161; 2,908 paired runs) found that aggressive output compression can *raise* total billed cost by breaking prompt-cache locality — cache traffic dominates API cost, and rewritten output invalidates it. Only minimal compression was cost-neutral.

With `ASC_CACHE_SAFE=1`, `ascx` switches to near-passthrough mode: raw command output is emitted unchanged, with only the `[ascx]` cost-audit footer appended. Use it to compare the billed cost of ascx-on vs ascx-off without uninstalling anything (see `benchmarks/METHODOLOGY.md`).

```bash
# PowerShell
$env:ASC_CACHE_SAFE = "1"

# cmd
set ASC_CACHE_SAFE=1
```

---

## Static Analysis & SAST Recommendations (P7)

While ASC provides zero-dependency real-time security pattern detection (scanning for unvalidated SSRF destinations, direct log injection, and hardcoded credentials), for deep repository-wide SAST scanning we recommend integrating:

- **Semgrep (OWASP Top 10 ruleset)**: Add `semgrep --config p/owasp-top-ten` to your CI pipeline or local git pre-commit hooks for comprehensive taint tracking.
- **`eslint-plugin-security` (Node/TypeScript)**: Catch prototype pollution, unsafe regular expressions, and non-literal fs/child_process calls at lint time.
- **Bandit (Python)**: Static analysis for Python AST security vulnerabilities.

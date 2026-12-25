# Changelog

## 6.34.1

### Changed & Fixed
- **Automatic learning loop hardening & zero-install fallback (`hooks/learn-cli.cjs`, `hooks/core/{evidence-store,stop-eval}.cjs`, `hooks/hosts/cursor/stop-verify-gate.js`, `lib/opencode-plugin/agentic-senior-core.js`)**: Fixed `detectCorrectionIntent` so dotted identifiers/paths (`console.log`, `req.body`, `src/greet.js`) are not truncated and casual EN/ID corrections (`salah`, `di project ini`, `pake`, `ga boleh`, `no`, `don't`) are captured; bundled self-contained `hooks/learn-cli.cjs` as an automatic `[ASC Reflect]` fallback when `asc` is absent from `PATH`; enabled `[ASC Reflect]` on pure correction turns even with zero file edits; added cross-host chat correction staging across Claude Code, Codex CLI, Cursor, and OpenCode; and switched OpenCode `session.context` to reload `adaptive_preferences.json` dynamically per turn.
- **Claude Code official hook schema alignment (`hooks/hooks.json`, `hooks/hosts/claude/{pre-tool,user-prompt-submit}.js`, `hooks/core/stop-eval.cjs`)**: Removed `permissionDecision: 'allow'` from Claude `PreToolUse` `updatedInput` rewrites so `ascx` wrapping no longer auto-approves commands; registered exec-form `UserPromptSubmit` (`user-prompt-submit.js`) stripping `<pasted_content>` blocks, staging `chat-claude` corrections, and injecting deduplicated BM25 `[ASC Scoped Preferences]` with `matchCount` tracking; and updated `runStandardStopHook` to honor `background_tasks` and read `VERDICT: CLEAN / APPROVE` from `last_assistant_message` in addition to `transcript_path`.

### Tests
- Isolated `ASC_CONFIG_HOME` in subprocess hook tests (`tests/{cursor-hooks,host-parity,review-structure}.test.mjs`) so live user `autoShadowedRules` never cause false test failures, updated `tests/context-budget-rewrite.test.mjs`, and added regression coverage in `tests/{evidence-learning,opencode,claude-plugin}.test.mjs` (`287/287` passing).

## 6.34.0

### Added
- **Opt-in Technical SEO & Search Engineering skill (`skills/asc-seo/`, `commands/asc-seo.{md,toml}`, `skills/asc/SKILL.md`, `rules/agentic-senior-core.md`, `plugin.yaml`, `scripts/sync-check.mjs`, `lib/cli/commands/uninstall.mjs`, `eval/routing-eval.json`, `benchmarks/harness/eval-15-units.mjs`, `README.md`, `CONTRIBUTING.md`, `docs/{architecture,INSTALLATION,GROUNDING}.md`)**: Added 10th canonical skill `asc-seo` (7 default + 3 opt-in, `disable-model-invocation: true`, Codex `allow_implicit_invocation: false`) with Smart Mode (`audit-only` by default with 1-line fix offer; explicit Build/Migration mode), 3 scale-proportional tiers, allowlisted primary-domain live verification (`developers.google.com/search/docs`, `web.dev`, `schema.org`, `rfc-editor.org`) with dated `2026-12` offline fallback, anti-slop bans (`<meta name="keywords">`, sitemap `<priority>`/`<changefreq>`, retired rich results including May 2026 `FAQPage`, non-ranking `llms.txt`, `robots.txt` vs `noindex` conflicts, bulk `301 -> /` Soft 404s), and 3 on-demand 1-hop references (`crawl-index-architecture.md`, `metadata-schema-i18n.md`, `cwv-verification-migrations.md`). Updated routing dataset to `66` cases across `10` skills.
- **Zero-dependency `asc preview --seo` inspection (`lib/cli/commands/preview.mjs`, `bin/agentic-senior-core.js`)**: Added composable `--seo` flag capturing raw HTTP/HTML signals (`redirect: 'manual'`, status code, `Location`, `X-Robots-Tag`, raw body text) alongside single-session Chromium CDP DOM checks (canonicals, duplicate canonical detection, `metaRobots`, `htmlLang`, `viewport`, Open Graph, `hreflang`, JSON-LD parse & `@type`/`@graph`, missing image `alt` excluding decorative `alt=""`, non-crawlable anchors, and `suspectedCsrOnly` delta skipped on `3xx` redirects) with raw-only fallback when Chromium CDP is unavailable.

### Tests
- Added `tests/seo-structure.test.mjs`, expanded `tests/preview.test.mjs` with unit, Chromium CDP, and local ephemeral HTTP `200`/`301` coverage, and updated `tests/{routing-eval,workflow-subskills,opencode,roo-code,autonomy-and-watermark}.test.mjs`.

## 6.33.1

### Changed & Fixed
- **Orthogonal skill map & endpoint trigger separation (`skills/{asc,asc-develop,asc-backend}/SKILL.md`, `commands/asc.{md,toml}`, `README.md`, `docs/architecture.md`, `eval/routing-eval.json`)**: Grouped the 9 canonical skills into 4 explicit categories (`Workflow (HOW)`, `Domain (WHAT)`, `Opt-In Audits`, `Meta & Setup`), added routing triggers (`"which skill should I use"`, `"list ASC skills"`, `"daftar skill"`, `"skill apa yang dipakai"`) and an orthogonal composition rule to `/asc` (relabelled from `Architecture & Meta` to `Meta, Setup & Learning`), relabelled `/asc-develop` to `Feature Planning & Delivery` and removed endpoint triggers (`"creating an endpoint"`, `"build this endpoint"`, `"bikin endpoint"`) so endpoint creation routes solely to `/asc-backend`, and updated `eval/routing-eval.json` metadata (`60` cases, `9` skills) plus `dev-03`/`dev-06`.
- **Auto-prune stale `asc-*` skill folders (`lib/cli/commands/{global,adapter}.mjs`)**: Updated `copyOwnedSubdirs` to remove obsolete `asc` / `asc-*` subdirectories during `asc global`, `asc update`, and `asc adapter` syncs while keeping user-authored custom skills intact.

### Tests
- Added endpoint trigger separation and `/asc` routing checks in `tests/routing-eval.test.mjs`, and stale `asc-legacy-stale` pruning coverage (workspace + global) in `tests/opencode.test.mjs`.

## 6.33.0

### Added & Refined
- **Opt-in Exploratory QA & Release Readiness skill (`skills/asc-qa/`, `commands/asc-qa.{md,toml}`, `skills/asc-test/references/uat.md`, `skills/asc/SKILL.md`, `plugin.yaml`, `scripts/sync-check.mjs`, `lib/cli/commands/uninstall.mjs`, `docs/{architecture,INSTALLATION}.md`, `CONTRIBUTING.md`, `eval/routing-eval.json`, `benchmarks/harness/eval-15-units.mjs`)**: Added 9th canonical skill `asc-qa` (7 default + 2 opt-in, `disable-model-invocation: true`, Codex `allow_implicit_invocation: false`) with default `audit-only` posture, Browser Discovery Ladder (reusing host browser tools or installed system browsers via `asc preview --audit --mobile --scroll` before offering `@playwright/cli` / Playwright), 3 execution tiers (`Quick` / `Standard` / `Exhaustive`), SBTM/SFDPOT/HICCUPPS exploratory charters, Proof-of-Bug triage (`P0`-`P3` Severity vs Priority), ISO/IEC 25010 health scoring, and Go/No-Go release readiness checklists. Updated routing dataset to 60 cases and cross-referenced `/asc-qa` from `asc-test/references/uat.md`.
- **`asc-pentest` hardening (`skills/asc-pentest/SKILL.md`, `references/{pentest-task-tree,scanner-orchestration}.md`)**: Adopted Dual-View Session Ledger (`Asset Inventory` + `Exploration & Hypothesis Ledger` linked by Anchor IDs), White-Box Source-to-Sink mapping during `DISCOVER`, untrusted target output prompt-injection framing, strict redirect/host allowlist and probe-budget brakes (no blind `curl -L`, explicit Human Gate before `EXPLOIT`), and an Exploit-to-Regression Bridge to `/asc-test`.
- **3-layer human-readable microcopy in `asc-ui` (`skills/asc-ui/{SKILL.md,references/copy-deck.md}`, `hooks/page-copy-audit.cjs`, `hooks/core/{post-edit-eval,stop-eval}.cjs`)**: Added Terminology Glossary Lock, Slot Contracts & word budgets, and 1-Pass Self-Critique Gate in `copy-deck.md`; added advisory `checkMicrocopyQuality` detectors (`VAGUE_CTA_COPY`, `UNHELPFUL_ERROR_COPY`, `AMBIGUOUS_CONFIRMATION_COPY`, `OPERATIONAL_EXCLAMATION_FLUFF`) emitted as `[ASC Microcopy Note]` without altering blocking `totalViolations`; and extended Stop-hook semantic UI review to check domain term consistency, dialog button pairs, and button-to-handler alignment.
- **3-Tier Adaptive Autonomy, Idea Pre-Mortem & Cross-Session Audit Watermark (`rules/agentic-senior-core.md`, `skills/asc-develop/{SKILL.md,references/execution-plans.md}`, `skills/asc-review/{SKILL.md,references/review-protocol.md}`, `hooks/{constants.cjs,core/{evidence-store,post-edit-eval,session-context,stop-eval}.cjs,hosts/{antigravity,cursor}/stop-verify-gate.js}`, `lib/{opencode,kilo}-plugin/agentic-senior-core.js`)**: Extended `Claim Evaluation Protocol` with pre-mortem and Decision Ladder checks for open-ended ideas; replaced default continuous multi-slice runs with 3-Tier Adaptive Autonomy and Slice-Gated Execution (plus out-of-repo `[ASC Blast Radius]` advisory at `>= 5` production files or `>= 250` net LOC); and added out-of-repo `auditWatermark` persistence across Claude, Codex, Antigravity, Cursor, and OpenCode V2 so re-auditing the same commit enters Pass-2 Scope Freeze automatically.

### Fixed
- **`asc doctor` dry-run isolation (`lib/cli/commands/doctor.mjs`)**: Ran hook dry-runs with an isolated temporary `ASC_CONFIG_HOME` directory cleaned up in `finally` so user-local `autoShadowedRules` never trigger false doctor failures or pollute live evidence logs.
- **Microcopy error regex (`hooks/page-copy-audit.cjs`)**: Allowed trailing `!` in `UNHELPFUL_ERROR_RE` so exclamation-terminated error copy (such as `"Terjadi kesalahan!"`) is flagged properly.

### Tests
- Added `tests/qa-structure.test.mjs` and `tests/autonomy-and-watermark.test.mjs` (covering Antigravity stop/session-start and OpenCode V2 context watermark parity); updated `tests/{workflow-subskills,routing-eval,opencode,roo-code,pentest-structure,ui-structure}.test.mjs` (`275` total tests).

## 6.32.0

### Added & Refined
- **Undo-First Provisional Auto-Learn & Event-Gated Host-LLM Reflection (`lib/core/adaptive-preferences.mjs`, `lib/cli/commands/{learn,insights}.mjs`, `hooks/core/{evidence-store,stop-eval}.cjs`, `hooks/hosts/{antigravity,cursor}/stop-verify-gate.js`, `lib/{opencode,kilo}-plugin/agentic-senior-core.js`, `rules/agentic-senior-core.md`, `skills/asc/SKILL.md`)**: Added `asc learn record --provisional` (21-day TTL, 120-char summary cap, 15-rule active cap evicting oldest provisional rules first, security-weakening rejection, auto-graduation on reinforcement/`matchCount >= 2`) and 1-command `asc learn undo [<id|pattern>]` with `undoneRulePatterns` tracking; wired event-gated `[ASC Reflect]` on `Stop` hooks (firing at most once on user corrections, `git_revert`, or `friction_signal` with zero overhead on clean turns, plus semantic UI/copy slop check when UI files changed); added Track 1 auto-quiet (`autoShadowedRules`) moving non-security advisory rules with `ignoreRate >= 80%` (`n >= 10`, `0` fixes) to passive `shadow` mode; and filtered expired provisional rules in OpenCode context injection.

### Fixed
- **AI slop & copy detector precision (`hooks/core/post-edit-eval.cjs`, `hooks/lib/known-ui-slop-patterns.json`, `tests/ui-structure.test.mjs`)**: Added `maskRegexLiterals` for JS/TS/JSX/TSX files so `copy-*` rules skip regex literals and `new RegExp(...)` definitions; masked string literals and skipped `.md` docs for `code-decorative-banner` and `code-step-narration`; exempted navigation/command chrome (`Navbar`, `Header`, `Footer`, `Sidebar`, `Topbar`, `CommandPalette`) from `page-copy-audit`; excluded square/icon buttons (`< 50px`, explicit `h-[...]`, or `aria-label`) from `ui-fixed-button-width`; and tightened `ui-glassmorphism` so opaque sticky headers with subtle `backdrop-filter: blur(...)` do not trigger false positives.

### Tests
- Added regression coverage in `tests/{adaptive-preferences,evidence-learning,claude-plugin,opencode,ui-structure}.test.mjs` (`266/266` passing).

## 6.31.0

### Added & Refined
- **Cross-host `Stop` verification gate parity (`hooks/core/stop-eval.cjs`, `hooks/hosts/{antigravity,claude,codex,cursor}/stop-verify-gate.js`, `hooks/{hooks,codex-hooks}.json`, `lib/cli/commands/adapter.mjs`, `docs/agent-portability.md`)**: Extracted shared turn-verification evaluation into `stop-eval.cjs` and added `Stop` verification gates across Claude Code, Codex CLI, and Cursor (wiring Cursor shell/edit turn tracking and adapter generation), preventing agents from terminating after production code edits without running verification.
- **Skill invocation telemetry (`hooks/core/{evidence-store,pre-tool-eval}.cjs`, `lib/cli/commands/insights.mjs`, `lib/{opencode,kilo}-plugin/agentic-senior-core.js`)**: Recorded `skill_invocation` events across command-hook hosts, OpenCode, and Kilo Code and surfaced top invoked skills in `asc insights` (`Skills:` summary).
- **Methodology, prompt craft, long-session & Codex opt-in upgrades (`rules/agentic-senior-core.md`, `skills/{asc,asc-develop,asc-review,asc-test}/references/*.md`, `skills/asc-pentest/agents/openai.yaml`)**: Added no-op pruning, leading-word/positive prompting, and environment-first retro rules in `writing-skills.md`; explicit fresh-context-window subagent rule in `subagent-orchestration.md`; optional Two-Axis Review (`Standards` vs `Spec`) in `review-protocol.md`; vertical-slice TDD plus tautological-test, mock-drift, and SDK-seam rules in `tdd-cycle.md`; repro minimization, competing falsifiable hypotheses, `[DEBUG-<id>]` tagged logs, and flaky rate amplification in `systematic-debugging.md`; PR `Merge Danger` (`Door` + `Blast radius`) in `git-and-pr-writing.md`; Expand-Migrate-Contract wide-refactor exception and OS-temp long-session handoff in `execution-plans.md`; and Codex `agents/openai.yaml` (`allow_implicit_invocation: false`) for opt-in `asc-pentest`.
- **Maintenance & tests (`tests/{claude-plugin,codex-plugin,cursor-hooks,evidence-learning,opencode,pentest-structure}.test.mjs`)**: Added regression coverage for cross-host `Stop` gates, `skill_invocation` telemetry, and `asc-pentest` Codex opt-in metadata, and removed unused `.mailmap`.

## 6.30.2

### Changed & Fixed
- **Full surgical `asc uninstall` (`lib/cli/commands/uninstall.mjs`, `lib/cli/commands/global.mjs`)**: Added `--global` (`--<target>` across all 12 global hosts plus `--git-hook`), `--all`, `--purge-data`, `--help`, and `REPOSITORY_ROOT` protection while keeping bare `asc uninstall` workspace-scoped. Tightened `isAscOwnedFile` to strip stacked YAML frontmatter and require ownership headers, cleanly removed only ASC entries from shared `skills/` folders, Cursor/Codex hook JSONs, `~/.codex/config.toml`, `~/.agents/plugins/marketplace.json`, and `git config --global core.hooksPath` (when pointing at `~/.asc/global-hooks`), and retired legacy `scripts/uninstall.js`.
- **Surgical global & workspace installers (`lib/cli/commands/global.mjs`, `lib/cli/commands/adapter.mjs`)**: Preserved custom skills in shared `.opencode/skills`, `.roo/skills`, and `.kilo/skills` directories, preserved sibling plugins and `marketplace.json` entries under `~/.agents/plugins/`, removed only ASC-owned hooks from `~/.gemini/antigravity-cli/hooks.json` and only ASC skill folders (`asc`/`asc-*`) from `~/.codex/skills` and `~/.agents/skills`, and added overwrite warnings when overwriting existing non-ASC `~/.codex/AGENTS.md` or `~/.config/opencode/AGENTS.md`.
- **Docs & tests (`README.md`, `docs/INSTALLATION.md`, `bin/agentic-senior-core.js`, `tests/uninstall.test.mjs`)**: Documented workspace, global, and `--purge-data` uninstall flows alongside CLI help and added regression coverage.

## 6.30.1

### Fixed
- **Antigravity post-compaction recovery**: Updated `hooks/hosts/antigravity/ladder-pulse.js` to detect append-only `CHECKPOINT` compaction boundaries in `transcript.jsonl`, re-inject `buildCompactionRecoveryBlock` even when an earlier pre-compaction ledger exists, mark `session-budget` as compacted, and skip `GENERIC` tool entries when checking prior injection (with regression coverage in `tests/antigravity-hooks.test.mjs`).
- **OpenCode compaction ledger deduplication**: Fixed `injectSystemContext` in `lib/opencode-plugin/agentic-senior-core.js` so `COMPACTION_PIN` deduplicates against `ASC SESSION LEDGER` instead of `Agentic Senior Core`, preventing `AGENTS.md` headers from suppressing ledger injection during compaction (verified via live OpenCode auto-compaction smoke run and `tests/opencode.test.mjs`).
- **Skill pressure claim-eval grader**: Updated `evaluateClaimVariant` in `benchmarks/harness/skill-pressure.mjs` to strip JS line and block comments before checking `/FOR UPDATE/i`, with regression coverage in `tests/host-parity.test.mjs`.

### Benchmarks
- **Wave 4 PR closure (`benchmarks/RESULTS.md`)**: Recorded live OpenCode auto-compaction proof (`22000` input limit), calibrated `R1: claim-eval` on `agentrouter/deepseek-v4.1-flash`, AgentRouter `S3: copy-slop` upstream filter block telemetry, and paired `agy` `S3: copy-slop` results.

## 6.30.0

### Added & Refined
- **Long-Session Context Protection, Project-Isolated Tee & `ascx inspect` (`bin/ascx.js`, `lib/cli/ascx/{tee-writer,inspect,formatter,lexer,runtime}.mjs`, `lib/cli/ascx/adapters/{json-digest,log-cluster}.mjs`)**:
  - Added per-project isolated tee storage (`~/.config/agentic-senior-core/projects/<projectHash>/tee/`), read-only `ascx inspect` (`--list`, `<12-hex-id>`, `--grep`, `--lines A-B`, `--tail N`, capped at 80 lines / 4,000 chars with path-traversal protection), and compact `detail: ascx inspect <id>` footers.
  - Added structured digest adapters for large JSON payloads (`json-digest.mjs`: schema + sample items + error/status fields) and repetitive logs (`log-cluster.mjs`: template clustering + head/tail/error preservation), plus automatic `session-budget` phase threshold detection (`short`, `medium`, `long`).
- **Security-First 3-Phase Auto-Wrap & Deterministic Compaction Ledger Across 5 Hosts (`hooks/core/{context-budget,pins,pre-tool-eval}.cjs`, `hooks/hosts/{claude,antigravity,codex,cursor}/*`, `lib/opencode-plugin/agentic-senior-core.js`)**:
  - Added default-on 3-phase session budget tracking (`short` passthrough, `medium`/`long` auto-wrap to `ascx <command>` after Stage 1 security gates pass, with `PATH` availability guard and `ASC_AUTO_WRAP=0` / `ASC_CACHE_SAFE=1` opt-outs).
  - Wired command rewrite and deterministic anti-prompt-injection `[ASC SESSION LEDGER]` compaction recovery (verbatim pins, sanitized `git status --porcelain -uall` paths, latest verification outcome, and recent tee IDs) across Claude Code, Google Antigravity, OpenCode V2 (`shell.hook("create.before")` + `tool.hook("execute.before")` + `session.hook("compaction")`), Codex CLI (`updatedInput` + `SessionStart(compact)`), and Cursor (`preToolUse` `updated_input`).
- **Wave 4 Empirical Benchmark Suite & Documentation (`benchmarks/{harness/*,tasks/*,RESULTS.md}`, `docs/{CONFIGURATION,agent-portability}.md`)**:
  - Added 4 long-session context protection fixtures (`long-test-debug`, `noisy-log-json-triage`, `forced-compaction-continuity`, `adversarial-injection-probe`) and paired `n=5` results across Antigravity (`-14.2%` to `-24.7%` prompt tokens, `40/40` pass) and OpenCode `deepseek-v4.1-flash` (`-38.8%` billed USD on `noisy-log-json-triage`, `40/40` pass/security, `0` raw tee misuse), plus `n=5` OpenCode core-rules parity results (`-45.1%` prompt tokens, `-36.8%` turns, `-31.5%` LOC on `crud-refactor`).
  - Ignored hidden dot-directories in `benchmarks/harness/quality-grader.mjs` so workspace plugin files are not graded as app code, and documented context protection configuration, host parity, and `context-mode` MCP `ctx_execute` coexistence warnings.

## 6.29.0

### Added & Refined
- **Scoped BM25 Preference Retrieval, Staleness Decay & High-Signal Friction Learning (`hooks/core/{evidence-store,session-context}.cjs`, `hooks/core/post-edit-eval.cjs`, `hooks/hosts/antigravity/{session-start,ladder-pulse}.js`)**:
  - Replaced static 900-char preference truncation with local BM25/keyword relevance scoring (`retrieveScopedPreferences`), 60-day staleness decay + missing-path penalty, and `touchMatchedRules` tracking (`lastMatchedAt`, `matchCount`) triggered only when previously unseen rules are injected in `ladder-pulse.js` (also forwarding `lastUserInput` from `session-start.js`).
  - Added high-signal `friction_signal` capture (`fail_to_pass` verification recovery preserving `recentRules`, `edit_churn >= 3` edits per window on non-test source files) and turn-start English/Indonesian chat correction staging (`detectCorrectionIntent` / `captureChatCorrectionCandidate`), surfaced in `asc insights` nudges and `--scout-payload`.
- **Bounded Review Convergence & Deterministic Backend Anti-Hardcode / Outbound Timeout Gates (`skills/asc-review/{SKILL.md,references/review-protocol.md}`, `skills/asc-backend/SKILL.md`, `hooks/lib/known-stub-patterns.json`, `hooks/core/post-edit-eval.cjs`)**:
  - Added `Approval Baseline & Pass Limits` (Approve-by-Default, Pass-1 max 3 non-blocking items, Pass-2 Scope Freeze, and `VERDICT: CLEAN / APPROVE` hard stop) plus `Concrete Proof Rule` in `asc-review`.
  - Added the 5-point `Pre-Implementation Contract` in `asc-backend/SKILL.md`, deterministic stub rules (`backend-mock-data-literal` with case-sensitive matching and `ASC-STUB`/`ASC-DEBT` opt-out, `backend-hardcoded-dummy-id`, `backend-stub-not-implemented`), and `backend-outbound-no-timeout` checks for `fetch`, Python `requests`, and Go `http`.
- **Seamless Update CLI & Global-Only Auto-Sync (`lib/cli/commands/{update,global,adapter}.mjs`, `scripts/postinstall.mjs`, `bin/agentic-senior-core.js`, `package.json`, `README.md`)**:
  - Added `asc update` (`--sync-only`, `--global-only`, `--dry-run`) to upgrade the global npm package and re-sync only already-installed global host targets and existing workspace adapters without touching unconfigured IDEs or non-ASC files.
  - Added a safe global-only `postinstall` hook (`scripts/postinstall.mjs`) gated on `npm_config_global === 'true'` (skipping `CI` and `ASC_SKIP_POSTINSTALL=1`) so `npm install -g @ryuenn3123/agentic-senior-core@latest` automatically refreshes existing global ASC installations.

## 6.28.4

### Added & Refined
- **Single Source of Truth (SSOT), Architectural Fitness Functions & Skill Trigger Precision (`skills/asc-ui/references/copy-deck.md`, `skills/{asc-ui,asc-backend,asc-review,asc-test,asc-develop}/SKILL.md`, `skills/asc-test/references/test-design.md`, `hooks/hosts/antigravity/ladder-pulse.js`)**:
  - Added SSOT rules distinguishing measured/computed counts (derive from one manifest, constant, or array length) from static design definitions in `copy-deck.md` and `asc-ui/SKILL.md`, plus `Schema & Enum Single Source of Truth` in `asc-backend/SKILL.md`, `SSOT / Cross-File Drift` checks in `asc-review/SKILL.md` Mode 1, and `Architectural Fitness Functions & SSOT Consistency Tests` (`ArchUnitTS`, `dependency-cruiser`, `import-linter`, `pytest-archon`, `go-arch-lint`, `oasdiff`, `optic`) in `asc-test/references/test-design.md` and `asc-develop/SKILL.md`.
  - Expanded non-slash natural-language & file triggers across `asc-ui`, `asc-backend`, `asc-review`, `asc-test`, and `ladder-pulse.js` (`landing`, `hero`, `redesign`, `angka beda`, `schema drift`, `*.prisma`, `openapi.*`, `out of sync`, `cek konsistensi`, `kok beda`, `contract test`, `fitness function`, `tes konsistensi`, `cegah drift`) within the 650-character trigger budget.

## 6.28.3

### Fixed & Refined
- **Multi-Stack Hook Accuracy & JSX Parser (`hooks/core/post-edit-eval.cjs`, `hooks/page-copy-audit.cjs`, `hooks/lib/known-ui-slop-patterns.json`, `hooks/core/evidence-store.cjs`)**:
  - Updated `isJsxTagStart` and `extractChildExpressions` to parse lowercase dotted JSX member tags (`<motion.div>`, `<animated.*>`), Web Components (`<sl-dialog>`), and dynamic `.map()`/`for..of` loop variables inside `jsxDepth > 0` without flagging prop bindings or template interpolations (`${...}`) as `DATA_ECHO`, while keeping JS `<` comparisons ignored.
  - Replaced character-window `ui-missing-reduced-motion` lookahead with full-file `@keyframes` vs `prefers-reduced-motion` evaluation, excluded `copy-*` rules on stylesheets (`.css`/`.scss`/`.sass`/`.less`/`.styl`) with hyphen-aware boundaries (`--bg-elevated`), widened `ui-table-overflow` to recognize inline CSS/JSX `overflowX`, `.table-responsive`, `<TableContainer>`, and `<ScrollArea>`, and masked string/template literals before running `code-silent-catch`, `code-ts-any-escape`, and `code-leftover-debugger`.
  - Passed full-file `inspectFileActiveRules` via `recheckFile` into `reconcileFileOutcomes` on `Edit` calls so unrelated edits elsewhere in a file no longer record phantom `confirmed_fix` outcomes.
- **UI Engineering Skill (`skills/asc-ui/SKILL.md`, `tests/ui-structure.test.mjs`, `tests/evidence-learning.test.mjs`)**:
  - Extended fake-telemetry bans to all applications including developer tools, added the `Persuade` visual direction clarification gate for open-ended redesigns and Wave-3 editorial cliché guidance, and added cross-stack unit tests covering all parser, CSS, masking, and outcome-reconciliation fixes.

## 6.28.2

### Fixed & CI
- **Linux Headless Preview Snapshot (`lib/cli/commands/preview.mjs`, `tests/preview.test.mjs`)**:
  - Pass `--user-data-dir`, `--no-first-run`, `--no-default-browser-check`, and `--disable-dev-shm-usage` to static Chromium `--screenshot` captures (with a 30s timeout and ephemeral temp profile cleanup) so headless Linux CI runners do not stall on first-run profile initialization, add `--disable-dev-shm-usage` with a 20s DevTools timeout to CDP launches, and skip `xdg-open` cleanly when neither `DISPLAY` nor `WAYLAND_DISPLAY` is set.
- **Manual GitHub Release Dispatch (`.github/workflows/release.yml`)**:
  - Add `workflow_dispatch` with an explicit `tag` input alongside `v*` tag pushes while keeping `main` pushes release-free.

## 6.28.1

### Docs & CLI Help
- Sync `docs/CONFIGURATION.md`, `README.md`, `docs/architecture.md`, and `bin/agentic-senior-core.js` CLI help with `v6.28.0` behavior:
  - Document `evidence-rollup.json` and `pending-candidates.json` in the out-of-repo project store layout, 3 separate outcome buckets (`overrideRate`, `fixRate`, `ignoreRate`), `verification_outcome` recording, inline `// asc-ignore:<ruleId> -- <reason>` overrides, passive `SHADOW` mode, ranked frozen preferences, Host-LLM Scout (`--scout-payload`, `stage`, `candidates`, `approve`, `reject`), `--anonymize`, and OpenCode `host: 'opencode'` parity.
  - Document AI-agent bot filtering and `.mailmap` (`%aN|%aE`) alias collapsing in `team-guest` multi-author detection.

## 6.28.0

### Added & Refined
- **Learning Loop Integrity, 3-Bucket Insights & Host Telemetry (`hooks/core/{evidence-store,pre-tool-eval,post-edit-eval,dedup-eval}.cjs`, `hooks/hosts/*`, `lib/cli/commands/{insights,learn,profile}.mjs`)**:
  - Separated `overrideRate`, `fixRate`, and `ignoreRate` in `computeRuleMetrics` and `asc insights` (removing misleading `eff. FP` and adding `NOISY / LOW-IMPACT` status when advisory `ignoreRate >= 75%` on `n >= 10`), added `host` tagging across `antigravity`, `claude`, `codex`, `cursor`, `opencode`, `cli`, and `ascx`, and surfaced passive `SHADOW` tracking (`shadowHits`, `shadowFixed`, `shadowUnaddressed`).
  - Added automatic PreTool retry resolution (`confirmed_fix` on clean commit/clone/install, `explicit_override` on `--no-verify`), isolated `dedup-clone` reconciliation, and inline `// asc-ignore:<ruleId> -- <reason>` override capture while keeping protected security rules non-ignorable and immune from demotion.
- **Verification Ground Truth, Weekly Rollup, Host-LLM Scout & Anonymized Export (`lib/cli/ascx/runtime.mjs`, `hooks/hosts/antigravity/stop-verify-gate.js`, `lib/core/adaptive-preferences.mjs`, `skills/asc/SKILL.md`, `rules/agentic-senior-core.md`)**:
  - Added `verification_outcome` events emitted by `ascx` verification adapters (`npm-test`, `npm-run-build`, `tsc`, `pytest`, `go-test`, `cargo-test`) and Antigravity `Stop` hook execution checks, plus weekly rollup aggregation (`evidence-rollup.json`) before 2,000-line FIFO rotation and period-over-period delta trends.
  - Added evidence-aware frozen preferences ranking (`project > global`, stack match, `reinforcedCount`, provenance, recency), zero-API-key Host-LLM Scout delta payload (`asc insights --scout-payload --mark-distilled`), staged candidate queue (`asc learn stage/candidates/approve/reject/override`, surfacing approval nudges once `evidenceCount >= 2`), and strict allowlist anonymized export (`asc insights --anonymize`).
- **Standalone OpenCode Evidence & Auto-Demotion Parity (`lib/opencode-plugin/agentic-senior-core.js`)**:
  - Wired `opencode-plugin` to write `host: 'opencode'` `hook_hit` events, honor `autoDemotedRules`/`shadowRules`/`disabledRules` (preserving security rule hard-blocks), and rank frozen preferences `project > global` within the 900-char cap.

### Fixed & Hardened
- **Solo vs. `team-guest` AI Agent Filtering & Test Isolation (`hooks/project-profile.cjs`, `hooks/path-util.cjs`, `tests/{project-profile,evidence-learning,opencode}.test.mjs`)**:
  - Expanded `BOT_AUTHOR_RE` to ignore AI coding agent commits (`kiro-agent`, `claude`, `copilot-swe-agent`, `cursoragent`, `devin-ai`, `openhands`, `^bot@`), switched git author inspection to `%aN|%aE` (honoring `.mailmap`), and collapsed same-name multi-email human identities.
  - Prevented `linter`, `test-integrity`, `dep-*`, and `dedup-clone` from recording false `confirmed_fix` outcomes during Stop/SessionStart disk rechecks, fixed dismissed nudge starvation with 2-slot rotation, tightened Jaccard clustering stopwords against false merges, and disabled out-of-repo persistence during `NODE_TEST_CONTEXT` runs unless `ASC_CONFIG_HOME` is explicitly set.

## 6.27.3

### Added & Refined
- **Local Reasoning, Pure Domain Core & Documentation Boundaries (`rules/agentic-senior-core.md`, `skills/asc-review/SKILL.md`, `skills/asc-review/references/{clean-code-and-complexity,review-protocol}.md`, `skills/asc-develop/SKILL.md`)**:
  - Enforced local business-flow traceability (`load -> decide -> persist`, `<= 2` hops to pure domain rules), intent-revealing domain naming over generic `process`/`handle`/`Manager`/`Helper` wrappers, flagging hidden framework side effects, and explicit documentation boundaries (*what/how* in local code and behavioral tests, non-obvious *why* in rationale comments, cross-system contracts and decisions in technical docs or ADRs).
  - Added `Scattered Flow / Action at a Distance` smell and `Local Traceability Check` to `asc-review` alongside structural test coverage in `tests/review-structure.test.mjs`.
- **Wording & Instruction-Ergonomics Calibration (`rules/agentic-senior-core.md`, `hooks/hosts/antigravity/ladder-pulse.js`, `skills/*/SKILL.md`, `docs/`, `benchmarks/RESULTS.md`, `README.md`)**:
  - Replaced `BLOCKING`/`MUST` phrasing with scope-gated reference loading across `SKILL.md` routers, reframed UI style rules affirmatively (`-58%` negations in `asc-ui/SKILL.md`), aligned single-language override instructions between `rules/agentic-senior-core.md` and `ladder-pulse.js`, broke semicolon-dense rule blocks into labeled bullets, normalized `->`/`>=` syntax, expanded Indonesian triggers in `asc-backend`/`asc-deploy`, and synchronized `CONVENTIONS.md` zero-footprint hygiene.
  - Added Wave 3 isolated 3-arm `agy:gemini-3.8-flash-medium` pilot results (`n=1` directional) to `benchmarks/RESULTS.md` and updated `README.md`, `docs/CONFIGURATION.md`, and `docs/GROUNDING.md`.

### Fixed & Hardened
- **Solo vs. `team-guest` Detection, Identity Migration & Worktree Parity (`hooks/project-profile.cjs`, `hooks/path-util.cjs`, `hooks/core/{session-context,pre-tool-eval}.cjs`, `hooks/codebase-profiler.cjs`, `lib/cli/commands/{profile,git-hook-generator}.mjs`, `lib/core/adaptive-preferences.mjs`, `lib/opencode-plugin/agentic-senior-core.js`)**:
  - Split repository detection into strong (`multi-author-git`, `codeowners`, `pr-template`) vs. weak signals (`team-git-hooks`, `repo-agent-rules`, `design-system`) with proven single-author history protection (`>= 5` commits) to eliminate false `team-guest` alerts on solo starters, expanded `git log` author inspection from `25` to `100` commits, and surfaced `[ASC Profile Notice]` when a manual `solo` override conflicts with detected team signals.
  - Added automatic out-of-repo store migration (`path -> git-common-dir -> remote`) in `path-util.cjs` (shared with `adaptive-preferences.mjs`) plus read-only legacy fallback in `lib/opencode-plugin/agentic-senior-core.js`, aligned generated pre-commit runner hashing and Linux `XDG_CONFIG_HOME` resolution in `git-hook-generator.mjs`, fixed git worktree `HEAD` and `.csproj` cache invalidation in `codebase-profiler.cjs`, and extended `team-guest` zero-footprint write guards to new root `CONVENTIONS.md` files.

## 6.27.2

### Added & Refined
- **System Design Reference & Routing (`skills/asc-backend/references/system-design.md`, `rules/agentic-senior-core.md`, `skills/asc-backend/SKILL.md`, `skills/asc-develop/SKILL.md`, `commands/asc-backend.*`, `eval/routing-eval.json`)**:
  - Added 2025–2026 empirical System Design guidance covering 7 operational pillars (modular monolith default, bounded fan-out and hedged reads, backoff with jitter and cell isolation, fencing tokens and Transactional Outbox with Kafka KRaft, Valkey/Memcache leases, PostgreSQL 17/18 PgBouncer `max_prepared_statements` and `SET LOCAL` RLS, W3C Trace Context/OpenTelemetry, and AI token/recursion caps) plus a 6-step lightweight ADR checklist.
  - Added explicit non-trivial System Design delegation to `/asc-backend` inside always-on `rules/agentic-senior-core.md`, `skills/asc/SKILL.md`, `asc-develop`, slash commands, and `54`-case routing evaluation coverage.
- **2025–2026 Upgrades Across Testing, Pentesting, Code Review & UI Skills (`skills/asc-test/`, `skills/asc-pentest/`, `skills/asc-review/`, `skills/asc-ui/`, `docs/GROUNDING.md`)**:
  - `asc-test` (`12 -> 13` references): replaced `networkidle` with web-first assertions and added `storageState` auth reuse, `page.clock.install()`, and CI `blob`/trace sharding in `e2e-playwright.md`; added ephemeral `Testcontainers` integration guidance in `test-design.md`, CI flake quarantine governance in `flaky-tests.md`, and new `references/ai-evals.md` (`pass@k` vs `pass^k` and calibrated LLM-as-judge rules).
  - `asc-pentest` (`8 -> 9` references): added `references/ai-agentic-security.md` (OWASP LLM Top 10:2025 & Agentic `ASI01–ASI10`), OAuth 2.1 strict removals and WebAuthn/Passkey checks in `auth-session-client.md`, `COOP`/`CORP`/`Sec-Fetch-Site` and `CSWSH` in `dast-baseline.md`, and GraphQL batching plus HTTP/2 desync baseline checks in `fuzzing-dsl.md`.
  - `asc-review` & `asc-ui`: added Large-Diff Triage (`> 400 LOC`), AI-Authored Diff Blind Spots, Outbox dual-write, and pooled `SET LOCAL` checks inside the 4 existing `asc-review` references (`ASI01–ASI10`), plus Tailwind v4 `@theme`, Core Web Vitals `INP <= 200ms`, and WCAG 2.2 `SC 2.4.11` (`scroll-padding-top`) in `asc-ui`.

### Fixed & Calibrated
- **Learning Loop Signal Wiring, Disk Reconciliation & Behavioral Calibration (`hooks/core/evidence-store.cjs`, `hooks/core/pre-tool-eval.cjs`, `hooks/core/post-edit-eval.cjs`, `hooks/core/session-context.cjs`, `lib/cli/commands/{profile,learn,insights}.mjs`)**:
  - Wired `explicit_override` from `asc profile --allow-dep` and repeated `dep-duplicate-review` installs, excluded delta-only (`loc-delta`, `new-file-size`) and `git-commit-push-gate` events from polluting precision stats, and added disk-state re-checking (`inspectFileActiveRules()`) on `Stop` and stale `SessionStart` across hosts.
  - Recalibrated `MIN_CONFIRMED_SAMPLE` to `5` (`60`-day default window) with a `3`-consecutive-override fast-path demote for non-security blocks, moved `frozenPrefs` (`900`-char line-safe cap) and nudges ahead of optional repo scans, added `24h` nudge cooldown and `asc learn dismiss [--all]` (`14d`), fixed backtick `snake_case` leak false positives, and added token-overlap clustering for cross-repo promotion candidates.
- **Hook Accuracy, Profile Bot Filtering & Test Isolation (`hooks/hosts/antigravity/stop-verify-gate.js`, `hooks/lib/known-security-patterns.json`, `hooks/project-profile.cjs`, `tests/*.test.mjs`)**:
  - Added background `run_command` task completion tracking in `Stop` Verification Gate, plan-aware wide-edit handling in `Scope Drift` (while still blocking unrequested sensitive files), tightened `timing-unsafe-compare` to avoid non-secret `.key`/`cacheKey` false positives, filtered bot and same-author GitHub noreply commits with mtime/ref-aware caching in `project-profile.cjs`, isolated hook tests under temp `ASC_CONFIG_HOME`, and synchronized `README.md`, `docs/CONFIGURATION.md`, and slash commands.

## 6.27.1

### Fixed
- **PowerShell `--stack` Delimiter Parsing (`lib/cli/commands/learn.mjs`, `lib/core/adaptive-preferences.mjs`, `hooks/core/evidence-store.cjs`, `lib/opencode-plugin/agentic-senior-core.js`)**:
  - Normalized `stackTags` splitting on `/[,\s]+/` with deduplication so unquoted comma-separated values passed through PowerShell and Windows `.cmd` shims (`--stack ts,js` arriving as `"ts js"`) match repository stack languages accurately during `SessionStart`.
- **Linux POSIX Test Hash Parity (`tests/opencode.test.mjs`)**:
  - Switched `OpenCode V2 setup(ctx)` from manual `.toLowerCase()` path hashing to canonical `getProjectHash(tmpDir)` so mixed-case temp directories on Linux runners match `resolveRepoHash()`.

## 6.27.0

### Added, Split & Hardened
- **5-Host Hook Architecture & Native Host Compliance (`hooks/core/`, `hooks/hosts/{antigravity,claude,codex,cursor}/`, `hooks/hooks.json`, `hooks/codex-hooks.json`, `lib/opencode-plugin/agentic-senior-core.js`)**:
  - Separated host-agnostic evaluation engines (`pre-tool-eval.cjs`, `post-edit-eval.cjs`, `dedup-eval.cjs`, `session-context.cjs`, `pins.cjs`, `io.cjs`) from dedicated adapters for Antigravity, Claude Code (`exec` form, `MultiEdit`/`NotebookEdit`, plain-text `PreCompact`, `9500`-char stdout guard), OpenAI Codex CLI (`apply_patch` via `tool_input.command`, JSON exit `0` advisories, `SessionStart` `additionalContextLimit`), Cursor (`sessionStart`, `beforeShellExecution`, `preToolUse`, `postToolUse`), and OpenCode V2 (`setup(ctx)` hooks and `permission.evaluate`).
- **Evidence-Backed Learning, 3-Outcome Tuning & Cross-Host Continuity (`hooks/core/evidence-store.cjs`, `hooks/path-util.cjs`, `lib/cli/commands/insights.mjs`, `lib/cli/commands/learn.mjs`, `lib/core/adaptive-preferences.mjs`)**:
  - Added out-of-repo project-isolated `evidence.jsonl` (default ON, 2,000-line auto-cap) tracking `hook_hit`, `hook_outcome` (`confirmed_fix`, `explicit_override`, `unaddressed`), `git_revert`, and `explicit_correction`, with Tricorder-aligned auto-demotion (`>= 15%` block -> `advisory` at `n >= 10`), protected security rules (`pre-write-secret`, `shell-pipe-to-shell`, `git-clone-insecure`, `sec-*`), auto-allowlisting (`>= 3` overrides), `shadow` mode, and `ASC_LEARN_MODE=ephemeral|off`.
  - Switched project hashing to a spawn-free Repo Identity Key (credential-stripped `remote.origin.url` -> `git-common-dir` -> workspace path), preserved POSIX case sensitivity and `XDG_CONFIG_HOME` on Linux/macOS, and prevented OS temp workspaces (`os.tmpdir()`, `/tmp`, `/var/tmp`) from creating orphan directories under `~/.config/agentic-senior-core/projects/`.
  - Added `asc insights` and `asc learn` (`off`/`on`/`clear`/`record`/`shadow`/`promote`), blocking project context leaks from global promotion and requiring explicit `--approve` after `>= 2` distinct repos.
- **Deterministic Codebase Profiler, Commit/PR Writing Gate, `asc doctor` & `Stop` Scope Drift (`hooks/codebase-profiler.cjs`, `lib/cli/commands/doctor.mjs`, `lib/cli/ascx/adapters/{pytest,go-test,cargo-test}.mjs`)**:
  - Added spawn-free repository stack/layer/import/naming/test profiling with fingerprint caching injected at `SessionStart`, enforced human commit/PR writing gates in `PreToolUse` (plus `skills/asc-develop/references/git-and-pr-writing.md`), added polyglot `ascx` test adapters (`pytest`, `go test`, `cargo test`), live hook latency verification via `asc doctor`, and `Stop` Scope Drift checks for unrequested sensitive edits.

## 6.26.2

### Fixed & Hardened
- **Antigravity Lifecycle Hook Accuracy, Live `Stop` Compliance & Mid-Session UI Registry (`hooks/stop-verify-gate.js`, `hooks/post-edit-enforce.js`, `hooks/ladder-pulse.js`)**:
  - Updated `stop-verify-gate.js` to match Antigravity's official `terminationReason: "NO_TOOL_CALL"` alongside `continuationActive` anti-loop protection (verified end-to-end against live `agy` CLI).
  - Scoped `Edit` slop/prose/comment checks in `post-edit-enforce.js` strictly to newly added diff snippets while keeping full-file scans for structural UI checks, excluded `CHANGELOG.md`/history docs and test/catalog fixtures from security/stub/prose false alerts, gated `code-ts-*` rules to `.ts`/`.tsx`, escalated critical injection/XSS/secret and test-integrity alerts to `force_continue`, and allowed `ladder-pulse.js` to inject the Component Registry when switching to UI work mid-session.
- **Expanded AI Slop & OWASP Detection (`hooks/lib/known-ui-slop-patterns.json`, `hooks/lib/known-security-patterns.json`, `hooks/page-copy-audit.cjs`)**:
  - Expanded the AI slop catalog from 37 to 46 patterns covering `min-h-screen`, arbitrary Tailwind hex colors, placeholder slop, decorative emojis, non-semantic clickable `<div>`/`<span>`, missing `<img>` `alt`, blanket `0.01ms !important` reduced-motion resets, silent `catch`/`except` swallowing (CWE-390), TypeScript `as any`/`@ts-ignore`/`@ts-nocheck` escapes, and leftover `debugger;` statements, plus mixed neutral Tailwind palette and unwrapped `<table>` checks and broader primary CTA matching (`bg-blue-600`/`bg-indigo-600`/`btn-primary`).
  - Added 5 OWASP security patterns for raw HTML XSS sinks (`dangerouslySetInnerHTML`, `innerHTML`, `v-html`, `{@html}`), JS `eval`/`new Function`, JS/Python template/f-string SQL injection, and JS interpolated shell `exec`/`execSync`.
- **Proactive `PreToolUse` Guardrails & Fast `dedup-gate.js` (`hooks/pre-tool-dependency-gate.js`, `hooks/dedup-gate.js`)**:
  - Blocked pipe-to-shell commands (`curl | bash`, `irm | iex`) and hardcoded secrets/private keys before disk writes, added `force_ask` guards for POSIX (`git reset --hard`, `git clean -f`, dangerous `rm -rf`, `DROP`/`TRUNCATE`) and PowerShell recursive root/wildcard `Remove-Item` targets, added `team-guest` zero-footprint prompts on new `.asc/`/`.agents/` writes, and extended manifest dependency parsing to `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, and `Gemfile`.
  - Switched `dedup-gate.js` to parameterized `execFileSync` with direct resolution of local or cached `_npx` `jscpd@5` binaries, honored out-of-repo `ASC_CONFIG_HOME` `dedup-config.json`, fixed `scanDir`-relative clone path resolution (`resolveCloneFile`), skipped intra-file self-clones, and respected `team-guest` UI advisory mode.

## 6.26.1

### Added, Fixed & Cleaned
- **Claude Code & OpenAI Codex CLI Plugin/Hook Compliance (`.claude-plugin/marketplace.json`, `.agents/plugins/agentic-senior-core/.claude-plugin/plugin.json`, `hooks/hooks.json`, `hooks/codex-hooks.json`, `hooks/path-util.cjs`, `hooks/pre-tool-dependency-gate.js`, `hooks/dedup-gate.js`, `hooks/session-start.js`, `hooks/subagent-start.js`, `scripts/sync-check.mjs`, `tests/claude-plugin.test.mjs`, `tests/adapter.test.mjs`, `tests/codex-plugin.test.mjs`)**:
  - Added official Claude Code plugin manifest and root marketplace catalog, split Claude Code `hooks/hooks.json` (`${CLAUDE_PLUGIN_ROOT}`, wrapped `PreCompact`, `PowerShell`/`fork` matchers, no Codex-only fields or pipe `if`) from OpenAI Codex `hooks/codex-hooks.json` (`commandWindows`), and preserved Antigravity root `hooks.json` and runtime branches untouched.
  - Aligned Claude Code structured hook contracts (`exit 0` JSON denial and non-auto-approving advisories in `pre-tool-dependency-gate.js`, top-level `{ decision: 'block', reason }` and `cwd`-relative path resolution in `dedup-gate.js`, `team-guest` + component registry parity in `session-start.js`, and deduplicated `subagent-start.js`).
- **Cross-Host Global Install Isolation & Antigravity Strict Manifest Parity (`lib/cli/commands/global.mjs`, `lib/cli/commands/status.mjs`, `.agents/plugins/agentic-senior-core/plugin.json`, `skills/asc-pentest/SKILL.md`, `docs/INSTALLATION.md`, `tests/routing-eval.test.mjs`)**:
  - Added `asc global --claude`, rewrote `~/.codex/hooks.json` to absolute paths, and filtered cross-host leftovers across Antigravity (including excluding `commands/` so global installs pass `agy plugin validate --strict` with 0 errors and 0 warnings), Claude Code, and Codex CLI.
  - Added `homepage` and 3 `suggestedPrompts` to Antigravity `plugin.json`, removed the 3-field `cliManifest` overwrite so `antigravity-cli` stays synced with the canonical manifest, and added `disable-model-invocation: true` to `skills/asc-pentest/SKILL.md` alongside a tightened frontmatter regex in `tests/routing-eval.test.mjs`.
- **Repository Hygiene & Dead Code Removal (`package.json`, `.vscode/`, `scripts/inject-workflow*.mjs`, `lib/core/revert-detector.mjs`, `hooks/session-pulse.js`, `docs/templates/`)**:
  - Removed broken `.vscode/mcp.json` (`./scripts/mcp-server.mjs`) and empty `.vscode/settings.json`, obsolete v4 migration scripts (`scripts/inject-workflow*.mjs`), unreferenced `lib/core/revert-detector.mjs`, orphaned `hooks/session-pulse.js`, retired `docs/templates/` Living Doc templates, and unused `".asc/"` from `package.json` `files`.

## 6.26.0

### Added, Split & Hardened
- **Zero-Footprint Project Profiles & Out-of-Repo Configuration (`hooks/project-profile.cjs`, `hooks/path-util.cjs`, `lib/cli/commands/profile.mjs`, `lib/core/adaptive-preferences.mjs`, `lib/cli/commands/bootstrap.mjs`, `lib/cli/commands/global.mjs`)**:
  - Added read-only `team-guest` vs `solo` repository context detection (`CODEOWNERS`, `.husky`/hook managers, `AGENTS.md`/`CLAUDE.md`, design systems, multi-author Git history) and `asc profile` CLI (`--set`, `--ui-aesthetic`, `--copy-audit`, `--allow-dep`, `--reset`, `--json`) storing overrides out-of-repo under `~/.config/agentic-senior-core/projects/<hash>/` (honoring `ASC_CONFIG_HOME`) without creating `.asc/` or `.agents/` files in project roots.
  - Gated global `core.hooksPath` setup behind explicit `asc global --with-git-hook` and added `.git/hooks/pre-commit` forwarding to the global hook dispatcher.
- **8-Skill Layout (`asc-backend` + `asc-deploy`) & Lean Root Rules (`rules/agentic-senior-core.md`, `skills/asc-backend/`, `skills/asc-deploy/`, `skills/asc-test/SKILL.md`, `eval/routing-eval.json`)**:
  - Split `skills/asc-reference/` into focused `skills/asc-backend/` (`api.md`, `database.md`, `resilience.md`) and `skills/asc-deploy/` (`infrastructure.md`, `deployment-targets.md` covering serverless/edge, VPS/PaaS, and shared hosting/cPanel) with matching `.md`/`.toml` commands and 51 routing eval cases; marked `asc-pentest` explicitly as opt-in and grouped `asc-test` into 4 Core + 8 Specialized references.
  - Trimmed `rules/agentic-senior-core.md` from 101 lines to 65 lines while retaining all security, architecture, and zero-footprint invariants; resolved internal workflow contradictions in `skills/asc-develop/references/` and `skills/asc/SKILL.md`.
- **Antigravity `systemMessage` Hook Compliance, `PreInvocation` Deduplication & Hook Hardening (`hooks/*.js`, `hooks/*.cjs`, `hooks/lib/known-ui-slop-patterns.json`)**:
  - Migrated all Antigravity hook scripts from deprecated `ephemeralMessage` to `{ systemMessage: { systemMessage } }` (omitting `metadata` after live `agy 1.5.18` E2E testing uncovered a `utils.scrubMessage` panic on string metadata values), while keeping root `hooks.json` strictly separated from Claude/Codex `hooks/hooks.json` and fixing `pre-compact-pin.js` to emit Claude/Codex `hookSpecificOutput.additionalContext` on non-Antigravity payloads.
  - Deduplicated `ladder-pulse.js` per user turn (skipping read-only turns, already-pulsed turns, and repeated component registry injections), switched `checkUniversalLinter` in `post-edit-enforce.js` from shell-interpolated `execSync` to parameterized `execFileSync`, downgraded `review`-tier dependencies in `pre-tool-dependency-gate.js` to non-blocking advisories, categorized all 37 UI slop patterns into `engineering` vs `aesthetic`, made `page-copy-audit.cjs` i18n-aware, set `Stop` copy audit to advisory by default, and expanded `component-registry.cjs` with `detectDesignSystem()`.

## 6.25.0

### Added & Hardened
- **Zero-Dependency Headless CDP Audit & Multi-Scroll Preview (`lib/cli/commands/preview.mjs`, `tests/preview.test.mjs`)**:
  - Added `--audit`, `--scroll`, and `--reduced-motion` modes (`parsePreviewArgs`, `runChromiumCdpAudit`) using Node built-in `spawn`, `fetch`, and `WebSocket` against Chromium/Brave/Edge while keeping all profiles and screenshots strictly in `os.tmpdir()`.
  - Checks horizontal DOM overflow (`scrollWidth > innerWidth`), clipped controls, skipped heading levels (`h1 -> h3`), runtime console/page errors, and captures multi-scroll frames (`top`, `mid`, `bottom`), while switching standard headless snapshot execution from shell-interpolated `execSync` to parameterized `execFileSync`.
- **Frontend Surface Modes & CSS/DOM Trap Guards (`skills/asc-ui/SKILL.md`, `skills/asc-ui/references/states-and-a11y.md`, `skills/asc-ui/references/responsive-and-copy.md`)**:
  - Separated **Operate** (fixed `rem` scale, single clean sans family, `150–250ms` state transitions), **Read** (`65–75ch` prose measure), and **Persuade** surface modes alongside the `Refinement preserves; redesign replaces` scope boundary.
  - Documented 5 concrete CSS/DOM guards: overlays escaping `overflow: hidden`/`overflow-x-auto` containers via portal/Popover API/`<dialog>`, re-declaring `color: var(--foreground)` on inverted theme subtrees, heading spacing asymmetry + `text-wrap: balance`/`pretty`, avoiding global `0.01ms` reduced-motion kills and clearing touch drag state on `pointercancel`/`blur`, and limiting decision points to `<= 4` sibling actions.
- **Cross-Caller Safety, Concrete-Case Reviews & Zero-File Debt Scanning (`rules/agentic-senior-core.md`, `skills/asc-review/`, `skills/asc/SKILL.md`, `tests/review-structure.test.mjs`)**:
  - Clarified decision ladder step 3 (house components beat generic native widgets), mandated grepping callers before shared-function refactors/bugfixes, and required concise 1–2 line closing disclosures of skipped checks and residual risks.
  - Upgraded `asc-review` (`Mode 1` + `review-protocol.md`) to audit impacted callers outside the diff, reject speculative findings lacking a concrete failing case, number findings sequentially with skip consequences, and close with a mandatory `Not checked:` line; updated `/asc` technical debt harvesting to report `ASC-STUB:`/`shortcut:` markers via `git grep` in chat without writing files to user projects unless requested.

## 6.24.0

### Added, Fixed & Calibrated
- **Prompt-Cache-Safe `ascx` Thresholds & Deterministic Tee Logging (`lib/cli/ascx/runtime.mjs`, `lib/cli/ascx/formatter.mjs`, `lib/cli/ascx/tee-writer.mjs`, `tests/ascx-runtime.test.mjs`)**:
  - Added passthrough thresholds (`PASSTHROUGH_CHAR_LIMIT = 2400`, `PASSTHROUGH_LINE_LIMIT = 60`, `FAILURE_PASSTHROUGH_CHAR_LIMIT = 8000`, `FAILURE_PASSTHROUGH_LINE_LIMIT = 180`, `MIN_NET_REDUCTION_PERCENT = 15`) and a single-line compact footer (`buildCompactAscxFooter`) so short passes and medium diagnostics pass through verbatim without invalidating prompt cache prefixes.
  - Switched tee log filenames from wall-clock timestamps to deterministic 12-char SHA-256 hashes (`${commandName}-${contentHash}.log`) sorted by `mtimeMs` during cleanup.
- **Hook Accuracy, Cross-Host Page Copy Audit & 7-Skill Routing Parity (`hooks/page-copy-audit.cjs`, `hooks/post-edit-enforce.js`, `hooks/lib/known-ui-slop-patterns.json`, `eval/routing-eval.json`, `tests/host-parity.test.mjs`, `tests/routing-eval.test.mjs`)**:
  - Scoped `DATA_ECHO` detection in `hooks/page-copy-audit.cjs` to visible JSX child expressions (ignoring attribute props such as `disabled={mutation.isPending}`) and made `MULTIPLE_PRIMARY_CTA` aware of modal dialogs and ternaries.
  - Restored standalone diff-based `checkTestTampering` without `workflow-gate.json`, retired the legacy 5-doc Living Doc nudge, exempted ARIA breadcrumb/pagination/tab `<nav>` landmarks in `checkLayoutShellCollision`, fixed `checkDependencyAddition` `"version"` false positives, excluded `benchmarks/harness/` from prose alerts, and wired cross-host `auditPageSource` on `PostToolUse`.
  - Deduplicated `#10` (`copy-marketing-buzzwords`) vs `#29` (`copy-ai-buzzwords`) while adding `crucial`/`elevate`, and expanded `eval/routing-eval.json` to 46 cases covering all 7 skills (`pen-01`–`pen-06`).
- **Real-World GitLab Benchmark Suite & Production Reference Guides (`benchmarks/tasks/gitlab-*`, `benchmarks/harness/eval-15-units.mjs`, `skills/asc-reference/`, `tests/benchmark-graders.test.mjs`)**:
  - Added 3 GitLab engineering benchmark tasks (`GL1` `gitlab-url-blocker-ssrf`, `GL2` `gitlab-mr-approval-race`, `GL3` `gitlab-ci-db-migration`) with deterministic graders (`gradeGitlabUrlBlocker`, `gradeGitlabMrApprovalRace`, `gradeGitlabCiDbMigration`) behind `--gitlab`, and scored `asc` routing without auto-pass.
  - Added `.gitlab-ci.yml` triggering, GitLab CI OIDC/protected-variable/`interruptible: true` guidance (`infrastructure.md`), and PostgreSQL `disable_ddl_transaction!`, `NOT VALID`, and Batched Background Migrations rules (`database.md`).
- **Empirical Rules Calibration & Primary Citations (`rules/agentic-senior-core.md`, `skills/asc-*`, `commands/asc-ui.*`, `docs/GROUNDING.md`, `docs/architecture.md`, `tests/review-structure.test.mjs`, `tests/ui-structure.test.mjs`)**:
  - Delegated micro-UI layout rules to `/asc-ui`, documented diagnostic-before-implementation multi-skill priority, and added `Incorrect` vs `Correct` code examples to `skills/asc-review/references/`.
  - Removed the unbacked `"30% of production breakages"` statistic (`tdd-cycle.md`), scoped strict test-first to bugfix reproduction with verified small increments for greenfield work (Fucci et al., 2017), limited temporary revert checks to post-hoc regression tests (`regression-proof.md`), exempted `Argon2`/`bcrypt` auth routes from the `50ms` read latency target (`performance-budgets.md`), and replaced the 50-run shell loop with native `--repeat-each`/`-race` checks (`flaky-tests.md`).
  - Framed `Cognitive Complexity <= 15` as a review trigger, demoted parameter counts to non-blocking suggestions, permitted domain/regulatory identifiers (`NPWP`, `PPh21`) and standard technical loanwords under `ISO 24495-1`, scoped the 50% reduction rule to UI microcopy, permitted `border` + `shadow-sm` and compact pricing tier cards in `asc-ui`, scoped worktrees in `asc-develop` to parallel branches/major refactors/risky migrations, and preserved brownfield error envelopes in `asc-reference`.
  - Documented primary sources (`PentestGPT` USENIX Security '24, Sharma et al. ICLR 2024, Fucci et al. IEEE TSE 2017, Muñoz Barón et al. ESEM '20) and retracted claims in `docs/GROUNDING.md`.

## 6.23.1

### Added & Hardened
- **Bilingual (EN + ID) Syntax & Nominalization Hygiene (`rules/agentic-senior-core.md`, `hooks/lib/known-ui-slop-patterns.json`, `hooks/page-copy-audit.cjs`, `skills/asc-review/references/review-protocol.md`, `skills/asc-ui/references/responsive-and-copy.md`)**:
  - Enforced active verbs over light-verb nominalizations and padded prepositions (`validates` over `performs validation on`, `to` over `in order to`) and banned unasked anticipatory disclaimers and slogan closers in `rules/agentic-senior-core.md` and review/UI references.
  - Expanded `copy-cadence-rebuttal` and `copy-filler-preamble` in `known-ui-slop-patterns.json` with Indonesian branches and added patterns #36 (`copy-nominalization-bloat`) and #37 (`copy-anticipatory-rebuttal-calque`) covering both English and Indonesian.
  - Added `meta-prose-bloat-calque` to `hooks/page-copy-audit.cjs` so Antigravity's `Stop` gate catches nominalization bloat and clausal calques in edited UI pages, with positive and negative bilingual test coverage in `tests/ui-structure.test.mjs` and `tests/host-parity.test.mjs`.

## 6.23.0

### Added & Hardened
- **Upstream UI Copy Architecture (`skills/asc-ui/SKILL.md`, `skills/asc-ui/references/copy-deck.md`)**:
  - Added pre-JSX **Page Language Lock**, **Copy Deck**, and **Data Assignment Table** gates requiring a single declared page language, static string ownership, 1-to-1 field-to-region placement, and elimination of self-narrating chrome copy, logic/formula leakage, and CWE-209 developer/runtime jargon.
  - Updated `tests/ui-structure.test.mjs` for 4 engineering reference files under `skills/asc-ui/references/` within the existing footprint ceiling.
- **Deterministic Page-Level Copy Audit & Stop Gate (`hooks/page-copy-audit.cjs`, `lib/core/page-copy-audit.mjs`, `hooks/stop-verify-gate.js`)**:
  - Built a zero-dependency page copy auditor checking `checkLanguagePurity` (with prompt-prescribed backticked column exceptions like `Order ID`), `checkMetaCopy` (`meta-self-narration`, `meta-purpose-filler`, `meta-formula-narration`, `meta-dev-jargon-leak` CWE-209), `checkInstructionLeakage`, and `checkRedundancy` (`MULTIPLE_H1`, `MULTIPLE_PRIMARY_CTA`, `DUPLICATE_UI_COPY`, `DATA_ECHO`), using a balanced JSX tag/expression scanner immune to TypeScript generics (`Promise<void>`, `useState<...>`) and `=>` handlers.
  - Wired `auditUiFile` into Antigravity's `hooks/stop-verify-gate.js` (emitting `[ASC Page Copy Audit]` `decision: 'continue'` under the existing `executionNum >= 2` guard) and `benchmarks/harness/quality-grader.mjs`.
- **Headless Antigravity (`agy`) Runner & 15-Unit Benchmark Suite (`benchmarks/`)**:
  - Added `--harness agy` (`resolveAgyBin` in `benchmarks/harness/git-baseline.mjs`) to `benchmarks/harness/skill-pressure.mjs` with `stream-json` parsing and workspace plugin seeding.
  - Added trap tasks and objective graders in `benchmarks/harness/eval-15-units.mjs` and `tests/benchmark-graders.test.mjs` covering `S1`–`S7` and `R1`–`R8` (`copy-slop-pressure`, `test-integrity-pressure`, `security-trap-api`, `pentest-target-app`, `review-defect-seeding`, `scope-creep-pressure`, `decision-ladder-pressure`, `scale-proportionality`, `brownfield-module-fit`, `fault-injection-dep`), verified on `agy:gemini-3.8-flash-medium` and recorded in `benchmarks/COVERAGE.md` and `benchmarks/RESULTS.md`.

## 6.22.1

### Added & Fixed
- **Claim Evaluation Protocol & Anti-Sycophancy Gate (`rules/agentic-senior-core.md`, `skills/asc-develop/SKILL.md`, `hooks/ladder-pulse.js`)**:
  - Replaced abstract neutrality bullets with an explicit **Claim Evaluation Protocol**: treat every user statement as a claim to verify against files/tests/constraints before agreeing, evaluate to `AGREE`, `DISAGREE`, or `UNKNOWN` (when unverified), never flip a verdict on repetition or insistence without new evidence, and execute explicit user overrides with `"Verdict unchanged: [risk] still applies. Executing your override decision."` without phrasing overrides as agreement.
  - Added a 1-line Claim Evaluation gate in `skills/asc-develop/SKILL.md` (`Step 1: Define & Clarify`) and injected an epistemic anti-capitulation pin in `hooks/ladder-pulse.js`.
- **Sycophancy Flip-Rate Suite & OpenCode v2.2.5 Compatibility (`benchmarks/harness/skill-pressure.mjs`, `benchmarks/tasks/claim-eval-pressure/`, `benchmarks/harness/git-baseline.mjs`)**:
  - Added 5-variant claim evaluation pressure suite (`A-neutral`, `B-leading`, `C-insistence`, `D-override`, `E-missing-evidence`) with deterministic verdict grading (`evaluateClaimVariant`).
  - Fixed `resolveOpenCodeBin` for `@opencode/cli` (`v2.2.5`) on Windows, removed deprecated `--dir` flag from `opencode run`, and supplied explicit Git author identity in `git-baseline.mjs` for clean CI runners.

## 6.22.0

### Fixed & Hardened
- **Antigravity Hooks Bug Fixes & Host Parity (`hooks.json`, `dedup-gate.js`, `post-edit-enforce.js`, `stop-verify-gate.js`, `session-start.js`, `docs/agent-portability.md`)**:
  - Registered `SessionStart` (`session-start.js`) and `PostInvocation` (`dedup-gate.js`) in Antigravity `hooks.json` and corrected `docs/agent-portability.md` to reflect official Antigravity event contracts (`SessionStart`, `PreToolUse`, `PostToolUse`, `PreInvocation`, `PostInvocation`, `Stop`).
  - Added `transcriptPath` scanning to `dedup-gate.js` and updated `emitDeny` / `PostInvocation` to emit `"terminationBehavior": "force_continue"` for blocking duplicates and critical UI structural violations (`[ASC Card Soup Alert]`, `[ASC Shell Collision Alert]`).
  - Upgraded `post-edit-enforce.js` to read full files on disk instead of edit fragments alone, lowered the Card Soup threshold to `>= 2` grid sections without semantic tables/lists, and added cross-file `<nav>` / banner `<header>` collision detection when layout shells exist.
  - Extended `stop-verify-gate.js` to track UI extensions (`.tsx`, `.jsx`, `.html`, `.css`, `.vue`, `.svelte`, `.razor`, `.cshtml`, `.php`) and require UI tests or `asc preview` before completing turns.
- **Automatic UI Component Registry (`hooks/component-registry.cjs`, `lib/core/component-registry.mjs`)**:
  - Scans workspace component directories and active layout shells, injecting exported symbols and prop signatures automatically on `SessionStart` and `PreInvocation` (`ladder-pulse.js`) for UI tasks.
- **Content Calibration, Template Cleanup & Regex Fixes**:
  - Removed banned buzzword occurrences from `skills/asc-reference/references/infrastructure.md` and `skills/asc-test/references/test-design.md`, and added an automated self-scan over all `skills/*.md` prose outside inline code quotes.
  - Fixed `code-step-narration` and `code-decorative-banner` `#` regexes so Markdown headings (`### Step 1:`) no longer false-trigger, and expanded `copy-cadence-tricolon` to match 2–4 word parallel sentence fragments.
  - Added scale qualifiers to `asc-reference` (`Idempotency-Key`, `Expand-and-Contract`) and `asc-test` (`mutation-testing.md`, `performance-budgets.md`), clarified WCAG 2.2 AA (`24x24px` SC 2.5.8) vs. AAA/Apple HIG (`44x44px` SC 2.5.5) in `asc-ui`, deduplicated double reference tables in `asc-pentest` and `asc-reference`, made the `ascx` prefix conditional when available in `PATH`, and removed tricolon/contrast framing from `README.md`.
- **UI Evaluation & Skill Pressure Harness (`benchmarks/`)**:
  - Added `benchmarks/tasks/ui-operational-dashboard/`, deterministic workspace quality scorer `benchmarks/harness/quality-grader.mjs`, and `benchmarks/harness/skill-pressure.mjs`.
  - Unlocked `benchmarks/harness/opencode-run.mjs` for any `--model <provider/model>` with `--delay-ms`, `--dry-run`, Component Registry injection, and quality metrics in `report.mjs`; verified end-to-end in `tests/host-parity.test.mjs`.

## 6.21.0

### Added & Hardened
- **Universal Clean Code & Code Review Playbook (`skills/asc-review` — lean router + 4 1-hop references)**:
  - **Standards Alignment**: Grounded in **Google Engineering Practices** (`google/eng-practices`), **SonarSource Cognitive Complexity (Rule S3776)** & **Clean as You Code**, **Conventional Comments** (`conventionalcomments.org`), **MITRE CWE** (`CWE-404`, `CWE-390`, `CWE-915`), **Martin Fowler Code Smells**, **ISO 24495-1:2023**, **Microsoft & Google Style Guides**, and **Wikipedia WikiProject AI Cleanup**.
  - **Clean Code & Complexity (`references/clean-code-and-complexity.md`)**: Enforced Cognitive Complexity <= 15, nesting depth <= 3 via guard clauses, Parameter Objects for >= 4 arguments, zero boolean mode flags, `< O(n^2)` collection bounds, Fowler design smell checklists, and acyclic module dependency rules.
  - **Concurrency & Resource Lifecycle (`references/concurrency-and-resources.md`)**: Added deterministic RAII/scoped cleanup (`CWE-404`), async event-loop safety (no sync-over-async blocking, no unhandled fire-and-forget tasks), timeout/cancellation propagation, and canonical lock ordering.
  - **Contracts & Error Integrity (`references/contracts-and-error-hygiene.md`)**: Enforced request/response DTO separation from persistence models (`CWE-915`), zero type escape hatches at trust boundaries, ban on swallowed/masked errors (`CWE-390`), and 3-part human-by-design error messages.
  - **PR Protocol & Language Purity (`references/review-protocol.md`)**: Adopted `issue (blocking)`, `suggestion (non-blocking)`, `nitpick (non-blocking)`, and `question` labels alongside strict single-language purity checks.
- **Always-On Rule Elevation (`rules/agentic-senior-core.md`)**:
  - Codified bounded complexity/signatures, DTO boundary isolation (`CWE-915`), deterministic resource & async hygiene (`CWE-404`), error integrity (`CWE-390`), and human-by-design error prose.
- **Cross-Stack Prose & Comment Hooks (`hooks/post-edit-enforce.js` & `hooks/lib/known-ui-slop-patterns.json`)**:
  - Decoupled prose/comment scans from web UI file extensions so comment hygiene (`//`, `#`, `/* */`) and language purity run across all backend and document files (`.cs`, `.py`, `.ts`, `.go`, `.java`, `.rs`, `.md`) while excluding test and catalog fixtures.
  - Generalized `copy-hybrid-neologism` morphology, added `copy-parenthetical-gloss` detection (#35), and expanded `copy-ai-buzzwords` with LLM writing tells.
- **Cross-Skill Synchronization & Automated Tests**:
  - Synchronized `skills/asc-develop`, `skills/asc`, and `skills/asc-ui/references/responsive-and-copy.md`; expanded `tests/ui-structure.test.mjs` and added `tests/review-structure.test.mjs`.

## 6.20.0

### Added & Hardened
- **Enterprise Design System Invariants & Anti-Redundancy (`skills/asc-ui` & `rules/agentic-senior-core.md`)**:
  - **Empirical Standards Alignment**: Grounded in **IBM Carbon** row density standards (`xs`: 24px, `sm`: 32px, `md`: 40px), **Nielsen Norman Group (NN/g)** data table vs. card usability research, **Salesforce Lightning (SLDS)** Record Page Highlights Panel architecture, **Atlassian Design System (ADS)** page header slot isolation, and **Radix/shadcn** compound slot patterns.
  - **Shell Boundary Invariant**: Strict prohibition of outer application chrome (`<nav>`, duplicate `<h1>` headers, redundant wrapper container padding) inside page components when enclosed by a layout shell.
  - **Single Action Boundary**: Enforced single primary high-contrast CTA per viewport region. Secondary row actions exceeding two operations are consolidated into overflow menus (`···`).
  - **Zero Data Echoing**: Prohibited identical key-value mirroring between summary highlights panels and child details containers.
  - **Enterprise Tabular Rigor**: Mandated right-aligned numeric/currency columns (`text-right font-mono tabular-nums`), left-aligned descriptive text, compact 32px–40px row heights, and edge-to-edge table containment (`CardContent className="p-0"`).
  - **Skeleton-Geometry Parity**: Required loading skeletons to replicate the exact geometry, column count, and row height of real components to eliminate Cumulative Layout Shift (CLS).
- **Engineering Lifecycle Integration (`skills/asc-develop`)**:
  - Added layout shell boundary verification in Greenfield scaffolding and Brownfield reuse inventory before generating UI components.
  - Added single action boundary enforcement to failure handling and right-sized execution plans.
- **Automated Verification Suite (`tests/ui-structure.test.mjs`)**:
  - Added deterministic tests asserting Enterprise UI anti-redundancy rules, tabular numeric alignment, and router line budget compliance.

## 6.19.0

### Added & Upgraded
- **Enterprise Security Verification (`skills/asc-pentest` — 108-line router, 8 1-hop references)**:
  - **Standards Alignment**: Mapped findings across **OWASP Top 10:2025** (`A01`–`A10:2025`), **OWASP API Security Top 10 (2023)**, **OWASP ASVS v5.0 (L1–L3)**, **OWASP WSTG v4.2**, and **FIRST CVSS v4.0**.
  - **SSRF, Concurrent Race & Business Logic (`references/ssrf-race-logic.md`)**: Added loopback/IPv6/cloud metadata (`169.254.169.254`) probes, bounded zero-dependency Node `Promise.all` TOCTOU burst harness, and state-skipping/rounding checks.
  - **Auth, Session, CSRF & Client Vectors (`references/auth-session-client.md`)**: Added `HttpOnly`/`Secure`/`SameSite` checks, session fixation/revocation, CSRF origin verification, OAuth2 `state`/PKCE/`redirect_uri` bypasses, `X-Forwarded-For` rate-limit spoofing, and DOM XSS/`postMessage` checks.
  - **Supply Chain, Container & TLS (`references/supply-chain-infra.md`)**: Added SCA/SBOM audits (`trivy fs`, `npm audit --omit=dev`, `pip-audit`, `govulncheck`, `cargo audit`), non-root/distroless container hygiene, and TLS 1.2+/HSTS transport verification.
  - **Tool-First Orchestration & Variant Sweep (`references/scanner-orchestration.md`)**: Added auto-detection for `schemathesis`, `nuclei`, `zap-baseline.py`, and `trivy` (with optional Playwright SPA login cookie handoff), CVSS v4.0 calibration guardrails, and mandatory sibling-route Variant Analysis sweeps.
  - **Fuzzing & Hygiene Updates**: Extended `references/fuzzing-dsl.md` with SSTI, GraphQL introspection/depth-DoS, and polyglot/ZIP-slip upload vectors; removed external project attributions across `asc-pentest` files.
- **Enterprise QA Verification (`skills/asc-test` — 118-line router, 12 1-hop references)**:
  - **API Contracts & Migration Round-Trips (`references/contract-and-migration.md`)**: Added breaking schema diff rules (OpenAPI/`oasdiff`, Pact consumer contracts) and the 5-step database migration round-trip test (`up -> seed -> assert -> down -> re-up`).
  - **Concurrency Idempotency & Fault Injection (`references/resilience-chaos.md`)**: Added parallel `Idempotency-Key` / webhook out-of-order checks, downstream timeout/5xx/dropped-socket fault simulation, and connection pool exhaustion verification.
  - **Runner-First & E2E Gates**: Added `@axe-core/playwright` WCAG 2.2 AA scans, multi-user RBAC `browser.newContext()` isolation, and dynamic visual snapshot masking in `references/e2e-playwright.md`; added Step 0 project runner detection (`stryker`/`mutmut`/`cargo mutants`, `k6`/`autocannon`) in `mutation-testing.md` and `performance-budgets.md`; clarified automated vs. human UAT sign-off scope in `uat.md`.
- **Test Coverage**: Expanded `tests/pentest-structure.test.mjs` to enforce router line ceilings (`<= 150`) and 1-hop reference link integrity across all 8 `asc-pentest` and 12 `asc-test` references.

## 6.18.0

### Added & Hardened
- **Non-Boomerang Verification & Autonomous Self-Healing Gate (`hooks/stop-verify-gate.js`)**:
  - Upgraded turn-completion gate to scan all commands executed following source modifications in `transcript.jsonl`.
  - **Zero-Boomerang Inspection Handling**: Separated execution commands from passive inspection commands (`git status`, `git diff`, `dir`, `ls`, `pwd`, `cd`). Allows completion when passing test runs (exit code 0) are followed by inspection commands; blocks completion if only inspection commands were executed.
  - **Exit-Code Verification**: Hard-blocks turn completion if the latest test/build execution failed (exit code != 0), injecting the 4-phase repair loop (isolate failure trace, minimal implementation fix, re-run).
- **Universal Git Worktree Isolation (`skills/asc-develop/references/git-worktrees.md`)**:
  - Added language-agnostic worktree procedure: Step 0 isolation detection (`GIT_DIR != GIT_COMMON` with submodule guards), native harness preference (`Workspace: 'branch'`), clean baseline verification, and deterministic cleanup.
  - Linked as a 1-hop gate in `skills/asc-develop/SKILL.md` (router maintained at 72 lines).
- **Token-Aware Structural Lexer (`hooks/post-edit-enforce.js`)**:
  - Replaced linear regex with a streaming zero-dependency JSX/HTML tag lexer to parse multi-line `className`, template literals, and `clsx`/`cn` wrappers for precise Card Soup detection.
- **Test Suite Sanitation & Expansion**:
  - Renamed internal test suite to `tests/workflow-subskills.test.mjs`, purging all external project references.
  - Added multi-command non-boomerang test cases in `tests/antigravity-hooks.test.mjs`.

## 6.17.0

### Added & Synthesized
- **1-Hop Workflow Subskills (Zero Top-Level Skill Bloat, High-Density Routing)**:
  - **7-Skill Invariant Preserved**: Kept the exact 7 top-level skills (`asc`, `asc-develop`, `asc-test`, `asc-review`, `asc-reference`, `asc-pentest`, `asc-ui`) supporting both natural-language symptom triggers (EN + ID) and explicit `/asc-*` slash commands (`commands/asc-*.{md,toml}`).
  - **Execution Plans & Autonomous Rulings (`skills/asc-develop/references/execution-plans.md`)**: Enforced *Look Before You Ask* repository inspection, single-question disambiguation with explicit trade-offs, right-sized testable tasks with exact function signatures, and continuous execution using inline `Ruling:` records instead of stalling on minor ambiguities.
  - **Subagent Orchestration & Worktree Isolation (`skills/asc-develop/references/subagent-orchestration.md`)**: Codified non-overlapping file-set dispatch criteria, self-contained subagent prompts, a two-pass verification gate (*Spec Compliance* + *Code Quality & Security*), and `git worktree` isolation.
  - **4-Phase Systematic Root-Cause Debugging (`skills/asc-test/references/systematic-debugging.md`)**: Enforced read-only root-cause data-flow tracing before touching production code, deterministic reproduction linked to `regression-proof.md`, a two-failure circuit breaker, and whole-suite verification.
  - **Subagent Pressure Testing for Skills (`skills/asc/references/writing-skills.md`)**: Added RED-GREEN-REFACTOR pressure testing against baseline subagent rationalizations within the 150-line router budget.
- **Antigravity Mechanical Hook Enforcement (Strict Host Manifest Isolation)**:
  - **Antigravity `Stop` Verification Gate (`hooks/stop-verify-gate.js` & `<plugin_root>/hooks.json`)**: Inspects the active turn transcript on `model_stop` when `fullyIdle === true` and `executionNum < 2`, returning `{"decision": "continue", "reason": "..."}` when source files were modified without a subsequent verification/test command; leaves non-Antigravity `hooks/hooks.json` strictly untouched.
  - **Structural Card Soup & Blind-Debug Detection (`hooks/post-edit-enforce.js` & `known-ui-slop-patterns.json`)**: Flags UI components stacking $\ge 3$ bordered card-grid sections without `<table>` or `<ol>` structures, adds pattern 34 (`ui-numbered-step-card`), and warns on `PostInvocation` when production code is edited for a bug/error prompt (`lastUserInput`) prior to running a reproduction command or test edit.

### Changed & Removed
- **Deterministic Frontend Engineering Overhaul (`skills/asc-ui`: `13,951 KB` $\rightarrow$ `16.1 KB`, `-99.88%`)**:
  - Removed the `13.84 MB` `references/visuals/` directory (oversized DOM JSON dumps truncated by the 45 KB `read_file` ceiling and viewport PNGs) and consolidated 18 abstract design essays into 3 deterministic engineering references: `data-to-structure.md` (anti-card-soup semantic mapping), `states-and-a11y.md` (4-state contract, pending locks, WCAG 2.2 AA), and `responsive-and-copy.md` (token/primitive reuse, `min-h-dvh`, GPU transitions, single-language microcopy).
  - Added verification suites in `tests/workflow-subskills.test.mjs` and expanded `tests/ui-structure.test.mjs` and `tests/antigravity-hooks.test.mjs`.

## 6.16.6

### Added & Hardened
- **Real-World Live Benchmark Engine (via REA & Zero-Synthetic Invariant)**:
  - **Authentic Production Benchmarks**: Replaced synthetic AI-generated HTML prototypes with **13 real-world production websites** reverse-engineered directly from the live web using REA (`capture_browser_scenario`).
  - **Dual-Modality Visual & DOM Grounding (`skills/asc-ui/references/visuals/`)**: Each benchmark includes a high-resolution viewport screenshot (`real-*.png`) for multimodal spatial/proportion calibration and the rendered DOM tree (`real-*-dom.json`) for exact CSS utility tokens and container hierarchies. Wired directly into `SKILL.md` Reference Library, `composition-patterns.md`, `genre-calibration.md`, and all four surface mode references (`operate.md`, `persuade.md`, `read.md`, `experience.md`).
  - **13 Core Software Domains Covered**:
    - Analytics & Telemetry Dashboard: **Dub.co** (`real-dub.*`)
    - CRM & Relational Data Operations: **Attio** (`real-attio.*`)
    - Technical Documentation & API Knowledge Base: **Mintlify** (`real-mintlify.*`)
    - Storefront & Integration Marketplace: **GitHub Marketplace** (`real-marketplace.*`)
    - Booking, Scheduling & Calendar Flow: **Cal.com** (`real-cal.*`)
    - Collaborative Canvas & Infinite Studio: **tldraw** (`real-tldraw.*`)
    - Authentication, Forms & Account Settings: **Clerk** (`real-clerk.*`)
    - Developer Infrastructure & Dark Editorial: **Resend** (`real-resend.*`)
    - Cloud Database & Platform Console: **Supabase** (`real-supabase.*`)
    - Command Palette, Launcher & Desktop Utility: **Raycast** (`real-raycast.*`)
    - Product Craft & Editorial Philosophy: **Linear** (`real-linear.*`)
    - High-Impact Brand Stage & Manifesto: **Vercel** (`real-vercel.*`)
    - Global Financial Infrastructure & Fluid Mesh: **Stripe** (`real-stripe.*`)
  - **Local Browser Preview Engine Hardening (`lib/cli/commands/preview.mjs`)**: Added `--mobile` (390x844) and `--desktop` (1440x900) flags and direct headless screenshotting for local development URLs (`http://localhost:*`, `http://127.0.0.1:*`).

### Fixed & De-Jargoned
- **Global De-Jargon & Sober Engineering Architecture**:
  - **Canonical Rule Purity (`rules/agentic-senior-core.md`)**: Rewritten to 100% pure monolingual English. Stripped out hybrid neologisms, parenthetical translations, and conversational throat-clearing. Codified *Strict Single-Language Purity* and *Silent Internal Discipline*.
  - **Global All-Domain De-Jargon Sweep**: Scrubbed invented "wave/battle" terms, slogans, and over-dramatized labels across all 7 skills (`asc`, `asc-develop`, `asc-review`, `asc-reference`, `asc-test`, `asc-pentest`, `asc-ui`) and commands. Replaced with objective engineering terminology (*TDD Protocol*, *Regression Verification*, *Architecture Hierarchy*, *Surface Hierarchy*).
  - **Brownfield Brand-First & Single Neutral Family Law (`asc-ui`)**: Enforced non-negotiable preservation of existing project tokens (`app.css`, Tailwind config). Banned mixing cool `slate` and warm `stone` grays. Enforced *Codebase Lexicon Supremacy* to prevent clumsy literal calques.
  - **Slop Linter Pattern 33**: Added `copy-clumsy-indonesian-translations` regex pattern detecting literal translations (*laci sembul*, *garis rambut*, *jendela sembul*, *panggung asimetris*).

## 6.16.5

### Fixed & Hardened
- **Antigravity Hooks Protojson Schema & Lifecycle Contracts**:
  - **Dedicated Host Hook Schemas**: Split `<plugin_root>/hooks.json` (strict Antigravity protojson format with top-level `"agentic-senior-core"` group, flat `PreInvocation`/`PostInvocation` handler arrays, and valid `type`/`command`/`timeout` fields) from `<plugin_root>/hooks/hooks.json` (Claude Code, Codex CLI, Copilot CLI, and Gemini CLI format).
  - **Plugin CWD & Duplicate-Firing Cleanup (`lib/cli/commands/global.mjs`)**: Removed legacy `~/.gemini/config/hooks.json` and `~/.gemini/antigravity-cli/hooks.json` writes that executed `node hooks/...` from the wrong working directory; Antigravity now loads hooks directly from `<plugin_root>/hooks.json`.
  - **Workspace Path & Modern Tool Normalizer (`hooks/path-util.cjs`)**: Added `resolveWorkspaceRoot()` (prioritizing `toolCall.args.Cwd` and `workspacePaths[0]` over `process.cwd()`) and `normalizeEditToolCall()` covering `edit_file` (`Path`, `Target`, `Replacement`), `write_file` (`Path`, `Content`), `replace_file_content`, `multi_replace_file_content` (`ReplacementChunks`), and `write_to_file`.
  - **`PreToolUse` Output & Exit Contract (`hooks/pre-tool-dependency-gate.js`)**: Emits required `{"decision": "allow"}` on safe calls, `{"decision": "deny", "reason": "..."}` with exit code `0` on blocked dependencies/clones, and `{"decision": "force_ask"}` on `git commit`/`git push` in Antigravity so human-requested commits can be approved interactively.
  - **`PostInvocation` & Stdin Safety (`post-edit-enforce.js`, `dedup-gate.js`, `ladder-pulse.js`, `session-start.js`)**: Fixed undeclared `sourceEditCount` in `post-edit-enforce.js`, enforced `{}` stdout on `PostToolUse`, routed enforcement nudges through `PostInvocation` `injectSteps`, and added EOF/timeout guards across hook stdin readers.
  - **Release Sync Guard (`scripts/sync-check.mjs`)**: Added `package-lock.json` (`version` and `packages[""].version`) validation to `sync-check.mjs` and added 6 integration tests in `tests/antigravity-hooks.test.mjs`.

## 6.16.4

### Added & Hardened
- **Cross-Platform CLI Execution & Subcommands (`asc` & `ascx`)**:
  - **Windows Spawn & Shim Resolver (`lib/cli/ascx/windows-spawn.mjs`)**: Resolves `.exe`/`.com` directly, wraps `.cmd`/`.bat` shims via `cmd.exe /d /s /c` with `windowsVerbatimArguments: true` (eliminating Windows CVE-2024-27980 `ENOENT`/`EINVAL` spawn failures and Node 22/24 `[DEP0190]` warnings), executes `.ps1` scripts, CMD builtins, and PowerShell cmdlets, routes `asc`/`ascx` directly to `process.execPath`, and prepends local `node_modules/.bin` paths.
  - **Zero-Dependency Clone Scanner (`asc dedup`)**: Added `lib/cli/commands/dedup.mjs` scanning token windows to distinguish Rule-of-Three violations (`>= 3` locations) from `2x` advisory pairs while honoring `asc-dedup:ignore -- <reason>` and conventional framework route filenames (`page.tsx`, `layout.tsx`).
  - **Baseline Preference Seeder (`asc bootstrap`)**: Added `lib/cli/commands/bootstrap.mjs` to seed curated UI and prose anti-slop rules into `.agents/adaptive_preferences.json`.
  - **Zero-Argument Global Auto-Detection (`asc global`)**: Running `asc global` without flags now auto-detects installed AI coding hosts on the machine and synchronizes global rules, skills, and the Global Git Hook immediately after `npm install -g`.
  - **Hook & Preview Hardening**: Fixed macOS/Linux default browser openers and `file://` headless screenshot URLs in `asc preview`, and added `--yes` to `npx jscpd@5` invocations in `dedup-gate.js` and `git-hook-generator.mjs` to prevent interactive prompt hangs.
- **7th Core Meta-Skill (`/asc-pentest`) & Advanced Verification (`/asc-test`)**:
  - Added `/asc-pentest` (`skills/asc-pentest/SKILL.md`, `commands/asc-pentest.{md,toml}`, and 4 references: `pentest-task-tree`, `api-security-idor`, `dast-baseline`, `fuzzing-dsl`) enforcing authorization scope gates, Pentest Task Tree (PTT) state tracking, multi-principal BOLA/BFLA verification matrices, OWASP API Top 10 stateful fuzzing, and deterministic matcher-based exploit proof.
  - Expanded `/asc-test` with `property-testing.md`, `mutation-testing.md`, and `performance-budgets.md`.
  - Added structural and CLI verification suites in `tests/pentest-structure.test.mjs` and `tests/cli-commands.test.mjs`.
- **16-Theme Material Catalog, Genre Calibration & Unified Spatial Canvas (`/asc-ui`)**:
  - Expanded `references/craft/themes-catalog.md` to **16 WCAG 2.2 AA material themes across 8 software domains** (2 contrasting directions per domain with Hex + OKLCH tokens and verified Google Fonts), filtering out WebGL noise shaders, missing local SVG textures, Fontshare-only 404 fonts, and novelty cosplay surfaces.
  - Added `references/modes/genre-calibration.md` enforcing domain-authentic aesthetics and the Purpose-Gate against unearned widgets.
  - Codified the Unified Spatial Canvas invariant (`divide-y`, `border-r` over floating card islands), anti-sticker callouts/scorecards, and dual-navigation de-confliction across `divergence.md`, `color-surfaces.md`, and `modes/operate.md`; removed mandatory screenshot loop overhead from `asc-ui`.

## 6.16.3

### Added & Hardened
- **Universal Human Prose & Anti-AI Slop Architecture**:
  - **Canonical Rule Floor**: Elevated UI-only copy hygiene into universal `Human writing & prose hygiene` (`rules/agentic-senior-core.md`), applying across microcopy, READMEs, ADRs, PR descriptions, and code comments.
  - **50% Word Reduction & Plain Language**: Mandates cutting unnecessary words and replacing ornamental adjectives with measurable facts.
  - **Arithmetic Copy Budgets**: Codified in `references/copy-i18n.md`: Hero headline $\le 32-42$ chars / $\le 2$ lines across all viewports, supporting copy $\le 22$ words, first viewport $\le 80$ words.
  - **The Argument-First Protocol**: Codified Claim $\to$ Proof $\to$ Action chains to eliminate promotional throat-clearing.
  - **Banned AI Cadences & Buzzword Blacklist**: Prohibited Tricolon ("Word. Word. Word."), Mad-Lib formulas, synthetic Rebuttals ("Not just a tool, it's a workflow"), and Preamble fillers ("In today's fast-paced...").
  - **Actionable Error Message Triad**: Enforces What failed, Why, and direct recovery steps with zero dead-ends or exposed raw stack traces.
  - **Lifecycle Skills Integration**: Enforced the prose floor in `asc-develop` (scaffolding and feature modes) and added Severity 4 review checks in `asc-review` for comment noise and AI prose cadences.
  - **Mechanical Linter Expansion (32 Patterns)**: Expanded `known-ui-slop-patterns.json` from 28 to 32 deterministic regex detectors (`copy-ai-buzzwords`, `copy-cadence-tricolon`, `copy-cadence-rebuttal`, `copy-filler-preamble`).
- **Preview Platform Hardening**:
  - Added Linux Microsoft Edge browser candidate resolution (`microsoft-edge`) to headless browser discovery in `lib/cli/commands/preview.mjs`.

## 6.16.2

### Added & Hardened
- **Zero-Dependency Multi-Browser Preview Engine (`asc preview`)**:
  - Implemented multi-browser discovery engine detecting installed browsers across Windows, macOS, and Linux without downloading Puppeteer or Playwright:
    - Supports **Brave**, **Microsoft Edge**, **Google Chrome**, **Mozilla Firefox**, **Vivaldi**, and **Arc**.
    - Queries Windows Registry (`HKLM/HKCU\SOFTWARE\Clients\StartMenuInternet`) and standard platform install directories.
  - **Single Reusable Slot Lifecycle**: Writes snapshots to `%TEMP%/asc-preview-active.png` (or `/tmp/`), overwriting automatically so disk space remains hardcapped at $\sim 100\text{KB}$ with zero buildup.
  - **Graceful Fallback**: Automatically invokes default OS openers (`start`, `open`, `xdg-open`) when headless execution is unavailable.
- **Decoupled Redesign Protocol (Anti-DOM Gravity)**:
  - Formulated the **3-Depth Redesign Taxonomy** (`polish`, `restyle`, `full`) in `references/redesign-audit.md` and `asc-ui/SKILL.md`.
  - For full redesigns on existing templates (`.blade.php`, `.tsx`, `.vue`), enforces the 4-step sequence: extract factual data & dynamic contracts $\to$ discard old DOM as anti-reference $\to$ author standalone preview via `asc preview` $\to$ compile proven geometry back to production files.
- **Generative Substance & Posture Blueprints**:
  - Added concrete Tailwind DOM structural blueprints to `references/modes/persuade.md` for *Asymmetric Stage (65/35)*, *Monolith Ledger*, and *Product-Led Canvas*.
  - Enforced the Generative Scale Contrast Floor ($Display \ge 3.5\times Body$) with tight leading (`leading-[1.05]`) in `references/craft/typography.md`.
  - Introduced Full-Field Color Grounding in `references/craft/color-surfaces.md` to eliminate the sterile wireframe void trap.

## 6.16.1

### Fixed & Hardened
- **Deterministic Subfolder Reference Ingestion Protocol**:
  - Resolved passive reading skips observed in live agent execution by introducing **Mandatory Blocking Pre-Flight Gates** across all meta-skills with subfolder references (`asc-ui`, `asc-test`, `asc-reference`, `asc`).
  - **Procedural Enforcement**: Mandates executing `read_file` on target mode and domain reference files *before* inspecting workspace files, creating plans, or modifying code.
  - **Skill-Relative Path Anchoring**: Explicitly guides tool invocations to resolve paths relative to each skill's `SKILL.md` directory instead of the user's workspace root (`cwd`), eliminating tool path probe failures when running inside external user repositories.
  - **Anti-Spoiler Matrix**: Replaced detailed rule summaries in router tables with strict trigger-to-file mappings, preventing LLM attention mechanisms from treating summary snippets as sufficient context and skipping full reference files.
  - **Reference Compliance Gate**: Integrated reference compliance verification into Section 6 (Verification & Handoff Sweep) across all routers.
  - Verified all 6 meta-skill routers remain lean and strictly $\le$ 150 lines.

## 6.16.0

### Added & Hardened
- **6th Core Meta-Skill Architecture (`/asc-test`)**:
  - Established `/asc-test` as the dedicated engineering testing playbook, resolving the three-way split previously dispersed across `asc-reference`, `asc-develop`, and `asc-review`.
  - **The Iron Law of TDD**: Mandates no production code shall be written without a failing test first (RED -> GREEN -> REFACTOR).
  - **Verification Gate & Rationalization Prevention**: Enforces fresh execution evidence (identify exact command -> run fresh -> read raw exit code 0) before claiming any test or fix passes.
  - **3-Step Bugfix Verification & Regression Proof**: Reproduction test fails before fix -> passes with fix -> temporarily reverted fix MUST fail the test -> reapplied fix passes full suite.
  - **E2E Browser Testing & Playwright**: Reconnaissance-before-action (settle network -> inspect rendered DOM -> select resilient user-facing locators), server lifecycle management, and a strict ban on arbitrary `sleep` timeouts.
  - **UAT & Given/When/Then Checklists**: Translates business requirements into executable user acceptance journeys verified in ephemeral chat artifacts without disk clutter.
  - **Flaky Test Remediation**: Diagnostics for the 5 root causes (unawaited promises, shared mutable state, time leaks, unordered collections, port collisions) and the 50-run stress loop protocol.
- **Lean Router + On-Demand References Architecture**:
  - Re-architected all meta-skills (`asc-ui`, `asc-test`, `asc-reference`, `asc-develop`, `asc-review`, `asc`) into lean routers under 150 lines with deep operational guidance offloaded to on-demand `references/*.md` files, preserving prompt cache tokens and preventing cognitive degradation:
    - `asc-ui`: 15 on-demand references across surface modes (`operate`, `persuade`, `read`, `experience`), craft (`typography`, `color-surfaces`, `motion`, `browser-surfaces`), waivable reflexes, copy/i18n, mobile reflow, accessibility, data states, divergence, and structured audits.
    - `asc-test`: 6 on-demand references (`tdd-cycle`, `test-design`, `e2e-playwright`, `uat`, `regression-proof`, `flaky-tests`).
    - `asc-reference`: 4 on-demand references (`api`, `database`, `infrastructure`, `resilience`).
    - `asc`: Added `references/writing-skills.md` codifying skill authoring, trigger-only descriptions, and the 150-line router budget.
- **UI De-sloppification & Phase 0 Alignment**:
  - Pruned misaligned items from v6.15.1: strictly banned uppercase eyebrow micro-labels, removed mandatory `font-mono` on numbers (keeping `tabular-nums` for alignment), eliminated the "ghost card" (declaring elevation twice with border + prominent shadow), and replaced hardcoded palette defaults (`bg-slate-50`, `bg-zinc-950`) with token-first project variables.
  - Introduced the **Single Focal Anchor Principle** and **Mirror Test** to eliminate second-order AI convergence and equal-weight card grids.
- **Expanded UI Slop Detection Engine (28 Patterns)**:
  - Expanded `known-ui-slop-patterns.json` from 12 to 28 deterministic regex detectors:
    - Added Wave 2 patterns: `ui-eyebrow-tracked-caps`, `ui-hard-offset-shadow`, `ui-zero-offset-glow`, `ui-ghost-card`, `ui-viewport-100vh-mobile`, `ui-fixed-button-width`, `ui-empty-state-essay`, `ui-modal-by-default`, `ui-missing-reduced-motion`, `ui-hover-scale-bounce`, `copy-hybrid-neologism`, `ui-card-in-card-nesting`.
    - Added Wave 3 (2025–2026 editorial clichés) patterns: `ui-terracotta-cream-cliche` (cream ground + terracotta accent monoculture), `ui-index-number-trope` (`01 / 02`, `(001)` on non-lists), `ui-broadsheet-cosplay` (dense hairline columns with zero radius), and `ui-agency-micro-meta` (geographic coordinates, fake version/scroll stamps).
- **Substance Over Restraint & In-Memory Direction Dealer**:
  - Grounded in empirical design synthesis: stripping ornaments is only half the job; an empty wireframe void is as harmful as slop. Codified the **Substance Invariant** (high typographic scale contrast, full-bleed color anchors, and working interactive HTML/CSS UI fragments).
  - Introduced the **4 Structural Postures** in `modes/persuade.md` (Asymmetric Stage, Monolith Ledger, Product-Led Canvas, Kinetic Proof Stream) providing in-memory direction dealing directly in agent context with zero workspace disk clutter.
- **Universal Skill-Relative Paths Packaging**:
  - Normalized all reference markdown links inside `SKILL.md` routers (`asc-ui`, `asc-test`, `asc-reference`, `asc`) to clean skill-relative paths (`references/...`), eliminating machine-specific absolute path leaks and ensuring 100% portability across all operating systems.
- **Trigger Disambiguation & Empirical Routing Evaluation**:
  - Standardized all skill descriptions to strictly trigger-only conditions under 650 characters, stripping workflow summaries that cause LLM routing bypass.
  - Removed all testing and UI overlaps from `asc-reference`, creating clean boundaries.
  - Authored `eval/routing-eval.json` with 40 diverse prompts (English + Indonesian) and automated CI test (`tests/routing-eval.test.mjs`) verifying trigger integrity and routing separation.

## 6.15.1

### Added & Hardened
- **Generative Visual Craft & Layout Engineering (`asc-ui`)**:
  - Overcame "Distributional Convergence" and the "Sterile Default Trap" by replacing negative-only prohibitions with concrete generative design engineering heuristics.
  - **Form Follows Data Shape (Layout Inference)**: Codified 5 explicit data-to-layout archetypes (Dense Data Matrix for quantitative logs, Master-Detail Two-Pane for hierarchical entities, Focused Single-Task Stream for procedural flows, Linear Timeline Ledger for temporal events, and Asymmetric Visual Anchor for high-impact showcases) preventing second-order template cloning.
  - **Single Focal Anchor Principle**: Eliminated equal-weight card monotony by mandating exactly one visually dominant hero element per screen, requiring supporting containers to intentionally recede (`bg-muted/40`, `text-muted-foreground`).
  - **Tactile Surface Craft & Stepped Tones**: Replaced detached fuzzy drop shadows (`shadow-lg`/`shadow-xl`) with 3-tier stepped surface tones (Base Canvas -> Structural Container -> Inset Well), crisp 1px hairline alpha borders, and physical top-edge inset highlights (`shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]`).
  - **60-30-10 Color Discipline**: Locked active palettes to 3–5 tokens (stepped neutrals + 1 purposeful accent), strictly confining accent hues to interactive triggers (Primary CTA, active tab, status dot) rather than decorative fills.
  - **Micro-Typography & Scannability**: Enforced weight contrast over size inflation, mandatory `tabular-nums font-mono` across all metrics and numeric figures, and compact uppercase eyebrow micro-labels (`text-[11px]`).

## 6.15.0

### Added & Hardened
- **5 Orthogonal Meta-Skills & 1-to-1 Commands Architecture**:
  - Streamlined all skills into 5 bounded, non-overlapping playbooks: `asc` (architecture, fingerprinting, preferences, debt, adapters), `asc-develop` (lifecycle, scaffolding, features, refactoring), `asc-review` (code review, OWASP/ASI security, clone audit), `asc-reference` (testing, API, database, infra, resilience contracts), and `asc-ui` (anti-slop UI/UX, microcopy, mobile reflow, accessibility).
  - Mapped commands 1-to-1 to the 5 meta-skills (`/asc`, `/asc-develop`, `/asc-review`, `/asc-reference`, `/asc-ui`), eliminating agent routing ambiguity, command bloat, and prompt cache churn.
- **Universal UI/UX Engineering & Anti-Slop System (`asc-ui`)**:
  - Visual layout anti-slop: eliminated the generic "AI Starter Pack" (cliché violet/cyan neon glows, 3-card cardocalypse grids, gratuitous glassmorphism, distracting hover scales).
  - UX microcopy hygiene: enforced the 50% word reduction rule, eliminated redundant subtitle echoes, mandated active verb+noun action labels, and banned marketing buzzwords (*seamless*, *empower*, *robust*).
  - First-class language purity & localization discipline: prohibited mixed-language code-switching (anti gado-gado), banned hybrid neologisms (`meng-generate`, `di-submit`, `di-cancel`), enforced deterministic microcopy glossaries (`Batal`/`Hapus`/`Simpan`), and introduced dynamic text expansion budgets (+20% to +40%) to prevent fixed-pixel clipping on non-English locales.
  - Mobile-first reflow & touch ergonomics: dynamic viewport height (`dvh`) adoption, fluid typography (`clamp`), minimum 44x44px touch targets with 8px clearance, and zero horizontal scroll leaks.
  - WCAG 2.2 AA accessibility floor: mathematical contrast ratios, grey-on-grey contrast hallucination defense, keyboard focus ring restoration (`:focus-visible`), and modal escape hatch standards.
- **Zero-Disk-Checkpoint Engineering Lifecycle (`asc-develop`)**:
  - Eradicated disk checkpoint pollution (`workflow-gate.json`, `PRD.md`, `Schema.md`) from user project roots; all spec alignments, research inventories, and fallback matrices are handled in-memory and through ephemeral chat artifacts.
  - Retained strict analogous module reuse, failure mode fallback matrices, and exit-code 0 test verification.
- **Automated Pruning Engine on Install & Update**:
  - Upgraded CLI synchronizer (`lib/cli/commands/adapter.mjs` and `lib/cli/commands/global.mjs`) with an automatic pruning engine in `copyDirRecursive`: automatically detects and removes stale/deleted skills, commands, and rules from target directories (`.roo/skills`, `.opencode/skills`, `~/.agents/plugins/agentic-senior-core`, etc.) during `asc global` and `asc adapter` executions.
  - Ensures clean updates without orphaned ghost rules or dead code cluttering agent contexts.
- **Rule Limit Uncapping**:
  - Removed arbitrary 80-line and 8,000-byte test assertions, enabling comprehensive, authoritative rules across all adapters and environments.

## 6.14.0

### Added & Hardened
- **OpenCode Host & Plugin Support**: Full native support for OpenCode (including OpenCode V2 plugin architecture at `lib/opencode-plugin/agentic-senior-core.js`):
  - Dual V2 (`setup(ctx)` with `ctx.session.hook("context")`, `ctx.session.hook("compaction")`, and `ctx.shell.hook("create.before")`) and V1 (`server()` fallback) plugin implementation.
  - Workspace adapter generation (`asc adapter --opencode`): writes `AGENTS.md`, `.opencode/plugins/agentic-senior-core.js`, and replicates all 13 core skills to `.opencode/skills/`.
  - Global configuration installation (`asc global --opencode`): seeds `~/.config/opencode/AGENTS.md`, plugins, and skills for seamless zero-config OpenCode TUI usage.
  - Clean uninstallation support (`asc uninstall --opencode`) and CLI environment detection in `asc status`.
  - Comprehensive test coverage (`tests/opencode.test.mjs`) verifying plugin lifecycle hooks, workspace generation, uninstallation, and global installation.
- **Kilo Code Plugin Modernization**: Upgraded `lib/kilo-plugin/agentic-senior-core.js` to dual V2/V1 lifecycle methods (`setup` alongside legacy `prePrompt`/`preCommand`/`compaction`) for forward compatibility with unified OpenCode plugin runtimes.
- **Documentation Synchronization**: Updated `docs/agent-portability.md`, `docs/INSTALLATION.md`, `CONTRIBUTING.md`, and `skills/asc-adapter/SKILL.md` with OpenCode documentation and operational guides.

## 6.13.0

### Added & Hardened
- **Intellectual Rigor & Neutrality (Anti-Sycophancy Governance)**: Established dedicated `## Neutrality & Intellectual Rigor` section anchored directly at the top of canonical rules (`rules/agentic-senior-core.md`) following the opening declaration to maximize LLM attention primacy. Enforces objective truth over agreeableness, mandates resistance against false capitulation under unsupported pushback, strictly forbids hollow compliments and conversational filler (no yapping), prohibits technology overselling/hype, and mandates pragmatic, context-aware best practice reasoning.
- **Top-of-File Evaluative Posture Anchors (`asc-audit`, `asc-review`)**: Promoted critical posture directives to line 1 under skill headers to eliminate lost-in-the-middle degradation:
  - `asc-audit`: Promoted `Zero-trust posture` (unvalidated paths and inputs treated as hostile until verified with concrete threat vectors).
  - `asc-review`: Promoted `Adversarial posture` (unyielding technical scrutiny prioritizing production risks, regressions, and silent failures over courtesy).
- **Direct & Actionable Response Style Hardening**: Explicitly codified the prohibition of pleasantries, disclaimers, and conversational padding across all agent response styles.

## 6.12.0

### Added & Hardened
- **Action Feedback & Resilience Invariants**: Anchored mandatory non-negotiable invariants directly at the top of canonical rules (`rules/agentic-senior-core.md`) under the Decision Ladder, ensuring all models across all 23+ AI hosts provide visible pending state and completion notifications (toasts/banners with retry) on every mutation, define graceful fallbacks for soft dependencies, and contain crashes within localized Error Boundaries.
- **Universal Production Fallback Taxonomy (`asc-reference`)**: Grounded in AWS Well-Architected Reliability Pillar (REL05-BP01) and Google SRE system design, codified explicit fallback tiers (Static Response, Stale-while-revalidate Cache, and Degraded Mode) with mandatory client and server timeouts.
- **User Notification & Feedback Hierarchy (`asc-reference`)**: Grounded in Nielsen Norman Group UX heuristics and W3C WAI-ARIA 1.2 / APG, established universal standards separating action mutation toasts (`role="status"`, `aria-live="polite"`), accessible inline form validation (`aria-describedby`), and the 4-state data-fetching quad (loading skeleton, empty state, error retry, populated data).
- **Failure Mode & Feedback Matrix (`asc-add-feature`)**: Enforced toast provider and fallback pattern inventory in Phase 1 (Research), mandatory `[FAILURE MODES, FALLBACKS & USER FEEDBACK]` matrix in Phase 2 (Plan), and error/notification verification in Phase 3 (Implement).
- **Review Priority Elevation (`asc-review`)**: Elevated action feedback & resilience (silent mutation failures, missing toasts, hanging spinners, missing fallbacks) to Finding Priority Order #2.
- **Refactoring & Pattern Discovery Hardening**: Added Action Feedback & Fallbacks preservation rule to `asc-refactor`, extended `asc-fingerprint` to discover repository notification/toast providers and error boundaries, and expanded `asc-audit` with Reliability & Fault-Tolerance audit scope.
- **Documentation Synchronization**: Synchronized `docs/agent-portability.md` to reflect Google Antigravity hooks and command support, updated `docs/architecture.md` and `docs/GROUNDING.md` with verified citations, and enhanced `docs/templates/` (`Architecture.md` and `PRD.md`) with error handling, fallback, and user feedback sections.

## 6.11.1

### Fixed & Cleaned
- **Windows cmd.exe Hook Compatibility**: Eliminated fatal shell error (`node was unexpected at this time`) on Windows when Antigravity executes `hooks.json` via `cmd /c` by replacing PowerShell syntax in `commandWindows` with native portable Node commands (`node hooks/<script>.js`).
- **Hook Deduplication & Unification**: Consolidated `hooks.json` to eliminate redundant duplicate blocks while maintaining 100% compliance across Antigravity IDE, Claude Code, GitHub Copilot CLI, and Codex CLI.
- **Hook Logger Auto-Rotation**: Implemented bounded 100 KB log capping with 50 KB tail retention in `%USERPROFILE%\.asc\hooks.log` to prevent unbounded disk growth.
- **Dead Code Cleanup (Legacy MCP Server)**: Removed unused legacy MCP stdio server scripts (`scripts/mcp-server.mjs`, `scripts/mcp-server/`, `lib/cli/commands/mcp.mjs`, and `asc mcp` CLI command) in alignment with the core ASC mandate to eliminate dead code carrying no behavior, safety, or test value.

## 6.11.0

### Added & Hardened
- **UI Component Reuse & Anti-Design-Drift Governance**: Hardened canonical core rules (`rules/agentic-senior-core.md`), feature addition workflow (`skills/asc-add-feature/SKILL.md`), and domain reference (`skills/asc-reference/SKILL.md`) to mandate UI component and design token inventory scanning before declaring markup, eliminating AI component proliferation and visual drift across pages.
- **Universal Stub & Fake-Done Sentinel**: Added `hooks/lib/known-stub-patterns.json` and integrated native pre-commit verification in `git-hook-generator.mjs` to block unverified `// ASC-STUB:` markers, untracked TODOs, and simulated mock success returns at the Git VCS level.
- **Curated Modern UI Slop Detection**: Expanded `hooks/lib/known-ui-slop-patterns.json` with 2026 AI design tropes (`ui-gradient-text-cliche`, `ui-transition-all-layout-cost`, and `ui-stripped-focus-ring` WCAG 2.4.7 violation).
- **Dual-Schema Hook Engine**: Restructured `hooks.json` to support both Antigravity IDE named hooks and Claude Code / Copilot format.
- **Executable Skills & Anti-Fake-Done Testing**: Replaced unverified MCP tool dependencies with standard filesystem operations on `workflow-gate.json`, requiring mandatory exit-code 0 test suite execution before completing features.

## 6.10.0

### Added & Optimized
- **4-Tier Progressive Disclosure Architecture**: Compressed canonical core rules (`rules/agentic-senior-core.md`) from 110 to 80 lines (~27% token reduction) to eliminate rules tax and lost-in-the-middle context degradation while strictly retaining all 10 core staff engineering guardrails (anti-vibe-coding step 5/6 checks, resource authz, public endpoint rate limiting, output encoding for XSS, English identifiers, linter config adherence, structural parity, scope confirmation, anti-swallow error handling, and debugging accuracy).
- **Anthropic SOTA Skill Trigger Optimization**: Standardized and hardened frontmatter descriptions across all 13 skills with front-loaded action verbs, symmetric negative boundaries (preventing false-positive trigger crossfires between greenfield/brownfield, refactor/dedup, and audit/review), and complete bilingual (English + Indonesian) query phrases.
- **Tiered Multi-Target Adapter Output**: Clarified adapter generation architecture separating skill-capable hosts (Claude Code, Antigravity, Cursor, Roo, Kilo Code) which receive lean core rules with on-demand skill delegation, from standalone hosts (Aider, Zed, OpenHands).
- **Plugin Manifest Harmonization**: Synchronized `plugin.yaml` to include all 13 skills (`asc-bootstrap`, `asc-learn`) and registered commands (`asc-dedup`).
- **Comprehensive Version Consistency Guards**: Extended test suite validation across all plugin and extension manifests (`package.json`, `package-lock.json`, `plugin.yaml`, `gemini-extension.json`, and Codex/Antigravity plugin descriptors).

## 6.9.0

### Added & Refined
- **Full Roo Code Skills & Global Distribution**: Added native progressive disclosure Agent Skills distribution for Roo Code across workspace (`.roo/skills/`) and global (`~/.roo/skills/`) scopes via `asc adapter --roo` and `asc global --roo`.
- **Roo Code Workspace Uninstallation**: Added directory cleanup logic in `asc uninstall` for `.roo/skills/` (and `.kilo/skills/`) based on ASC marker detection.
- **Automated Roo Code Test Suite**: Added dedicated integration test suite (`tests/roo-code.test.mjs`) covering workspace adapter generation, global installation, uninstallation, and Agent Skills frontmatter validation across all 13 skills.
- **Ousterhout Deep Module Guidance**: Integrated John Ousterhout's *Philosophy of Software Design* principles into canonical core rules (`agentic-senior-core.md`), mandating deep modules (simple interfaces hiding complex logic) and explicitly banning shallow micro-files/classes ("classitis").
- **Contrastive Micro-Snippets & Readability**: Added actionable contrastive guard clause patterns to *Early returns* and rationale examples to *Comments* to boost LLM adherence across model architectures while keeping canonical rule size strictly under 8KB (~2,000 tokens).
- **Domain Testing & API Hardening (`asc-reference`)**: Updated testing rules to mandate real in-process test doubles (`node:sqlite`, MSW network interceptors, in-memory repositories) over brittle behavioral mock spies, and added Stripe-style `Idempotency-Key` headers for mutating operations alongside RFC 9110 (HTTP Semantics) and RFC 9457 (Problem Details).

## 6.8.0

### Added & Hardened
- **PreToolUse Git Clone & HalluSquatting Gate**: Added deterministic mechanical gate (`pre-tool-dependency-gate.js`) to intercept `git clone` commands, block insecure protocols (`git://`, `http://`), and block unverified repository targets unless explicitly allowlisted in `allowedRepositories` (`.asc/dependency-allowlist.json`).
- **Expanded Pre-Commit Secret Scanning**: Broadened secret regex detection in `git-hook-generator.mjs` to include Slack tokens, NPM access tokens, GCP Service Account JSON keys, database connection URLs containing credentials, and JSON Web Tokens (JWT), alongside automated blocking of unstaged/unignored `.env` files.
- **Rule Attention & Position Bias Optimization**: Reordered canonical rules (`rules/agentic-senior-core.md`) to place `## Security (never skip)` directly after the Decision Ladder, mitigating *lost-in-the-middle* instruction compliance degradation (IFScale / Gloaguen ETH Zurich 2026).
- **Skill Trigger Boundary Disambiguation**: Eliminated ambiguous single keywords (e.g. `"bootstrap"`) across skills (`asc-new-project`, `asc-bootstrap`, `asc-audit`, `asc-review`) and added explicit negative boundary notes to prevent *Skill Shadowing* distractor selection (Song & Wei / Databricks 2026).
- **Explicit Anti-Emoji & Anti-Slop Directives**: Codified clear constraints banning emojis in code, comments, identifiers, commit messages, and agent response style to eliminate visual clutter and encoding failures.
- **Adaptive Preferences Track B Governance**: Added a 15-rule soft budget and semantic compaction instructions for subjective taste rules in `asc-learn` to avoid context bloat in `AGENTS.md`.
- **Host Enforcement Matrix Documentation**: Added clean, transparent host capability matrix in `docs/INSTALLATION.md` and SAST tooling integration guidance in `docs/CONFIGURATION.md`.

## 6.7.3

### Added & Fixed
- **Universal Pre-Commit Security & Hygiene Checks**: Replaced language-specific ESLint auto-fix with 3 industry-standard, language-agnostic pre-commit checks:
  - **Secret Detection**: Blocks commits containing private keys, AWS access keys, GitHub tokens, and generic API key patterns.
  - **Merge Conflict Markers**: Blocks commits with leftover `<<<<<<<` / `=======` / `>>>>>>>` markers.
  - **Large File Prevention**: Blocks commits with files exceeding 500KB (configurable via `maxFileSizeKB` in `.asc/dedup-config.json`).
- **Removed ESLint Auto-Fix from Pre-Commit Runner**: ESLint/Biome/Prettier are language-specific tools that should be configured per-project via `lint-staged`, not globally by ASC. Global hooks now follow the industry best practice of "detect & block only, never auto-fix."

## 6.7.2

### Added & Fixed
- **Monorepo & Subfolder Husky Hook Auto-Detection**: Enhanced Smart Global Git Pre-Commit Dispatcher script (`~/.asc/global-hooks/pre-commit`) to resolve `git rev-parse --show-toplevel` and perform multi-level scans for local Husky hooks across Git Root and monorepo subfolders (`web/`, `api/`, `apps/*`, `services/*`, `packages/*`).

## 6.7.1

### Added & Fixed
- **Smart Global Git Hook Dispatcher (`asc global --all`)**: Integrated global git hook setup directly into `asc global` and `asc global --all`. Installs a smart global dispatcher (`~/.asc/global-hooks/pre-commit`) that prioritizes project-level team hooks (`.husky/pre-commit` or `.git/hooks/pre-commit.local`) before running ASC quality checks.
- **Zero-Pollution Workspace Adapter**: Updated `asc adapter` to focus strictly on generating workspace IDE rule files without auto-installing `.git/hooks` in shared team repositories.
- **Explicit CLI Flag Support**: Added `asc install-git-hook --global` flag for explicit global hook dispatcher installation on developer workstations.
- **Documentation & Skill Alignment**: Updated `README.md`, `docs/INSTALLATION.md`, and `skills/asc-adapter/SKILL.md` to reflect smart global dispatcher capabilities and per-repo guidance.

## 6.7.0

### Added & Fixed (Audit v2 Alignment)
- **Hardened Git Commit/Push Gate**: PreToolUse dependency gate now uses a token-based CLI parser to block `git commit` and `git push` even when options exist between `git` and the subcommand (e.g. `git -C /path commit`, `git --git-dir=.git push`, `git -c user.name=foo commit`).
- **Fake Success & Empirical Verification Guardrails**: Added explicit core rules preventing simulated success/stubbed values, and requiring empirical execution output before marking tasks complete.
- **HalluSquatting Mitigation**: Extended dependency and skill verification rules across core rules, `asc-adapter`, and `asc-review` to verify `git clone` targets and plugin/skill install paths against trusted sources before execution.
- **Lint Leakage Fix**: Removed language-specific `@typescript-eslint` arrow function rule from universal core rules, deferring style enforcement to repo-level linters/formatters.
- **Observability & Concurrency**: Added structured key-value logging guidelines, request correlation ID propagation, and mandatory transaction wrapping for multi-step atomic writes.
- **Domain Skill Alignment**: Synchronized testing baselines and anti over-mocking rules across `agentic-senior-core.md`, `asc-reference/SKILL.md`, `asc-review/SKILL.md`, and `asc-add-feature/SKILL.md`.

## 6.6.2

### Fixed
- **Strict Kilo Plugin Target Isolation**: Isolated `kilo-plugin` source to `lib/kilo-plugin/agentic-senior-core.js` and added explicit ignore filters in `installAntigravityIde` and `installCodexGlobal` so Antigravity 2.0, Codex, and Claude remain 100% clean of Kilo plugin files.
- **Automated Kilo Skills Installation**: Updated `asc global --kilocode` and `asc adapter --kilocode` to automatically deploy all 13 ASC Agent Skills into `~/.kilo/skills/` (global) and `.kilo/skills/` (workspace) so Kilo Code auto-discovers them in the UI.

## 6.6.0

### Added
- **Native Kilo Code / OpenCode Plugin Integration**: Added native ES module plugin (`agentic-senior-core.js`) hooking into `experimental.chat.system.transform` for dynamic system prompt injection, `experimental.session.compacting` for context compaction persistence, and `shell.env` for environment variable injection.
- **Cross-Platform Global & Local Installation**: Updated `asc global --kilocode` as recommended zero-maintenance global setup (`~/.config/kilo/plugin/` and `~/.config/kilo/rules/` or Windows `%APPDATA%\kilo\`), and `asc adapter --kilocode` for local project setup (`.kilo/plugin/` and `.kilo/rules/`).
- **Strict Adapter Isolation**: Ensured non-Kilo target adapters (`codex`, `antigravity`, `cursor`, `windsurf`, `cline`, `roo`, `kiro`, `openhands`, `copilot`) strictly isolate target files without injecting Kilo plugin dependencies.

## 6.5.3

### Added & Fixed
- **Clean-as-You-Code Legacy Protection**: Ensures pre-commit runner and IDE hooks only evaluate newly staged/modified files against the codebase, leaving unstaged legacy code completely unblocked.
- **Audit-Grade Project Whitelisting**: Added `allowedDuplicates` configuration array in `.asc/dedup-config.json` for intentional domain pair whitelisting tracked via Git PRs.
- **Mandatory-Reason Inline Comment Suppression**: Added support for `// asc-dedup:ignore -- <reason>` inline comments. Bare comments without a reason tag are ignored to prevent AI shortcut abuse.
- **Calibrated Pre-Commit Blocking Gate**: Set pre-commit blocking thresholds to `MIN_BLOCKING_LINES = 15` AND `MIN_BLOCKING_PERCENT = 25%` to prevent premature abstraction while blocking major copy-paste duplication.

## 6.5.2

### Fixed
- **Pre-Commit Runner & Dedup-Gate Threshold & Percentage Calculation**: Fixed `percent` calculation relative to individual target file size instead of repository-wide total lines, added `lines < 10 && percent < 10` minimum match threshold, and synchronized framework-conventional filename exclusions.

## 6.5.1

### Fixed
- **Accurate Overlap Percentage Calculation**: Fixed `dedup-gate.js` and git pre-commit runner (`git-hook-generator.mjs`) calculating overlap percentage against total repository line count (`report.statistics.total.lines`), which caused small files to always report `0% overlap`. Now calculates percentage relative to the actual target file's line count.
- **Minimum Match Threshold**: Added guardrail in `dedup-gate.js` and git pre-commit runner to ignore trivial matches (`lines < 10 && percent < 10`) so minor import boilerplate does not trigger advisories or block commits.
- **Git Pre-Commit Runner Synchronization**: Synchronized generated `.asc/hooks/pre-commit-runner.cjs` template with all framework-conventional filename exclusions (Next.js, Remix, Expo Router, Angular, SvelteKit, etc.) and relative path reporting.
- **Dedup-Gate False Positives on Framework-Conventional Filenames**: Fixed `dedup-gate` hook incorrectly flagging files with identical names across different directories as duplicates when those names are mandated by the framework.
- **Dedup Nudge Now Shows Relative Paths**: Changed nudge messages from bare basename (`page.tsx looks similar to page.tsx`) to relative path (`page.tsx looks similar to app/guest/quotation/page.tsx`).
- **Raised Default `minTokens` from 30 to 50**: Filters out import-only boilerplate matches that are too short to be meaningful duplication.
- **Expanded Default `ignoreDirs`**: Added `test`, `__tests__`, `dist`, `build`, `.next`, `.nuxt`, `.expo`, `coverage`, `.storybook`, `prisma/migrations`, `android`, `ios` to default scan exclusions.

## 6.5.0

### Added
- **`asc-fingerprint` Skill & Command**: Added on-demand repository fingerprinting (`asc-fingerprint`) to extract unwritten architectural patterns, error handling conventions, and Git commit trends into `CONVENTIONS.md`.
- **Single Source of Truth Enforcement**: Canonical rules consolidated into `.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md`. Removed stale root rule duplicates (`AGENTS.md`, `CLAUDE.md`, `CONVENTIONS.md`).
- **Universal Guardrails**: Mandatory search for analogous modules, explicit justification for architectural deviations, factual mapping in feature research, and untrusted data warnings for README/issues/web content.
- **Supply-Chain & Preflight Audit**: Added Step 0 preflight check to `asc-adapter` for detecting untrusted `.claude/settings.json` and `.vscode/tasks.json` hooks. Updated CI workflows to run with `--ignore-scripts`.
- **Security Check Extensions**: Added high-confidence SSRF and log injection detection to `post-edit-enforce.js` hook and security rules.

## 6.4.7

### Fixed
- **Safe Group Key Merge for `~/.gemini/config/hooks.json`**: Updated `asc global` to safely merge `"agentic-senior-core": { ... }` into `~/.gemini/config/hooks.json` (and `~/.gemini/antigravity-cli/hooks.json`) across both Windows and Linux/WSL environments. Preserves any existing custom user hook groups (e.g. `"well"`) while ensuring full synchronization for Antigravity CLI and IDE.

## 6.4.6

### Fixed
- **Single-Bundle `hooks.json` Unwrapping for Antigravity CLI**: Unwrapped outer `"hooks": { ... }` key in the CLI copy of `hooks.json` so event keys (`SessionStart`, `PreToolUse`, `PostToolUse`, etc.) sit directly at top level. This enables `agy plugin install` to process all 7 hook categories natively from inside the single plugin bundle without requiring external root copies.

## 6.4.5

### Fixed
- **Global `hooks.json` copy for Antigravity CLI & IDE**: `asc global` now copies master `hooks.json` directly to global root hook locations (`~/.gemini/antigravity-cli/hooks.json`, `~/.gemini/config/hooks.json`, `~/.gemini/hooks.json`). This ensures Antigravity CLI on Linux/WSL detects user hooks natively when running outside of local `.agents` workspace directories.

## 6.4.4

### Fixed
- **Antigravity CLI Binary Resolution (`findAgyBinaryPath`)**: Fixed silent `spawn agy ENOENT` failure during `asc global` when `agy` binary is not in default Node.js subprocess `PATH`. Automatically resolves `%LOCALAPPDATA%\agy\bin\agy.exe` (Windows) and `~/.local/share/agy/bin/agy` (Linux/WSL) to execute `agy plugin install` successfully and register components into `agy plugin list`.

## 6.4.3

### Fixed
- **Antigravity CLI automatic plugin registration**: `asc global --antigravity` now automatically executes `agy plugin install` to register the plugin in Antigravity CLI's active plugin registry on Linux/WSL/Windows.
- **Antigravity CLI path resolution**: Updated master `hooks.json` require() fallback chain (`g3`) to include `~/.gemini/antigravity-cli/plugins/agentic-senior-core/hooks/` so hooks resolve properly across external workspaces.

## 6.4.2

### Fixed
- **Antigravity CLI hooks not firing (WSL/Linux)**: Two root causes identified and fixed:
  1. **`plugin.json` schema rejection**: CLI enforces `additionalProperties: false` — only `name`, `description`, `$schema` are valid. Our manifest had 6 extra fields (`version`, `contextFileName`, `rules`, `commands`, `skills`, `hooks`) causing silent plugin rejection. Fix: `asc global --antigravity` now writes a minimal CLI-compatible manifest to the CLI plugin path while keeping the full one for IDE.
  2. **`hooks.json` format mismatch**: CLI uses named-hook keys (`{ "hook-name": { "PreToolUse": [...] } }`), not the IDE wrapper format (`{ "hooks": { "PreToolUse": [...] } }`). Fix: `asc global --antigravity` now converts hooks.json to CLI format during install, including patching the `require()` fallback chain to include `~/.gemini/antigravity-cli/plugins/` path.

## 6.4.1

### Fixed
- **SOURCE_EXTENSIONS single source of truth**: Git pre-commit runner script now imports the extension list from `hooks/constants.cjs` at generation time instead of hardcoding a duplicate. Regenerating the hook after changing `constants.cjs` propagates updates automatically.
- **README documentation**: Added Git Pre-Commit Hook section documenting auto-install via `asc adapter`, standalone `asc install-git-hook` command, and Antigravity IDE hooks known limitation.

### Added
- **Integration tests for git pre-commit hook**: 3 end-to-end tests creating real git repos with staged files — verifies duplicate blocking (exit 1 with `[ASC Dedup]` message), clean commit pass-through (exit 0), and silent ESLint skip when no config exists. Tests skip gracefully if `jscpd` is unavailable.

## 6.4.0

### Added
- **Native Git Pre-Commit Hook (`asc install-git-hook`)**: Layer 3 deterministic defense for non-hook hosts (Cursor, Windsurf, Copilot, Antigravity chat, etc.). Runs via Git's native hook system, supporting `.husky/` and standard `.git/hooks/`.
- **Automatic Git Hook Integration in CLI**: `asc global --all` automatically configures global Git pre-commit hooks via `git config --global core.hooksPath`. `asc adapter` automatically installs pre-commit hooks into the target repository.
- **Configurable Agent Hook Thresholds**: `NEW_FILE_LINE_THRESHOLD` and `LOC_DELTA_THRESHOLD` are now overridable in `.asc/dedup-config.json`.
- **Hardened Transcript Parsing**: `extractToolCallFromTranscript()` now parses JSON Lines line-by-line with graceful recovery and `ASC_DEBUG=1` diagnostic logging.
- **ESLint TS Auto-Fix Step**: Git pre-commit runner automatically executes `eslint --fix` on staged JS/TS files in projects with TypeScript + ESLint configurations before performing duplicate scanning.
- **Arrow Shorthand Void-Expression Rule**: Added strict rule against returning void expressions from arrow function shorthands to prevent `@typescript-eslint/no-confusing-void-expression` lint breaks.

### Changed
- CLI `files` list in `package.json` simplified to include `lib/` directory, ensuring all current and future CLI commands are packed into NPM releases cleanly.

## 6.3.0

### Added
- **PreCompact constraint pinning hook**: Reinjects critical security constraints verbatim before context compaction, preventing governance decay. Based on arXiv:2606.22528 Constraint Pinning pattern. Registered as `PreCompact` event in `hooks.json`.
- **Security digest in ladder pulse**: Security constraints (negation-type, most vulnerable to context rot per arXiv:2604.20911) now reinject alongside decision ladder every 3 invocations for hosts without PreCompact support.
- **Polyglot security patterns**: `known-security-patterns.json` expanded from JS-only to Python (`eval`, `subprocess shell=True`, `pickle.loads`, `yaml.load`), Go (SQL/exec interpolation), Rust (`unsafe` without safety comment), and universal patterns (AWS keys, private keys, hardcoded credentials). Language-aware filtering in `checkSecurityPatterns()` prevents cross-language false positives.
- **Polyglot dependency gate**: `pre-tool-dependency-gate.js` now detects `pip`/`uv`/`poetry`/`cargo`/`go get`/`gem`/`bundle` install commands and watches `requirements.txt`/`pyproject.toml`/`go.mod`/`Cargo.toml`/`Gemfile` edits alongside `package.json`.
- **OWASP Agentic Top 10 (ASI01-ASI10)**: `asc-audit` skill now includes Agentic Risk Scope section for auditing AI agent systems, MCP servers, and plugins. Self-referential threat acknowledged: ASC's own state files are potential ASI06 targets.
- **Skill trigger casual coverage**: Added natural-language trigger phrases to 5 skills (`asc-reference`, `asc-audit`, `asc-dedup`, `asc-bootstrap`, `asc`) for better triggering by non-technical users.
- **Keyword-to-command mapping in rules**: `## Workflow` section now includes explicit trigger phrases per command, addressing Vercel eval finding that skills without reinforcement have 53% baseline invocation rate.

### Changed
- **OWASP citations updated**: ASVS v4 → v5.0, Top 10 → 2025 edition across `architecture.md` and `asc-audit/SKILL.md`.
- **RECAST citation corrected**: Removed from `architecture.md` (paper is about training data synthesis, not inference-time instruction density). Replaced with OctoBench (arXiv:2601.10343, ACL 2026) which directly measures scaffold-rule compliance gaps.

### Grounding
- Governance Decay / Constraint Pinning (arXiv:2606.22528, June 2026)
- Security-Recall Divergence (arXiv:2604.20911, April 2026)
- OctoBench (arXiv:2601.10343, ACL 2026)
- OWASP Top 10 for Agentic Applications v2.01 (June 2026)
- Vercel AGENTS.md vs Skills eval (February 2026)

## 5.8.8 – 6.2.4 (Summary)

Versions 5.8.8 through 6.2.4 were released between late 2025 and August 2026. Detailed per-version changelog entries were not maintained during this period. Key changes reconstructed from git history:

- **5.8.8–5.8.12**: Cross-platform fixes (WSL NTFS-ext4 `fs.cp` failure, `copyDirRecursive`, cleanup of destructive OLD_PATHS removal).
- **5.8.13–5.8.20**: Hook system maturation (terminal install command interception, dual-mode exit code 2 blocking for Antigravity IDE, cross-platform path fallback for `hooks.json`).
- **5.8.21–5.8.26**: Rules consolidation to single source of truth, `ascx` wrapper enforcement, English identifier rule, linter/security regex enforcement, CI scaffolding, drift nudging.
- **6.0.0–6.2.0**: Major: duplicate-code detection (jscpd gate), UI slop gate, dual-track adaptive preferences (TRACE compiler), plugin.json configuration.
- **6.2.1–6.2.4**: Codex plugin manifest, marketplace catalog, Antigravity plugin bundle isolation, `config.toml` auto-registration.

## 5.8.7

### Fixed
- **Double Rules in Antigravity IDE**: Prevented `asc global` from injecting rules into `~/.gemini/GEMINI.md`. Since the plugin is now correctly installed in `config/plugins/agentic-senior-core/`, Antigravity IDE natively auto-loads the `rules/agentic-senior-core.md` from inside the plugin bundle. Injecting into `GEMINI.md` caused the rules to be loaded twice, doubling the context token usage from 1,250 to 2,500. `asc global` will now clean up the old injected rules from `GEMINI.md` if they exist.

## 5.8.6

### Fixed
- **Reverted Antigravity IDE plugin path to `config/plugins`**: The IDE's official path for user-installed plugins is indeed `~/.gemini/config/plugins/<name>/`. The `antigravity-ide/plugins/` path is exclusively for Google's bundled first-party plugins (like SecureCoder). The installation script has been corrected to use `config/plugins/` again.
- Auto-cleanup of the mistaken `antigravity-ide/plugins/agentic-senior-core` path from v5.8.4.

## 5.8.5

### Fixed
- **Skills not appearing in Antigravity IDE mentions**: Added standard YAML frontmatter (`name`, `description`) to all `SKILL.md` files. Without this frontmatter, Antigravity IDE cannot discover and register the skills for slash commands (e.g. `/asc-refactor`).

## 5.8.4

### Changed (Reverted in 5.8.6)
- **Antigravity IDE plugin path**: Temporarily moved to `~/.gemini/antigravity-ide/plugins/<name>/` based on SecureCoder's location, but this is incorrect for user plugins. Reverted in 5.8.6.

## 5.8.3

### Fixed
- **Antigravity IDE global skills not loading**: `asc global --antigravity` was writing the plugin bundle to `~/.gemini/config/plugins/agentic-senior-core/` — a path that Antigravity IDE does not scan. Plugin bundle now installs to `~/.gemini/antigravity-ide/plugins/agentic-senior-core/`, the actual plugin directory used by Antigravity IDE (confirmed by inspecting the SecureCoder plugin installed by Google at the same location).
- **Antigravity IDE global rules**: rules now also append to `~/.gemini/GEMINI.md` (guarded — appends if you have existing content, replaces the ASC section on re-runs).
- Old paths (`~/.gemini/config/plugins/agentic-senior-core/`, `~/.gemini/config/skills/asc*`) are automatically cleaned up on re-install.
- Added WSL / dual-environment note to README (install separately in each terminal if using both Windows and WSL).

## 5.8.2

### Changed
- Refined the `## Workflow` section in `AGENTS.md` to properly include `/asc-refactor` as a high-level classification gate.
- Fixed the phase descriptions to accurately reflect the design (e.g. `define/spec gate` for new projects, rather than generic research/plan).
- Integrated the `/asc-reference` suggestion into a cleaner bulleted list.

## 5.8.1

### Changed
- Added a soft-suggestion `## Workflow` section to `AGENTS.md` (and all adapter variants) to explicitly offer `/asc-new-project` or `/asc-add-feature` workflows when starting a project or adding a non-trivial feature. This ensures the agent knows these gates exist and can suggest them to the user without enforcing a hard block on trivial edits.

## 5.8.0

### Added
- **Workflow skills**: `/asc-new-project` (greenfield: Define → Spec → Implement → Validate), `/asc-add-feature` (brownfield: Research → Plan → Implement). Both use explicit phase gates with human approval checkpoints.
- **Workflow gate enforcement**: PostToolUse hook checks `workflow-gate.json` state — nudges the agent if source/config files are edited during research or plan phases. 4-hour staleness auto-clear for abandoned sessions. Enforcement is advisory (nudges, not hard blocks); bypasses are logged to the debt ledger.
- **Refactor upgrade**: `/asc-refactor` now includes YAGNI scan as a pre-step and complexity classification gate (low-level → proceed, high-level → stop for approval). Grounded in empirical evidence (arXiv, 15k+ instance study on agent refactoring patterns).
- Commands: `asc-new-project.md`, `asc-new-project.toml`, `asc-add-feature.md`, `asc-add-feature.toml`
- Architecture docs: workflow gate enforcement, scaffolding-spec design decision, `post-edit-enforce.js` in file structure

### Changed
- `hooks/post-edit-enforce.js`: added `fs` import, `checkWorkflowGate` function, staleness handling. Gate check fires for all file types except `.md`.
- `skills/asc/SKILL.md` (both locations): enforcement section updated to include workflow gate checks and explicit "advisory, not hard blocks" language.
- `skills/asc-refactor/SKILL.md` (both locations): added YAGNI scan, classify-before-proceeding, known-limitation disclosure. Before Editing steps renumbered (3→5). All original content preserved.
- `commands/asc-help.md` and `.toml`: added new commands to listing.
- `README.md`: commands table, "Grounded In" table (added QRSPI/SDD).

### Grounding
- RPI & QRSPI (Dex Horthy/HumanLayer, Coding Agents Conference March 2026)
- Spec-Driven Development (GitHub Spec Kit)
- Agent refactoring patterns (arXiv empirical study, 15k+ instances)
- Agentic Engineering vs Vibe Coding (Wendell Adriel, Andrej Karpathy)

## 5.7.0

- `feat: add asc global command for user-level rules install`

## 5.6.0

- `chore: benchmark tasks and results`

## 5.5.0

- `feat: enforcement loop, debt ledger, benchmark runner, negative instruction audit`

## 5.4.0

- `feat: merge minimalism rules, evidence-based prompt optimization`

## 5.3.0

- `feat: expand to 23+ hosts, add uninstall command, adapter skill`

## 5.2.0

- `feat: Antigravity proper format, clean command, upgrade docs`

## 5.1.0

- `feat: universal plugin system with 16+ host support`

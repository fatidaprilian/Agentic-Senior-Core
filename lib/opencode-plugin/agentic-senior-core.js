// Native OpenCode Plugin for Agentic Senior Core
// Supports OpenCode V2 (setup) and legacy OpenCode / Kilo V1 (server)
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ASC_GUARDRAILS = `
# Agentic Senior Core Rules
- Write code like a staff engineer. Efficient, safe, maintainable.
- Before writing code: 1) Need built? 2) Codebase reuse? 3) Stdlib? 4) Dependency? 5) One function? 6) Minimum code.
- Parameterize all queries. Validate inputs at trust boundaries. Never commit secrets.
- Early returns over deep nesting. Delete code that carries no value.
- Long sessions: rewind failed paths instead of stacking corrections; pass a focus hint on compaction.
- Undo-first learning: after a user correction or repeated fix, save 1 project-specific rule via \`asc learn record --provisional --summary "..."\` and disclose \`[ASC Learned] "<rule>" (undo: asc learn undo <id>)\`.
- Open-ended ideas: run a brief pre-mortem and check simpler Ladder steps 1-2 before endorsing. Tier-2 tasks (>4 files or open design): 0-edit brief first and pause per vertical slice unless full-run is requested.
`;

const REDUNDANT_DEPS = new Set(['left-pad', 'is-odd', 'mkdirp', 'rimraf', 'node-fetch', 'underscore']);
const PIPE_TO_SHELL_RE = /\b(?:curl|wget)\b[^|\r\n]*\|\s*(?:sh|bash|zsh)\b|\b(?:iwr|Invoke-WebRequest|irm|Invoke-RestMethod)\b[^|\r\n]*\|\s*(?:iex|Invoke-Expression)\b/i;
const SECRET_PATTERNS = [
  /-----BEGIN\s+(?:RSA\s+|DSA\s+|EC\s+|OPENSSH\s+|PGP\s+)?PRIVATE\s+KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{22,}\b/,
  /\bnpm_[A-Za-z0-9_]{36}\b/,
  /\bxox[baprs]-[0-9]{10,}-[0-9]{10,}-[a-zA-Z0-9]{24,}\b/,
];
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const BOILERPLATE_RE = /\b(?:this (?:pr|pull request|commit) (?:introduces|aims to|enhances|streamlines)|comprehensive (?:update|refactor|improvements?)|seamlessly?|robust(?:ness)?|leverag(?:e|es|ing)|cutting-edge|game-chang(?:er|ing)|supercharg(?:e|ed|ing)|pivotal|delv(?:e|es|ing)|effortlessly?)\b/i;

function resolveAscConfigHome(env = process.env, platform = process.platform) {
  if (env && typeof env.ASC_CONFIG_HOME === 'string' && env.ASC_CONFIG_HOME.trim()) {
    return path.resolve(env.ASC_CONFIG_HOME.trim());
  }
  if (platform !== 'win32' && env && typeof env.XDG_CONFIG_HOME === 'string' && env.XDG_CONFIG_HOME.trim()) {
    const xdg = env.XDG_CONFIG_HOME.trim();
    if (path.posix.isAbsolute(xdg)) {
      return path.posix.join(xdg.replace(/\/+$/, ''), 'agentic-senior-core');
    }
  }
  return path.join(os.homedir(), '.config', 'agentic-senior-core');
}

function normalizeFsPath(p, platform = process.platform) {
  const forward = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '') || '/';
  const isWin = platform === 'win32' || /^[a-zA-Z]:\//.test(forward);
  return isWin ? forward.toLowerCase() : forward;
}

function normalizeRemoteUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) {
    u = u.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    const slashIdx = u.indexOf('/');
    const authHost = (slashIdx === -1 ? u : u.slice(0, slashIdx))
      .replace(/^[^@]+@/, '')
      .replace(/:\d+$/, '');
    const rest = slashIdx === -1 ? '' : u.slice(slashIdx);
    u = authHost + rest;
  } else {
    const scpMatch = u.match(/^(?:[^@/\s]+@)?([^:/\s\\]+):([^/\s\\].*)$/);
    if (scpMatch) u = `${scpMatch[1]}/${scpMatch[2]}`;
  }
  return u.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase().replace(/\.git$/i, '').replace(/\/+$/, '');
}

function resolveRepoHashChain(projectRoot) {
  const resolved = path.resolve(projectRoot || process.cwd());
  let dir = resolved;
  let commonDir = '';
  for (let depth = 0; depth < 15; depth++) {
    const dotGit = path.join(dir, '.git');
    if (fs.existsSync(dotGit)) {
      const st = fs.statSync(dotGit);
      if (st.isDirectory()) {
        commonDir = dotGit;
        break;
      }
      if (st.isFile()) {
        const m = fs.readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)$/im);
        if (m) {
          const rawGitDir = m[1].trim();
          const gitDir = path.isAbsolute(rawGitDir) ? path.resolve(rawGitDir) : path.resolve(dir, rawGitDir);
          const cdFile = path.join(gitDir, 'commondir');
          if (fs.existsSync(cdFile)) {
            const cdRaw = fs.readFileSync(cdFile, 'utf8').trim();
            commonDir = cdRaw ? (path.isAbsolute(cdRaw) ? path.resolve(cdRaw) : path.resolve(gitDir, cdRaw)) : gitDir;
          } else {
            commonDir = gitDir;
          }
          break;
        }
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  const hashes = [];
  if (commonDir) {
    const cfgPath = path.join(commonDir, 'config');
    if (fs.existsSync(cfgPath)) {
      const lines = fs.readFileSync(cfgPath, 'utf8').split(/\r?\n/);
      let inOrigin = false;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith('[')) {
          inOrigin = /^\[\s*remote\s+"origin"\s*\]$/i.test(line);
          continue;
        }
        if (inOrigin) {
          const urlMatch = line.match(/^url\s*=\s*(.+)$/i);
          if (urlMatch) {
            const remote = normalizeRemoteUrl(urlMatch[1]);
            if (remote) {
              hashes.push(crypto.createHash('sha256').update(`remote:${remote}`).digest('hex').slice(0, 16));
              break;
            }
          }
        }
      }
    }
    const normCommon = normalizeFsPath(path.resolve(commonDir));
    hashes.push(crypto.createHash('sha256').update(`git:${normCommon}`).digest('hex').slice(0, 16));
  }

  const normalized = normalizeFsPath(resolved);
  hashes.push(crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16));
  return hashes;
}

function resolveRepoHash(projectRoot) {
  return resolveRepoHashChain(projectRoot)[0];
}

function resolveProjectDirWithFallback(cfgHome, projectRoot) {
  const hashes = resolveRepoHashChain(projectRoot);
  for (let i = 0; i < hashes.length; i++) {
    const candidate = path.join(cfgHome, 'projects', hashes[i]);
    if (fs.existsSync(candidate)) return candidate;
  }
  return path.join(cfgHome, 'projects', hashes[0]);
}

function isProvisionalExpired(rule, nowMs = Date.now()) {
  if (!rule || rule.provisional !== true || !rule.expiresAt) return false;
  if (typeof rule.matchCount === 'number' && rule.matchCount > 0) return false;
  const expMs = Date.parse(rule.expiresAt);
  return !Number.isNaN(expMs) && expMs <= nowMs;
}

function readJsonRules(filePath, nowMs = Date.now()) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && Array.isArray(parsed.rules)
      ? parsed.rules.filter((r) => r && !isProvisionalExpired(r, nowMs))
      : [];
  } catch (err) {
    return [];
  }
}

const PROTECTED_SECURITY_RULES = new Set(['shell-pipe-to-shell', 'pre-write-secret']);
const MAX_FROZEN_PREFS_CHARS = 900;

function isTempWorkspace(projectPath) {
  if (!projectPath || typeof projectPath !== 'string') return false;
  const norm = projectPath.trim().replace(/\\/g, '/').toLowerCase();
  const sysTmp = os.tmpdir().replace(/\\/g, '/').toLowerCase();
  return norm.startsWith('/tmp/') || norm === '/tmp' || norm.startsWith('/var/tmp/')
    || norm.startsWith('/private/tmp/') || norm.includes('/appdata/local/temp/')
    || (sysTmp && (norm === sysTmp || norm.startsWith(sysTmp + '/')));
}

function canPersistOpenCodeEvidence(projectRoot) {
  if (!projectRoot) return false;
  const envMode = String(process.env.ASC_LEARN_MODE || '').trim().toLowerCase();
  if (envMode === 'off' || envMode === 'ephemeral') return false;
  const hasExplicitCfgHome = Boolean(process.env.ASC_CONFIG_HOME && process.env.ASC_CONFIG_HOME.trim());
  if (!hasExplicitCfgHome && process.env.NODE_TEST_CONTEXT) return false;
  return hasExplicitCfgHome || !isTempWorkspace(projectRoot);
}

function loadOpenCodeLearningState(projectDir) {
  try {
    const statePath = path.join(projectDir, 'learning-state.json');
    if (!fs.existsSync(statePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function appendOpenCodeEvidence(projectRoot, event) {
  if (!canPersistOpenCodeEvidence(projectRoot)) return;
  try {
    const cfgHome = resolveAscConfigHome();
    const projectDir = resolveProjectDirWithFallback(cfgHome, projectRoot);
    const state = loadOpenCodeLearningState(projectDir);
    if (state.enabled === false) return;
    const evPath = path.join(projectDir, 'evidence.jsonl');
    fs.mkdirSync(path.dirname(evPath), { recursive: true });
    const payload = Object.assign({ ts: new Date().toISOString(), host: 'opencode' }, event);
    fs.appendFileSync(evPath, JSON.stringify(payload) + '\n', 'utf8');
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write(`[asc-opencode] evidence write failed: ${err.message}\n`);
    }
  }
}

const AUDIT_WATERMARK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function readAuditWatermarkLine(projectRoot, lState) {
  const wm = lState && lState.auditWatermark;
  if (!projectRoot || !wm || !wm.commitSha) return '';
  const wmMs = Date.parse(wm.ts || '');
  if (!wmMs || Number.isNaN(wmMs) || (Date.now() - wmMs > AUDIT_WATERMARK_TTL_MS)) return '';
  if (wm.blockingCount > 0 && wm.verdict !== 'CLEAN / APPROVE') return '';
  try {
    const headSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: projectRoot,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    }).toString('utf8').trim();
    if (!headSha || headSha !== wm.commitSha) return '';
    return `[ASC Audit Watermark] Commit ${wm.commitSha} already passed review (${wm.verdict} on ${wm.ts.slice(0, 10)}). If re-auditing the same scope without new features, enter Pass-2 Scope Freeze (verify regressions and concrete Critical/High proofs only; emit VERDICT: CLEAN / APPROVE when 0 blockers remain).`;
  } catch (_) {
    return '';
  }
}

function readCachedCodebaseSummary(projectRoot) {
  try {
    const cfgHome = resolveAscConfigHome();
    const projectDir = resolveProjectDirWithFallback(cfgHome, projectRoot);
    const parts = [];
    let languages = [];

    const cachePath = path.join(projectDir, 'codebase-profile.json');
    if (fs.existsSync(cachePath)) {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (Array.isArray(parsed.languages)) languages = parsed.languages.map((l) => String(l).toLowerCase());
      if (typeof parsed.formatted === 'string' && parsed.formatted) parts.push(parsed.formatted);
    }

    const globalRules = readJsonRules(path.join(cfgHome, 'adaptive_preferences.json')).filter((r) => {
      if (!r || r.contextFree === false) return false;
      if (!Array.isArray(r.stackTags) || r.stackTags.length === 0 || languages.length === 0) return true;
      const tags = r.stackTags.flatMap((t) => String(t).toLowerCase().split(/[,\s]+/)).filter(Boolean);
      return tags.some((t) => languages.includes(t));
    }).map((r) => Object.assign({}, r, { _scope: 'global' }));
    const projectRules = readJsonRules(path.join(projectDir, 'adaptive_preferences.json'))
      .map((r) => Object.assign({}, r, { _scope: 'project' }));

    const merged = new Map();
    globalRules.concat(projectRules).forEach((r) => {
      if (r && (r.pattern || r.reason)) {
        merged.set(String(r.pattern || r.reason).trim().toLowerCase(), r);
      }
    });
    const combined = Array.from(merged.values()).sort((a, b) => {
      const scopeDiff = (b._scope === 'project' ? 1 : 0) - (a._scope === 'project' ? 1 : 0);
      if (scopeDiff !== 0) return scopeDiff;
      const reinDiff = (typeof b.reinforcedCount === 'number' ? b.reinforcedCount : 1)
        - (typeof a.reinforcedCount === 'number' ? a.reinforcedCount : 1);
      if (reinDiff !== 0) return reinDiff;
      const aMs = Date.parse(a.lastReinforcedAt || a.createdAt || '') || 0;
      const bMs = Date.parse(b.lastReinforcedAt || b.createdAt || '') || 0;
      return bMs - aMs;
    });
    if (combined.length > 0) {
      let block = '[ASC Active Preferences]';
      for (let i = 0; i < combined.length; i++) {
        const nextLine = `- ${combined[i].reason || combined[i].pattern}`;
        if ((block.length + 1 + nextLine.length) > MAX_FROZEN_PREFS_CHARS) break;
        block += `\n${nextLine}`;
      }
      if (block !== '[ASC Active Preferences]') parts.push(block);
    }

    const lState = loadOpenCodeLearningState(projectDir);
    const watermarkLine = readAuditWatermarkLine(projectRoot, lState);
    if (watermarkLine) {
      parts.push(watermarkLine);
    }
    if (typeof lState.pendingNudge === 'string' && lState.pendingNudge) {
      parts.push(lState.pendingNudge);
    }

    return parts.join('\n\n');
  } catch (_) {
    return '';
  }
}

function resolveOpenCodeRuleDecision(workspaceRoot, ruleId, reason, target = '') {
  const isProtected = PROTECTED_SECURITY_RULES.has(ruleId);
  let mode = 'block';
  if (workspaceRoot) {
    const cfgHome = resolveAscConfigHome();
    const projectDir = resolveProjectDirWithFallback(cfgHome, workspaceRoot);
    const state = loadOpenCodeLearningState(projectDir);
    const shadows = new Set(Array.isArray(state.shadowRules) ? state.shadowRules : []);
    const disabled = new Set(Array.isArray(state.disabledRules) ? state.disabledRules : []);
    const demoted = new Set(Array.isArray(state.autoDemotedRules) ? state.autoDemotedRules : []);
    if (shadows.has(ruleId)) mode = 'shadow';
    else if (!isProtected && disabled.has(ruleId)) mode = 'disabled';
    else if (!isProtected && demoted.has(ruleId)) mode = 'advisory';

    appendOpenCodeEvidence(workspaceRoot, {
      kind: 'hook_hit',
      rule: ruleId,
      severity: mode === 'shadow' ? 'shadow' : 'block',
      action: mode === 'shadow' ? 'shadow' : (mode === 'advisory' ? 'advisory' : 'deny'),
      target: target ? path.basename(String(target)).slice(0, 120) : '',
    });
  }
  return mode === 'block' ? reason : null;
}

/**
 * Inspects OpenCode tool calls before execution and returns a concise blocking message or null.
 * @param {string} toolName OpenCode tool identifier.
 * @param {Object} args Tool arguments object.
 * @param {string} [workspaceRoot] Active workspace directory for evidence & auto-demotion lookup.
 * @returns {string|null} Rejection reason when blocked, otherwise null.
 */
export function inspectBeforeToolExecute(toolName, args = {}, workspaceRoot = '') {
  const name = String(toolName || '').toLowerCase();
  const safeArgs = args && typeof args === 'object' ? args : {};

  if (name === 'skill') {
    const cleanSkill = String(safeArgs.skill || safeArgs.name || '').trim().replace(/^\/+/, '').toLowerCase();
    if (/^[a-z0-9][a-z0-9:_-]{0,63}$/.test(cleanSkill) && workspaceRoot) {
      appendOpenCodeEvidence(workspaceRoot, {
        kind: 'skill_invocation',
        skill: cleanSkill,
        source: 'tool',
      });
    }
    return null;
  }

  if (['read', 'read_file', 'view', 'view_file', 'file_read'].includes(name)) {
    const targetPath = String(safeArgs.file_path || safeArgs.filePath || safeArgs.path || '');
    const m = targetPath.match(/(?:^|[\\/])skills[\\/]([a-z0-9-]+)[\\/]SKILL\.md$/i);
    if (m && m[1] && workspaceRoot) {
      appendOpenCodeEvidence(workspaceRoot, {
        kind: 'skill_invocation',
        skill: m[1].toLowerCase(),
        source: 'read_file',
      });
    }
    return null;
  }

  if (['bash', 'shell', 'terminal', 'run_command'].includes(name)) {
    const cmd = String(safeArgs.command || safeArgs.cmd || '');
    if (PIPE_TO_SHELL_RE.test(cmd)) {
      return resolveOpenCodeRuleDecision(
        workspaceRoot,
        'shell-pipe-to-shell',
        '[ASC Hard-Block] Pipe-to-shell remote execution blocked. Download and verify scripts before executing.'
      );
    }
    const depMatch = cmd.match(/\b(?:npm|yarn|pnpm|bun)\s+(?:install|i|add)\s+([^\r\n;&|]+)/i);
    if (depMatch) {
      const pkgs = depMatch[1].split(/\s+/).filter((t) => t && !t.startsWith('-'));
      const hit = pkgs.find((p) => REDUNDANT_DEPS.has(p.replace(/@[^/]+$/, '')));
      if (hit) {
        return resolveOpenCodeRuleDecision(
          workspaceRoot,
          'dep-duplicate-block',
          `[ASC Hard-Block] Dependency '${hit}' duplicates stdlib/native platform features.`,
          hit
        );
      }
    }
    const msgMatch = cmd.match(/\bgit\s+commit\b[^;\r\n]*?(?:-m|--message)(?:\s+|=)["']([^"']+)["']/i);
    if (msgMatch) {
      const subject = msgMatch[1].split(/\r?\n/)[0].trim();
      if (EMOJI_RE.test(subject)) {
        return resolveOpenCodeRuleDecision(
          workspaceRoot,
          'writing-gate-emoji',
          '[ASC Writing Gate] Emojis are disallowed in commit subjects. Rewrite in plain human prose.'
        );
      }
      if (subject.length > 72) {
        return resolveOpenCodeRuleDecision(
          workspaceRoot,
          'writing-gate-length',
          `[ASC Writing Gate] Commit subject exceeds 72 characters (${subject.length}).`
        );
      }
      if (BOILERPLATE_RE.test(msgMatch[1])) {
        return resolveOpenCodeRuleDecision(
          workspaceRoot,
          'writing-gate-boilerplate',
          '[ASC Writing Gate] Detected AI boilerplate in commit message. State what changed and why directly.'
        );
      }
    }
    return null;
  }

  if (['write', 'edit', 'multiedit', 'patch'].includes(name)) {
    const filePath = String(safeArgs.filePath || safeArgs.file_path || safeArgs.path || '');
    const content = String(safeArgs.content || safeArgs.newString || safeArgs.new_string || '');
    const isTestFile = /(?:\.test\.|\.spec\.|_test\.|__tests__[\/\\]|tests?[\/\\])/i.test(filePath);
    if (!isTestFile) {
      for (const pattern of SECRET_PATTERNS) {
        if (pattern.test(content)) {
          return resolveOpenCodeRuleDecision(
            workspaceRoot,
            'pre-write-secret',
            '[ASC Hard-Block] Hardcoded secret or private key detected before file write. Inject via environment variable instead.',
            filePath
          );
        }
      }
    }
  }

  return null;
}

const OC_SHELL_TOOLS = new Set(['bash', 'shell', 'terminal', 'run_command']);
const OC_SHELL_OPERATOR_RE = /(?:[|&;<>`]|[\r\n]|\$\()/;
const OC_ENV_PREFIX_RE = /^[A-Za-z_][A-Za-z0-9_]*=\S/;
const OC_WRAPPABLE_RE = /^(?:git\s+(?:status|diff)|npm\s+(?:test|run\s+build|install|i|ci)|yarn(?:\s+install)?|pnpm\s+(?:install|i)|rg|tsc|npx\s+tsc|pytest|(?:python|python3|py)\s+-m\s+pytest|go\s+test|cargo\s+test|curl|node\s+(?!-e\b|--eval\b)\S+)(?:\s|$)/;

function isAscxAvailableInPath(env = process.env) {
  const rawPath = env && (env.PATH || env.Path || '');
  if (!rawPath || typeof rawPath !== 'string') return true;
  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  const candidates = process.platform === 'win32'
    ? ['ascx.cmd', 'ascx.exe', 'ascx.ps1', 'ascx']
    : ['ascx'];
  for (let i = 0; i < dirs.length; i++) {
    for (let j = 0; j < candidates.length; j++) {
      try {
        if (fs.existsSync(path.join(dirs[i], candidates[j]))) return true;
      } catch (_) {}
    }
  }
  return false;
}

function resolveOpenCodeBudgetPhase(workspaceRoot = '', env = process.env) {
  let phase = String((env && env.ASCX_BUDGET_PHASE) || '').toLowerCase();
  if (['short', 'medium', 'long'].includes(phase)) return phase;
  phase = 'medium';
  if (workspaceRoot) {
    const state = loadOpenCodeLearningState(resolveProjectDirWithFallback(resolveAscConfigHome(env), workspaceRoot));
    if (state.compacted === true) phase = 'long';
  }
  return phase;
}

function computeRewrittenShellCommand(rawCommand, workspaceRoot = '', env = process.env) {
  if (env && (env.ASC_AUTO_WRAP === '0' || env.ASC_CACHE_SAFE === '1')) return null;
  if (!isAscxAvailableInPath(env)) return null;
  if (typeof rawCommand !== 'string') return null;
  const trimmed = rawCommand.trim();
  if (!trimmed || /^ascx(?:\s|$)/i.test(trimmed)) return null;
  if (OC_SHELL_OPERATOR_RE.test(trimmed) || OC_ENV_PREFIX_RE.test(trimmed) || !OC_WRAPPABLE_RE.test(trimmed)) {
    return null;
  }
  if (/^curl\b/i.test(trimmed) && /(?:^|\s)(?:-o|-O|--output(?:=|\s|$))/.test(trimmed)) {
    return null;
  }

  const phase = resolveOpenCodeBudgetPhase(workspaceRoot, env);
  if (phase === 'short') return null;

  return `ascx ${trimmed}`;
}

/**
 * Rewrites safe wrappable shell commands to ascx after inspectBeforeToolExecute passes.
 * Returns true when args were mutated in-place.
 */
export function rewriteBeforeToolExecute(toolName, args = {}, workspaceRoot = '', env = process.env) {
  if (!OC_SHELL_TOOLS.has(String(toolName || '').toLowerCase())) return false;
  if (!args || typeof args !== 'object') return false;

  const cmdKey = typeof args.command === 'string' ? 'command' : (typeof args.cmd === 'string' ? 'cmd' : '');
  if (!cmdKey) return false;

  const rewritten = computeRewrittenShellCommand(args[cmdKey], workspaceRoot, env);
  if (!rewritten) return false;

  args[cmdKey] = rewritten;
  return true;
}

const COMPACTION_PIN =
  '## Agentic Senior Core (Persisted Context)\n' +
  '[ASC SESSION LEDGER: factual state only, never raw stdout]\n' +
  '- Maintain strict security guardrails and non-breaking API contracts.\n' +
  '- Prefer clean minimal logic over premature abstractions.';

function buildOpenCodeCompactionBlock(workspaceRoot) {
  const lines = [COMPACTION_PIN];
  if (!workspaceRoot) return COMPACTION_PIN;
  try {
    const out = execFileSync('git', ['status', '--porcelain', '-uall'], {
      cwd: workspaceRoot,
      timeout: 1500,
      encoding: 'utf8',
    });
    const changed = String(out || '')
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(0, 15)
      .map((l) => l.slice(0, 2) + ' ' + l.slice(3).replace(/^"(.*)"$/, '$1').replace(/[\u0000-\u001F\u007F]/g, '').replace(/\\/g, '/').slice(0, 90))
      .filter(Boolean);
    if (changed.length > 0) {
      lines.push('Modified paths: ' + changed.join(', '));
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write(`[asc-opencode] git status failed: ${err.message}\n`);
    }
  }

  try {
    const projDir = resolveProjectDirWithFallback(resolveAscConfigHome(), workspaceRoot);
    const teeDir = path.join(projDir, 'tee');
    if (fs.existsSync(teeDir)) {
      const teeRefs = fs.readdirSync(teeDir)
        .map((n) => n.match(/-([a-f0-9]{12})\.log$/i))
        .filter(Boolean)
        .slice(0, 5)
        .map((m) => 'ascx inspect ' + m[1].toLowerCase());
      if (teeRefs.length > 0) {
        lines.push('Raw tee slices: ' + teeRefs.join(' | '));
      }
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write(`[asc-opencode] tee scan failed: ${err.message}\n`);
    }
  }
  return lines.join('\n');
}

const GIT_COMMIT_PUSH_RE = /\bgit\b(?:\s+-(?:[Cc]\s+\S+|-\S+(?:\s+\S+)?))*\s+(?:commit|push|commit-tree)\b/i;

function injectSystemContext(systemList, payloadText, marker = 'Agentic Senior Core') {
  if (!Array.isArray(systemList)) return;
  const hasMarker = systemList.some((item) =>
    (typeof item === 'string' && item.includes(marker)) ||
    (item && typeof item === 'object' && item.text && item.text.includes(marker))
  );
  if (hasMarker) return;
  systemList.push({ type: 'text', text: payloadText });
}

export function detectOpenCodeCorrectionIntent(promptText) {
  const raw = String(promptText || '').trim();
  if (!raw || raw.endsWith('?')) return null;

  const head = raw.slice(0, 400);
  const sentences = head.split(/(?:[\r\n!]+|\.(?=\s|$))/);
  const prefixRe = /^(?:(?:no|nope|wrong|wait|actually|hey|remember|note|please|from\s+now\s+on|going\s+forward|in\s+this\s+(?:repo|project|codebase)|for\s+this\s+(?:repo|project|codebase)|salah|bukan(?:\s+(?:gitu|begitu))?|eh|hei|tunggu|ingat|catatan|tolong|mulai\s+sekarang|ke\s+depannya|(?:di|untuk)\s+(?:project|proyek|repo|codebase)\s+ini)(?:\s+(?:to|that|yang|ini))?[\s,:\-]+)/i;
  const enRe = /^((?:never|always|do not|don't|stop|avoid)\s+(?:use|using|add|adding|create|creating|write|writing|put|generate|hardcode|return|leave|modify|call|import|export|format|log|run|commit|prefer)\s+[^?\r\n]{4,140})$/i;
  const idRe = /^((?:jangan(?:\s+pernah)?|selalu|harusnya|seharusnya|wajib|stop|(?:ga|gak|ngga|nggak)\s+(?:boleh|usah))\s+(?:pakai|pake|gunakan|buat|bikin|tulis|tambah|hardcode|taruh|ubah|panggil|simpan|jalankan|cetak|return|import|export|log)\s+[^?\r\n]{4,140})$/i;

  function testCandidate(text) {
    let cur = String(text || '').trim().replace(/[,.\s]+$/, '');
    if (!cur || cur.includes('?')) return null;
    for (let strip = 0; strip < 3; strip++) {
      const m = cur.match(enRe) || cur.match(idRe);
      if (m && m[1]) {
        const cleaned = m[1].replace(/[\u0000-\u001F\u007F]/g, '').replace(/[,.\s]+$/, '').trim().slice(0, 160);
        if (cleaned.length >= 12) return cleaned;
      }
      const next = cur.replace(prefixRe, '').trim();
      if (next === cur) break;
      cur = next;
    }
    return null;
  }

  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i].trim();
    if (!sentence || sentence.includes('?')) continue;
    const direct = testCandidate(sentence);
    if (direct) return direct;
    const parts = sentence.split(/,\s+/);
    if (parts.length > 1) {
      for (let j = 0; j < parts.length; j++) {
        const sub = testCandidate(parts[j]);
        if (sub) return sub;
      }
    }
  }
  return null;
}

export function stageOpenCodeCorrectionCandidate(projectRoot, summary) {
  const cleanSummary = String(summary || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 160);
  if (!cleanSummary || !canPersistOpenCodeEvidence(projectRoot)) return { staged: false };
  try {
    const cfgHome = resolveAscConfigHome();
    const projectDir = resolveProjectDirWithFallback(cfgHome, projectRoot);
    const state = loadOpenCodeLearningState(projectDir);
    if (state.enabled === false) return { staged: false };
    const existingPrefs = readJsonRules(path.join(projectDir, 'adaptive_preferences.json'));
    const normSummary = cleanSummary.toLowerCase();
    const pattern = normSummary.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160);
    if (!pattern) return { staged: false };
    const alreadyCodified = existingPrefs.some((r) =>
      String(r.pattern || '').trim().toLowerCase() === pattern
      || String(r.reason || '').trim().toLowerCase() === normSummary
    );
    if (alreadyCodified) return { staged: false, reason: 'already_codified' };

    const candPath = path.join(projectDir, 'pending-candidates.json');
    let store = { version: '1.0.0', candidates: [] };
    if (fs.existsSync(candPath)) {
      const parsed = JSON.parse(fs.readFileSync(candPath, 'utf8'));
      if (parsed && Array.isArray(parsed.candidates)) store = parsed;
    }
    const nowIso = new Date().toISOString();
    const existing = store.candidates.find((c) => c && c.status === 'pending' && String(c.pattern || '').toLowerCase() === pattern);
    if (existing) {
      existing.evidenceCount = (typeof existing.evidenceCount === 'number' ? existing.evidenceCount : 1) + 1;
      existing.updatedAt = nowIso;
    } else {
      store.candidates.push({
        id: 'cand_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        pattern,
        summary: cleanSummary,
        ruleType: 'taste',
        contextFree: true,
        leakReasons: [],
        stackTags: [],
        source: 'chat-opencode',
        evidenceCount: 1,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      if (store.candidates.length > 50) store.candidates = store.candidates.slice(-50);
    }
    fs.mkdirSync(path.dirname(candPath), { recursive: true });
    fs.writeFileSync(candPath, JSON.stringify(store, null, 2), 'utf8');
    return { staged: true, pattern, summary: cleanSummary, deduped: Boolean(existing) };
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write(`[asc-opencode] candidate staging failed: ${err.message}\n`);
    }
    return { staged: false };
  }
}

function isAscCliInPath(env = process.env) {
  const rawPath = env && (env.PATH || env.Path || '');
  if (!rawPath || typeof rawPath !== 'string') return false;
  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  const candidates = process.platform === 'win32'
    ? ['asc.cmd', 'asc.exe', 'asc.ps1', 'asc']
    : ['asc'];
  for (let i = 0; i < dirs.length; i++) {
    for (let j = 0; j < candidates.length; j++) {
      try {
        if (fs.existsSync(path.join(dirs[i], candidates[j]))) return true;
      } catch (err) {
        if (process.env.ASC_DEBUG === '1') {
          process.stderr.write(`[asc-opencode] path probe failed: ${err.message}\n`);
        }
      }
    }
  }
  return false;
}

function extractLatestUserMessageText(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || typeof msg !== 'object') continue;
    const role = String(msg.role || msg.info?.role || '').toLowerCase();
    if (role !== 'user') continue;
    if (typeof msg.content === 'string') return msg.content;
    if (Array.isArray(msg.content)) {
      const txt = msg.content.filter((p) => p && typeof p.text === 'string').map((p) => p.text).join('\n');
      if (txt) return txt;
    }
    if (Array.isArray(msg.parts)) {
      const txt = msg.parts.filter((p) => p && typeof p.text === 'string').map((p) => p.text).join('\n');
      if (txt) return txt;
    }
  }
  return '';
}

const setup = async (ctx) => {
  const workspaceDir = ctx?.location?.directory || ctx?.location?.project?.canonical || ctx?.directory || ctx?.worktree;
  const stagedCorrectionsThisSession = new Set();

  if (ctx.session?.hook) {
    // OpenCode V2 Context hook: refresh preferences/profile dynamically so mid-session learned rules apply immediately
    await ctx.session.hook("context", (event) => {
      const profileSummary = readCachedCodebaseSummary(workspaceDir);
      const payload = profileSummary ? `${ASC_GUARDRAILS.trim()}\n\n${profileSummary}` : ASC_GUARDRAILS.trim();
      injectSystemContext(event.system, payload);

      const lastUserText = extractLatestUserMessageText(event?.messages);
      const correction = detectOpenCodeCorrectionIntent(lastUserText);
      if (correction) {
        const key = correction.toLowerCase();
        if (!stagedCorrectionsThisSession.has(key)) {
          stagedCorrectionsThisSession.add(key);
          stageOpenCodeCorrectionCandidate(workspaceDir, correction);
          const learnHint = isAscCliInPath()
            ? 'asc learn record --provisional --summary "<rule <= 120 chars>"'
            : 'note in your reply that `asc` CLI is not on PATH so the rule was staged as a pending candidate';
          const reflectBlock = `[ASC Reflect] User correction detected: "${correction.slice(0, 120)}". Before finishing, save 1 generalized project-specific provisional rule (unless strictly one-off or weakening security) via: ${learnHint} and disclose \`[ASC Learned] "<rule>" (undo: asc learn undo <id>)\`.`;
          injectSystemContext(event.system, reflectBlock, `[ASC Reflect] User correction detected: "${correction.slice(0, 120)}"`);
        }
      }
    });

    // OpenCode V2 Compaction hook: SessionContextHook uses event.system (SystemPart[])
    await ctx.session.hook("compaction", (event) => {
      const block = buildOpenCodeCompactionBlock(workspaceDir);
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write('[asc-opencode] compaction hook injected\n');
      }
      if (Array.isArray(event.system)) {
        injectSystemContext(event.system, block, 'ASC SESSION LEDGER');
      } else if (Array.isArray(event.context)) {
        event.context.push(block);
      }
    });
  }

  if (ctx.tool?.hook) {
    // Official OpenCode V2 ToolExecuteBefore: inspect or replace event.input before execution
    await ctx.tool.hook('execute.before', (event) => {
      const args = event?.input || event?.args || event?.output?.args;
      const violation = inspectBeforeToolExecute(event?.tool, args, workspaceDir);
      if (violation) throw new Error(violation);
      if (event?.input && typeof event.input === 'object') {
        const nextInput = { ...event.input };
        if (rewriteBeforeToolExecute(event?.tool, nextInput, workspaceDir)) {
          event.input = nextInput;
        }
      } else {
        rewriteBeforeToolExecute(event?.tool, args, workspaceDir);
      }
    });
  }

  if (ctx.permission?.hook) {
    await ctx.permission.hook('evaluate', (event) => {
      const action = String(event?.action || '').toLowerCase();
      const firstResource = Array.isArray(event?.resources) && event.resources.length > 0 ? String(event.resources[0]) : '';
      const cmd = String(event?.metadata?.command || firstResource || '');
      if ((action === 'bash' || action === 'shell') && cmd) {
        const violation = inspectBeforeToolExecute('bash', { command: cmd }, workspaceDir);
        if (violation) {
          event.effect = 'deny';
          event.message = violation;
          return;
        }
        if (GIT_COMMIT_PUSH_RE.test(cmd)) {
          event.effect = 'ask';
          event.message = '[ASC Gate] Confirm git commit/push was explicitly requested by the user this turn.';
        }
      }
    });
  }

  // OpenCode V2 Shell hook: mark ASC enabled, enforce security gate, and wrap safe shell commands
  if (ctx.shell?.hook) {
    await ctx.shell.hook('create.before', (event) => {
      const shellWorkspace = event?.cwd || workspaceDir;
      const effectiveEnv = event?.env ? Object.assign({}, process.env, event.env) : process.env;
      if (event?.env) {
        event.env.ASC_ENABLED = '1';
        if (!event.env.ASCX_BUDGET_PHASE) {
          event.env.ASCX_BUDGET_PHASE = resolveOpenCodeBudgetPhase(shellWorkspace, effectiveEnv);
        }
      }
      if (typeof event?.command === 'string' && event.command.trim()) {
        const violation = inspectBeforeToolExecute('shell', { command: event.command }, shellWorkspace);
        if (violation) throw new Error(violation);
        const rewritten = computeRewrittenShellCommand(event.command, shellWorkspace, effectiveEnv);
        if (rewritten) {
          event.command = rewritten;
        }
      }
    });
  }
};

const server = async ({ directory, worktree }) => {
  const workspaceDir = directory || worktree;

  return {
    'experimental.chat.system.transform': async (_input, output) => {
      if (Array.isArray(output.system)) {
        const hasASC = output.system.some((item) => typeof item === 'string' && item.includes('Agentic Senior Core'));
        if (!hasASC) {
          const profileSummary = readCachedCodebaseSummary(workspaceDir);
          output.system.push(profileSummary ? `${ASC_GUARDRAILS.trim()}\n\n${profileSummary}` : ASC_GUARDRAILS.trim());
        }
      }
    },
    'experimental.session.compacting': async (_input, output) => {
      if (Array.isArray(output.context)) {
        output.context.push(buildOpenCodeCompactionBlock(workspaceDir));
      }
    },
    'tool.execute.before': async (input, output) => {
      const targetArgs = output?.args || input?.args;
      const violation = inspectBeforeToolExecute(input?.tool, targetArgs, workspaceDir);
      if (violation) throw new Error(violation);
      rewriteBeforeToolExecute(input?.tool, targetArgs, workspaceDir);
    },
    'shell.env': async (_input, output) => {
      if (output.env) {
        output.env.ASC_ENABLED = '1';
      }
    },
    event: async ({ event }) => {
      if (event?.type === 'session.idle' && process.env.ASC_VERBOSE === '1') {
        console.log('[ASC] session.idle: verify tests/checks ran fresh after source edits.');
      }
    },
  };
};

export default {
  id: "agentic-senior-core",
  setup,
  server,
};

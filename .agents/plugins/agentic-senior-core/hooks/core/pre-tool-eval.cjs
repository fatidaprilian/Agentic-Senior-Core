// Pure PreToolUse evaluation engine (no stdin/stdout, no host protocol logic).

const fs = require('fs');
const path = require('path');
const { getProjectConfigDir, normalizeEditToolCall } = require('../path-util.cjs');
const { resolveProjectProfile } = require('../project-profile.cjs');
const {
  recordEvidence,
  readEvidence,
  getEffectiveRuleMode,
  trackRecentPreToolHit,
  resolvePendingPreToolHits,
  recordSkillInvocation,
} = require('./evidence-store.cjs');
const {
  resolveSessionBudgetState,
  evaluateCommandRewrite,
} = require('./context-budget.cjs');

let knownDuplicates = new Set();
let reviewDuplicates = new Set();
let reviewReasons = {};
try {
  const knownPath = path.join(__dirname, '..', 'lib', 'known-duplicates.json');
  if (fs.existsSync(knownPath)) {
    const raw = JSON.parse(fs.readFileSync(knownPath, 'utf8'));
    if (Array.isArray(raw.block) || Array.isArray(raw.review)) {
      knownDuplicates = new Set(raw.block || []);
      reviewDuplicates = new Set(raw.review || []);
      reviewReasons = raw.reviewReasons || {};
    } else if (Array.isArray(raw.duplicates)) {
      reviewDuplicates = new Set(raw.duplicates);
    }
  }
} catch (_) {
  knownDuplicates = new Set(['left-pad', 'is-odd', 'mkdirp', 'rimraf', 'node-fetch', 'underscore']);
}

const NON_DEP_METADATA_KEYS = new Set(['version', 'node', 'npm', 'pnpm', 'yarn', 'bun', 'engines']);

function stripWrappingQuotes(token) {
  if (!token) return '';
  if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
    return token.slice(1, -1);
  }
  return token;
}

function collectFlagValues(tokens, startIndex, shortFlags, longFlags) {
  const values = [];
  for (let i = startIndex; i < tokens.length; i++) {
    const raw = tokens[i];
    if (!raw) continue;
    const eqIdx = raw.indexOf('=');
    if (eqIdx !== -1) {
      const flag = raw.slice(0, eqIdx);
      if (shortFlags.includes(flag) || longFlags.includes(flag)) {
        values.push(stripWrappingQuotes(raw.slice(eqIdx + 1)));
      }
      continue;
    }
    if (shortFlags.includes(raw) || longFlags.includes(raw)) {
      if (i + 1 < tokens.length) {
        values.push(stripWrappingQuotes(tokens[i + 1]));
        i++;
      }
    }
  }
  return values;
}

function findWritingDefect(subject, bodyText, checkSubjectLength) {
  const EMOJI_RE = /\p{Extended_Pictographic}/u;
  const BOILERPLATE_RE = /\b(?:this (?:pr|pull request|commit) (?:introduces|aims to|enhances|streamlines)|comprehensive (?:update|refactor|improvements?)|seamlessly?|robust(?:ness)?|leverag(?:e|es|ing)|cutting-edge|game-chang(?:er|ing)|supercharg(?:e|ed|ing)|pivotal|delv(?:e|es|ing)|effortlessly?)\b/i;
  const FILLER_SUBJECT_RE = /^(?:update(?:d)? files?|fix(?:ed)? stuff|misc(?:ellaneous)? changes?|changes?|updates?|wip)$/i;

  const firstLine = String(subject || '').split(/\r?\n/)[0].trim();
  const combined = [subject || '', bodyText || ''].filter(Boolean).join('\n');

  if (firstLine && EMOJI_RE.test(firstLine)) {
    return {
      ruleId: 'writing-gate-emoji',
      reason: '[ASC Writing Gate] Emojis are disallowed in commit subjects and PR titles. Rewrite in plain, direct human prose.',
    };
  }
  if (firstLine && FILLER_SUBJECT_RE.test(firstLine)) {
    return {
      ruleId: 'writing-gate-vague',
      reason: '[ASC Writing Gate] Vague commit subject ("' + firstLine + '"). Name the specific behavior or fix.',
    };
  }
  if (checkSubjectLength && firstLine.length > 72) {
    return {
      ruleId: 'writing-gate-length',
      reason: '[ASC Writing Gate] Commit subject exceeds 72 characters (' + firstLine.length + '). Shorten the subject and move details to the body.',
    };
  }
  const match = combined.match(BOILERPLATE_RE);
  if (match) {
    return {
      ruleId: 'writing-gate-boilerplate',
      reason: '[ASC Writing Gate] Detected AI boilerplate ("' + match[0] + '") in commit/PR text. Rewrite directly around what changed and why.',
    };
  }
  return null;
}

function detectGitRevertCommand(command) {
  if (!command || typeof command !== 'string') return null;
  const revertMatch = command.match(/\bgit\b[^;&\r\n]*\b(revert\s+[^\s;&|]+|reset\s+--hard\b|checkout\s+--\s+([^\s;&|]+)|restore\s+(?:--staged\s+)?([^\s;&|]+))/i);
  if (!revertMatch) return null;
  const rawTarget = revertMatch[2] || revertMatch[3] || '';
  const target = rawTarget ? path.basename(stripWrappingQuotes(rawTarget)) : '';
  return {
    target,
    ext: target ? path.extname(target).slice(1).toLowerCase() : '',
    command: command.slice(0, 120),
  };
}

function hasNoVerifyFlag(command) {
  return /\bgit\b[^;&\r\n]*\b(?:commit|push)\b[^;&\r\n]*(?:--no-verify\b|\s-n(?:\s|$))/i.test(String(command || ''));
}

function getPreToolCategory(ruleId) {
  const id = String(ruleId || '').toLowerCase();
  if (id.startsWith('writing-gate-')) return 'writing-gate';
  if (id.startsWith('dep-duplicate-')) return 'dep-install';
  if (id.startsWith('git-clone-')) return 'git-clone';
  if (id.startsWith('shell-destructive-')) return 'shell-danger';
  return '';
}

function finalizeDecision(workspaceRoot, { action, reason, ruleId, ext = '', target = '', skipEvidence = false, host = '' }) {
  const defaultSeverity = (action === 'deny' || action === 'force_ask') ? 'block' : 'advisory';
  const effective = getEffectiveRuleMode(workspaceRoot, ruleId, defaultSeverity);

  if (!skipEvidence) {
    recordEvidence(workspaceRoot, {
      kind: 'hook_hit',
      rule: ruleId,
      severity: effective === 'shadow' ? 'shadow' : defaultSeverity,
      action: effective === 'shadow' ? 'shadow' : action,
      ext,
      target,
      host,
    });
    if (effective !== 'shadow' && effective !== 'disabled' && (action === 'deny' || action === 'force_ask')) {
      const cat = getPreToolCategory(ruleId);
      if (cat) trackRecentPreToolHit(workspaceRoot, { rule: ruleId, category: cat, target, host });
    }
  }

  if (effective === 'shadow') {
    return { action: 'allow', ruleId, shadow: true };
  }
  if (effective === 'disabled') {
    return { action: 'allow', ruleId, disabled: true };
  }
  if (defaultSeverity === 'block' && effective === 'advisory') {
    return {
      action: 'advisory',
      ruleId,
      reason: reason.replace(/^\[ASC [^\]]+\]/, '[ASC Advisory (auto-demoted)]'),
    };
  }
  return { action, reason, ruleId };
}

function checkHumanWritingGate(command) {
  if (!command || typeof command !== 'string') return null;
  const subcommands = command.split(/[\r\n;&|]+/);

  for (let i = 0; i < subcommands.length; i++) {
    const sub = subcommands[i].trim();
    if (!sub) continue;
    const tokens = sub.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    if (tokens.length === 0) continue;

    let cmdIdx = -1;
    let cmdKind = '';
    for (let j = 0; j < tokens.length; j++) {
      const clean = stripWrappingQuotes(tokens[j]).toLowerCase();
      if (clean === 'git' || clean === 'git.exe') { cmdIdx = j; cmdKind = 'git'; break; }
      if (clean === 'gh' || clean === 'gh.exe') { cmdIdx = j; cmdKind = 'gh'; break; }
      if (clean === 'glab' || clean === 'glab.exe') { cmdIdx = j; cmdKind = 'glab'; break; }
    }
    if (cmdIdx === -1) continue;

    if (cmdKind === 'git') {
      let isCommit = false;
      let afterSubIdx = cmdIdx + 1;
      for (; afterSubIdx < tokens.length; afterSubIdx++) {
        const tok = stripWrappingQuotes(tokens[afterSubIdx]);
        if (!tok) continue;
        if (tok.startsWith('-')) {
          if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'].includes(tok)) afterSubIdx++;
          continue;
        }
        isCommit = tok.toLowerCase() === 'commit';
        afterSubIdx++;
        break;
      }
      if (!isCommit) continue;
      const msgs = collectFlagValues(tokens, afterSubIdx, ['-m'], ['--message']);
      if (msgs.length === 0) continue;
      const err = findWritingDefect(msgs[0], msgs.slice(1).join('\n'), true);
      if (err) return err;
    } else if (cmdKind === 'gh' || cmdKind === 'glab') {
      const sub1 = stripWrappingQuotes(tokens[cmdIdx + 1] || '').toLowerCase();
      const sub2 = stripWrappingQuotes(tokens[cmdIdx + 2] || '').toLowerCase();
      const isReviewWrite = (
        (sub1 === 'pr' && ['create', 'edit', 'comment'].includes(sub2))
        || (sub1 === 'issue' && ['create', 'comment'].includes(sub2))
        || (sub1 === 'mr' && ['create', 'note'].includes(sub2))
      );
      if (!isReviewWrite) continue;
      const titles = collectFlagValues(tokens, cmdIdx + 3, ['-t'], ['--title']);
      const bodies = collectFlagValues(tokens, cmdIdx + 3, ['-b'], ['--body']);
      const err = findWritingDefect(titles[0] || '', bodies.join('\n'), false);
      if (err) return err;
    }
  }
  return null;
}

function isGitCommitOrPush(command) {
  if (!command || typeof command !== 'string') return false;
  const subcommands = command.split(/[\r\n;&|]+/);

  for (let i = 0; i < subcommands.length; i++) {
    const sub = subcommands[i].trim();
    if (!sub || !/\b(?:git|git\.exe)\b/i.test(sub)) continue;
    const tokens = sub.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    let gitIdx = -1;

    for (let j = 0; j < tokens.length; j++) {
      const clean = stripWrappingQuotes(tokens[j]).toLowerCase();
      if (clean === 'git' || clean === 'git.exe') {
        gitIdx = j;
        break;
      }
    }
    if (gitIdx === -1) continue;

    for (let k = gitIdx + 1; k < tokens.length; k++) {
      const tok = stripWrappingQuotes(tokens[k]);
      if (!tok) continue;
      if (tok.startsWith('-')) {
        if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'].includes(tok)) {
          k++;
        }
        continue;
      }
      const gitSub = tok.toLowerCase();
      if (gitSub === 'commit' || gitSub === 'push' || gitSub === 'commit-tree') {
        return true;
      }
      break;
    }
  }
  return false;
}

function checkGitClone(command, allowlist, allowlistHintPath) {
  if (!command || typeof command !== 'string') return null;
  const hintPath = allowlistHintPath || path.join(getProjectConfigDir(process.cwd()), 'dependency-allowlist.json');
  const subcommands = command.split(/[\r\n;&|]+/);

  for (let i = 0; i < subcommands.length; i++) {
    const sub = subcommands[i].trim();
    if (!sub || !/\b(?:git|git\.exe)\b/i.test(sub)) continue;
    const tokens = sub.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    let gitIdx = -1;

    for (let j = 0; j < tokens.length; j++) {
      const clean = stripWrappingQuotes(tokens[j]).toLowerCase();
      if (clean === 'git' || clean === 'git.exe') {
        gitIdx = j;
        break;
      }
    }
    if (gitIdx === -1) continue;

    let isClone = false;
    let nextIdx = gitIdx + 1;
    for (; nextIdx < tokens.length; nextIdx++) {
      const tok = stripWrappingQuotes(tokens[nextIdx]);
      if (!tok) continue;
      if (tok.startsWith('-')) {
        if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'].includes(tok)) {
          nextIdx++;
        }
        continue;
      }
      if (tok.toLowerCase() === 'clone') {
        isClone = true;
        nextIdx++;
      }
      break;
    }
    if (!isClone) continue;

    let repoArg = '';
    for (let k = nextIdx; k < tokens.length; k++) {
      const tok = stripWrappingQuotes(tokens[k]);
      if (!tok) continue;
      if (tok.startsWith('-')) {
        if (['-b', '--branch', '--depth', '--origin', '-o', '--reference', '--filter', '-u', '--upload-pack', '--template'].includes(tok)) {
          k++;
        }
        continue;
      }
      repoArg = tok;
      break;
    }
    if (!repoArg) continue;

    if (repoArg.startsWith('git://') || repoArg.startsWith('http://')) {
      return {
        blocked: true,
        ruleId: 'git-clone-insecure',
        reason: '[ASC Hard-Block] Insecure git clone protocol detected (' + repoArg + '). Use secure HTTPS or SSH (git@) with verified TLS.',
      };
    }

    const normalized = repoArg.toLowerCase().replace(/\.git$/, '');
    let ownerRepo = '';
    const ghMatch = repoArg.match(/(?:github\.com|gitlab\.com|bitbucket\.org)[:\/]([^\/\s]+\/[^\/\s#?]+)/i);
    if (ghMatch) {
      ownerRepo = ghMatch[1].toLowerCase().replace(/\.git$/, '');
    }

    const isAllowed = allowlist && (
      (allowlist.has && (allowlist.has(repoArg) || allowlist.has(normalized) || (ownerRepo && allowlist.has(ownerRepo))))
      || (allowlist.repositories && (allowlist.repositories.has(repoArg.toLowerCase()) || allowlist.repositories.has(normalized) || (ownerRepo && allowlist.repositories.has(ownerRepo))))
    );

    if (!isAllowed) {
      return {
        blocked: true,
        ruleId: 'git-clone-unverified',
        reason: '[ASC Hard-Block] Unverified git clone target: \'' + repoArg + '\'. '
          + 'Verify repository provenance against trusted sources (mitigate HalluSquatting) '
          + 'or add to allowedRepositories in ' + hintPath + ' (or local .asc/dependency-allowlist.json) to allow.',
      };
    }
  }
  return null;
}

function isDangerousPowerShellRemove(command) {
  const segments = command.split(/[\r\n;&|]+/);
  const dangerTargetRe = /^(?:[\/\\]|~(?:[\/\\].*)?|\$(?:env:)?(?:home|userprofile)|[a-z]:[\/\\]?|\.\.(?:[\/\\].*)?|\*|\.[\/\\]\*)$/i;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i].trim();
    if (!/\b(?:Remove-Item|ri|rd|rmdir)\b/i.test(seg)) continue;
    const tokens = (seg.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || []).map(stripWrappingQuotes);
    const hasRecurse = tokens.some(function (t) { return /^-(?:recurse|r)$/i.test(t) || /^\/s$/i.test(t); });
    if (!hasRecurse) continue;
    for (let j = 0; j < tokens.length; j++) {
      const tok = tokens[j];
      if (!tok || /^(?:Remove-Item|ri|rd|rmdir)$/i.test(tok) || /^[-/]/.test(tok)) continue;
      if (dangerTargetRe.test(tok)) return true;
    }
  }
  return false;
}

function checkDangerousShellCommand(command) {
  if (!command || typeof command !== 'string') return null;
  if (/(?:curl|wget)\b[^|;\r\n]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh|dash)\b|(?:irm|iwr|invoke-restmethod|invoke-webrequest)\b[^|;\r\n]*\|\s*(?:iex|invoke-expression)\b/i.test(command)) {
    return {
      action: 'deny',
      ruleId: 'shell-pipe-to-shell',
      reason: '[ASC Hard-Block] Pipe-to-shell remote execution detected. Download and inspect the script before running.',
    };
  }
  if (/\bgit\b[^;&\r\n]*\breset\b[^;&\r\n]*--hard\b|\bgit\b[^;&\r\n]*\bclean\b[^;&\r\n]*-(?:[a-z]*f|--force)\b|\bgit\b[^;&\r\n]*\bcheckout\s+--\s+\.(?:\s|$)|\brm\b[^;&\r\n]*-(?:[a-z]*r[a-z]*f|[a-z]*f[a-z]*r)\s+(?:\/(?:\s|$|\*)|~(?:\/|\s|$)|\*|\.\.(?:\/|\s|$))|\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b/i.test(command)) {
    return {
      action: 'force_ask',
      ruleId: 'shell-destructive-cmd',
      reason: '[ASC Gate] Destructive or irreversible shell command detected. Confirm explicit user intent before executing.',
    };
  }
  if (isDangerousPowerShellRemove(command)) {
    return {
      action: 'force_ask',
      ruleId: 'shell-destructive-ps',
      reason: '[ASC Gate] Destructive recursive PowerShell Remove-Item target detected. Confirm explicit user intent before executing.',
    };
  }
  return null;
}

function detectPreWriteSecret(filePath, content) {
  if (!content || typeof content !== 'string') return null;
  if (/(?:\.test\.|\.spec\.|_test\.|__tests__[\/\\]|tests?[\/\\]|known-.*-patterns\.json)/i.test(filePath)) {
    return null;
  }
  const secretChecks = [
    /-----BEGIN\s+(?:RSA\s+|DSA\s+|EC\s+|OPENSSH\s+|PGP\s+)?PRIVATE\s+KEY-----/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/,
    /\bgithub_pat_[A-Za-z0-9_]{22,}\b/,
    /\bnpm_[A-Za-z0-9_]{36}\b/,
    /\bxox[baprs]-[0-9]{10,}-[0-9]{10,}-[a-zA-Z0-9]{24,}\b/,
  ];
  for (let i = 0; i < secretChecks.length; i++) {
    if (secretChecks[i].test(content)) {
      return '[ASC Hard-Block] Hardcoded secret or private key detected before file write. Inject via environment variable or secrets manager instead.';
    }
  }
  return null;
}

function checkTeamGuestFootprint(filePath, canonicalTool, workspaceRoot) {
  if (!filePath || canonicalTool !== 'Write') return null;
  const root = workspaceRoot || process.cwd();
  const resolvedTarget = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
  const rel = path.relative(root, resolvedTarget).replace(/\\/g, '/').toLowerCase();
  const isFootprintTarget = rel.startsWith('.asc/') || rel.startsWith('.agents/') || rel === 'conventions.md';
  if (!isFootprintTarget) return null;
  if (fs.existsSync(resolvedTarget)) return null;
  if (resolveProjectProfile(root).profile !== 'team-guest') return null;
  return '[ASC Zero-Footprint] Repository detected as team-guest. Confirm creating new repo-root ' + rel + ' instead of using out-of-repo config.';
}

function extractDeps(text, pattern) {
  const matches = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    matches.push(match[1]);
  }
  return matches;
}

function extractManifestDeps(filePath, content) {
  if (!content || typeof content !== 'string') return [];
  const base = path.basename(filePath);
  if (base === 'package.json') {
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out = [];
        ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].forEach(function (sec) {
          if (parsed[sec] && typeof parsed[sec] === 'object') {
            Object.keys(parsed[sec]).forEach(function (k) { out.push(k); });
          }
        });
        return out;
      }
    } catch (_) {}
    return extractDeps(content, /"([^"]+)"\s*:\s*"[~^>=<*]?\d/g).filter(function (k) {
      return !NON_DEP_METADATA_KEYS.has(k);
    });
  }
  if (base === 'requirements.txt') {
    const out = [];
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#') || line.startsWith('-')) continue;
      const m = line.match(/^([A-Za-z0-9_.-]+)/);
      if (m) out.push(m[1].toLowerCase());
    }
    return out;
  }
  if (base === 'pyproject.toml') {
    return extractDeps(content, /['"]([A-Za-z0-9_.-]+)\s*(?:[><=!~\[][^'"]*)?['"]/g).map(function (d) {
      return d.toLowerCase();
    });
  }
  if (base === 'go.mod') {
    const out = [];
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^\s*(?:require\s+)?([A-Za-z0-9_.-]+\/[^\s]+)\s+v\d/);
      if (m) {
        out.push(m[1]);
        const segs = m[1].split('/');
        out.push(segs[segs.length - 1]);
      }
    }
    return out;
  }
  if (base === 'Cargo.toml') {
    return extractDeps(content, /^\s*([A-Za-z0-9_-]+)\s*=\s*(?:["']|\{\s*version\b)/gm);
  }
  if (base === 'Gemfile') {
    return extractDeps(content, /^\s*gem\s+['"]([A-Za-z0-9_.-]+)['"]/gm);
  }
  return [];
}

function extractCommandDeps(command) {
  const installRegex = /(?:npm|yarn|pnpm|bun|ascx|pip3?|uv|poetry|cargo|gem|bundle)\s+(?:install|i|add|get)(?:\s+[^\s]+)*/i;
  if (!installRegex.test(command)) return [];

  const parts = command.split(/\s+/);
  const pkgIndex = parts.findIndex(function (p) { return ['install', 'i', 'add'].includes(p.toLowerCase()); });
  if (pkgIndex === -1 || pkgIndex >= parts.length - 1) return [];

  const rawArgs = parts.slice(pkgIndex + 1);
  const deps = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg.startsWith('-')) continue;
    if (arg.startsWith('http://') || arg.startsWith('https://') || arg.startsWith('git+')) continue;

    let name = arg;
    if (name.startsWith('@')) {
      const slashIndex = name.indexOf('/');
      if (slashIndex !== -1) {
        const atIndex = name.indexOf('@', slashIndex);
        if (atIndex !== -1) name = name.substring(0, atIndex);
      }
    } else {
      const atIndex = name.indexOf('@');
      if (atIndex !== -1) name = name.substring(0, atIndex);
    }
    if (name) deps.push(name);
  }
  return deps;
}

function loadAllowlist(workspaceRoot) {
  const root = workspaceRoot || process.cwd();
  const projectConfigDir = getProjectConfigDir(root);
  const allowed = new Set();
  allowed.repositories = new Set();
  const candidates = [
    path.join(projectConfigDir, 'dependency-allowlist.json'),
    path.join(projectConfigDir, 'config.json'),
    path.join(root, '.asc', 'dependency-allowlist.json'),
    path.join(root, '.agents', 'dependency-allowlist.json'),
  ];

  for (let i = 0; i < candidates.length; i++) {
    try {
      if (fs.existsSync(candidates[i])) {
        const parsed = JSON.parse(fs.readFileSync(candidates[i], 'utf8'));
        const content = (candidates[i].endsWith(path.sep + 'config.json') && parsed && typeof parsed.dependencies === 'object')
          ? parsed.dependencies
          : parsed;
        if (!content || typeof content !== 'object') continue;
        const deps = content.allowedDependencies || content.allowed || {};
        if (Array.isArray(deps)) {
          deps.forEach(function (d) { allowed.add(d); });
        } else if (typeof deps === 'object') {
          Object.keys(deps).forEach(function (d) { allowed.add(d); });
        }

        const repos = content.allowedRepositories || content.allowedRepos || [];
        if (Array.isArray(repos)) {
          repos.forEach(function (r) {
            allowed.add(r);
            allowed.repositories.add(r.toLowerCase());
            allowed.repositories.add(r.toLowerCase().replace(/\.git$/, ''));
          });
        }
      }
    } catch (_) { }
  }
  return allowed;
}

function maybeAttachAutoWrap(decision, { isShell, command, workspaceRoot, sessionId, transcriptPath }) {
  if (!decision || decision.action !== 'allow' || !isShell || !command) {
    return decision;
  }
  const budget = resolveSessionBudgetState({
    workspaceRoot,
    sessionId,
    transcriptPath,
    increment: true,
  });
  const rewrite = evaluateCommandRewrite({
    command,
    budgetPhase: budget.phase,
    env: process.env,
  });
  if (rewrite.rewrite) {
    return {
      action: 'allow',
      rewrittenCommand: rewrite.rewrittenCommand,
      budgetPhase: rewrite.budgetPhase,
    };
  }
  return decision;
}

/**
 * Evaluates a tool invocation and returns a pure decision object.
 * @returns {{ action: 'allow'|'deny'|'ask'|'force_ask'|'advisory', reason?: string, rewrittenCommand?: string, budgetPhase?: string }}
 */
function evaluatePreTool({
  toolName = '',
  toolInput = {},
  command = '',
  workspaceRoot = process.cwd(),
  isShell = false,
  host = '',
  sessionId = '',
  transcriptPath = '',
}) {
  if (toolName === 'Skill') {
    const rawSkill = (toolInput && (toolInput.skill || toolInput.name)) || '';
    if (rawSkill) {
      recordSkillInvocation(workspaceRoot, { skill: rawSkill, host, source: 'tool' });
    }
    return { action: 'allow' };
  }

  const allowlistHintPath = path.join(getProjectConfigDir(workspaceRoot), 'dependency-allowlist.json');
  let added = [];

  if (isShell) {
    const revertInfo = detectGitRevertCommand(command);
    if (revertInfo) {
      recordEvidence(workspaceRoot, {
        kind: 'git_revert',
        target: revertInfo.target,
        ext: revertInfo.ext,
        command: revertInfo.command,
        host,
      });
    }

    const writingIssue = checkHumanWritingGate(command);
    if (writingIssue) {
      return finalizeDecision(workspaceRoot, {
        action: 'deny',
        ruleId: writingIssue.ruleId,
        reason: writingIssue.reason,
        host,
      });
    }

    if (isGitCommitOrPush(command)) {
      if (hasNoVerifyFlag(command)) {
        resolvePendingPreToolHits(workspaceRoot, { category: 'writing-gate', outcome: 'explicit_override', host });
        recordEvidence(workspaceRoot, {
          kind: 'hook_outcome',
          rule: 'git-pre-commit-gate',
          outcome: 'explicit_override',
          target: 'git-commit',
          host,
        });
      } else {
        resolvePendingPreToolHits(workspaceRoot, { category: 'writing-gate', outcome: 'confirmed_fix', host });
      }
      return finalizeDecision(workspaceRoot, {
        action: 'force_ask',
        ruleId: 'git-commit-push-gate',
        skipEvidence: true,
        host,
        reason: '[ASC Gate] Confirm git commit/push was explicitly requested by the user this turn.',
      });
    }

    const dangerCheck = checkDangerousShellCommand(command);
    if (dangerCheck) {
      return finalizeDecision(workspaceRoot, Object.assign({}, dangerCheck, { host }));
    }

    const allowlist = loadAllowlist(workspaceRoot);
    const cloneCheck = checkGitClone(command, allowlist, allowlistHintPath);
    if (cloneCheck && cloneCheck.blocked) {
      return finalizeDecision(workspaceRoot, {
        action: 'deny',
        ruleId: cloneCheck.ruleId || 'git-clone-unverified',
        reason: cloneCheck.reason,
        host,
      });
    }
    if (/\bgit\b[^;&\r\n]*\bclone\b/i.test(String(command || ''))) {
      resolvePendingPreToolHits(workspaceRoot, { category: 'git-clone', outcome: 'confirmed_fix', host });
    }

    added = extractCommandDeps(command);
  } else {
    const normalizedEdit = normalizeEditToolCall(toolName, toolInput);
    if (!normalizedEdit) {
      return { action: 'allow' };
    }

    const filePath = normalizedEdit.filePath || '';
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const targetName = filePath ? path.basename(filePath) : '';
    const secretReason = detectPreWriteSecret(filePath, normalizedEdit.newContent);
    if (secretReason) {
      return finalizeDecision(workspaceRoot, {
        action: 'deny',
        ruleId: 'pre-write-secret',
        reason: secretReason,
        ext,
        target: targetName,
        host,
      });
    }

    const footprintAsk = checkTeamGuestFootprint(filePath, normalizedEdit.canonicalTool, workspaceRoot);
    if (footprintAsk) {
      return finalizeDecision(workspaceRoot, {
        action: 'ask',
        ruleId: 'team-guest-footprint',
        reason: footprintAsk,
        ext,
        target: targetName,
        host,
      });
    }

    const manifestFiles = ['package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'Gemfile'];
    const isManifest = manifestFiles.some(function (m) { return filePath.endsWith(m); });
    if (!isManifest) {
      return { action: 'allow' };
    }

    const newDeps = extractManifestDeps(filePath, normalizedEdit.newContent);
    const oldDeps = extractManifestDeps(filePath, normalizedEdit.oldContent);
    added = newDeps.filter(function (d) { return oldDeps.indexOf(d) === -1; });
  }

  if (added.length === 0) {
    return maybeAttachAutoWrap({ action: 'allow' }, { isShell, command, workspaceRoot, sessionId, transcriptPath });
  }

  const allowlist = loadAllowlist(workspaceRoot);
  const notAllowed = added.filter(function (dep) { return !allowlist.has(dep); });
  const forbidden = notAllowed.filter(function (dep) { return knownDuplicates.has(dep) || reviewDuplicates.has(dep); });
  const blocked = forbidden.filter(function (dep) { return knownDuplicates.has(dep); });
  const reviewOnly = forbidden.filter(function (dep) { return !knownDuplicates.has(dep) && reviewDuplicates.has(dep); });

  if (blocked.length > 0) {
    return finalizeDecision(workspaceRoot, {
      action: 'deny',
      ruleId: 'dep-duplicate-block',
      target: blocked[0],
      host,
      reason: '[ASC Hard-Block] Dependency ' + blocked.map(function (d) { return "'" + d + "'"; }).join(', ')
        + ' duplicates standard library or native platform features. '
        + 'Ladder step 3: use stdlib/native features instead, or add to ' + allowlistHintPath + ' (or local .asc/dependency-allowlist.json) to override.',
    });
  }

  if (reviewOnly.length > 0) {
    const recentReviewHits = readEvidence(workspaceRoot, { windowDays: 1 });
    for (let i = 0; i < reviewOnly.length; i++) {
      const depTarget = reviewOnly[i];
      const alreadyWarned = recentReviewHits.some(function (ev) {
        return ev.kind === 'hook_hit' && ev.rule === 'dep-duplicate-review' && ev.target === depTarget;
      });
      if (alreadyWarned) {
        recordEvidence(workspaceRoot, {
          kind: 'hook_outcome',
          rule: 'dep-duplicate-review',
          outcome: 'explicit_override',
          target: depTarget,
          host,
        });
      }
    }
    const reasons = reviewOnly.map(function (dep) {
      return "'" + dep + "': " + (reviewReasons[dep] || 'native alternative exists; confirm the package-specific need');
    }).join(' ');
    return finalizeDecision(workspaceRoot, {
      action: 'advisory',
      ruleId: 'dep-duplicate-review',
      target: reviewOnly[0],
      host,
      reason: '[ASC Review] Dependency ' + reviewOnly.join(', ')
        + ' may duplicate stdlib/native features. ' + reasons
        + ' Confirm the package-specific need or silence via ' + allowlistHintPath + ' (or local .asc/dependency-allowlist.json).',
    });
  }

  resolvePendingPreToolHits(workspaceRoot, { category: 'dep-install', outcome: 'confirmed_fix', host });
  return maybeAttachAutoWrap({ action: 'allow' }, { isShell, command, workspaceRoot, sessionId, transcriptPath });
}

module.exports = {
  evaluatePreTool,
};

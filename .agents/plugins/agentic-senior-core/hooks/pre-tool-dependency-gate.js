#!/usr/bin/env node
// Agentic Senior Core — PreToolUse dependency & safety gate hook
// Gates edits/writes to dependency manifests AND shell commands (npm install/yarn add/ascx,
// git commit/push, unverified/insecure git clone).
// Supports Antigravity (App, CLI, IDE), Claude Code, Codex CLI, and Copilot CLI.

const fs = require('fs');
const path = require('path');
const {
  getProjectConfigDir,
  isAntigravityPayload,
  isClaudeCodeContext,
  resolveWorkspaceRoot,
  normalizeEditToolCall,
} = require('./path-util.cjs');
const { resolveProjectProfile } = require('./project-profile.cjs');

let knownDuplicates = new Set();
let reviewDuplicates = new Set();
let reviewReasons = {};
try {
  const knownPath = path.join(__dirname, 'lib', 'known-duplicates.json');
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

function emitAllow(isAntigravity) {
  if (isAntigravity) {
    process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
  }
  process.exit(0);
}

function emitAdvisory(reason, isAntigravity, isClaude) {
  if (isAntigravity) {
    process.stdout.write(JSON.stringify({
      decision: 'allow',
      reason: reason,
    }) + '\n');
    process.exit(0);
    return;
  }

  if (isClaude) {
    // Claude Code: omit permissionDecision:'allow' so advisory notes never auto-approve user prompts.
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext: reason,
      },
    }) + '\n');
    process.exit(0);
    return;
  }

  const output = {
    allow_tool: true,
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: reason,
    },
  };
  process.stdout.write(JSON.stringify(output) + '\n');
  process.exit(0);
}

function emitGateDecision(antigravityDecision, reason, isAntigravity, isClaude) {
  if (isAntigravity) {
    process.stdout.write(JSON.stringify({
      decision: antigravityDecision,
      reason: reason,
    }) + '\n');
    process.exit(0);
    return;
  }

  if (isClaude) {
    // Claude Code contract: structured JSON denial on stdout must exit 0 (never mix stdout JSON with exit 2).
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }) + '\n');
    process.exit(0);
    return;
  }

  const output = {
    allow_tool: false,
    deny_reason: reason,
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
  process.stdout.write(JSON.stringify(output) + '\n');
  process.exit(2);
}

function handlePayload(data) {
  const isAntigravity = isAntigravityPayload(data);
  const isClaude = isClaudeCodeContext(data);
  if (!data || typeof data !== 'object') {
    emitAllow(isAntigravity);
    return;
  }

  const workspaceRoot = resolveWorkspaceRoot(data);
  const allowlistHintPath = path.join(getProjectConfigDir(workspaceRoot), 'dependency-allowlist.json');
  const toolName = data.toolCall ? (data.toolCall.name || '') : (data.tool_name || data.toolName || '');
  const toolInput = data.toolCall ? (data.toolCall.args || {}) : (data.tool_input || data.toolInput || {});
  let added = [];

  const isTerminal = ['Bash', 'PowerShell', 'run_command', 'run_shell_command', 'terminal', 'execute_command'].includes(toolName);
  const normalizedEdit = !isTerminal ? normalizeEditToolCall(toolName, toolInput) : null;

  if (isTerminal) {
    const command = toolInput.command || toolInput.CommandLine || toolInput.cmd || toolInput.commandLine || toolInput.script || '';

    if (isGitCommitOrPush(command)) {
      const reason = isAntigravity
        ? '[ASC Gate] Confirm git commit/push was explicitly requested by the user this turn.'
        : '[ASC Hard-Block] git commit/push detected. Never run git commit, git push, or git push --force unless the user explicitly requests it this turn.';
      emitGateDecision('force_ask', reason, isAntigravity, isClaude);
      return;
    }

    const dangerCheck = checkDangerousShellCommand(command);
    if (dangerCheck) {
      emitGateDecision(dangerCheck.antigravityDecision, dangerCheck.reason, isAntigravity, isClaude);
      return;
    }

    const allowlist = loadAllowlist(workspaceRoot);

    const cloneCheck = checkGitClone(command, allowlist, allowlistHintPath);
    if (cloneCheck && cloneCheck.blocked) {
      emitGateDecision('deny', cloneCheck.reason, isAntigravity, isClaude);
      return;
    }

    added = extractCommandDeps(command);
  } else if (normalizedEdit) {
    const filePath = normalizedEdit.filePath || '';

    const secretReason = detectPreWriteSecret(filePath, normalizedEdit.newContent);
    if (secretReason) {
      emitGateDecision('deny', secretReason, isAntigravity, isClaude);
      return;
    }

    const footprintAsk = checkTeamGuestFootprint(filePath, normalizedEdit.canonicalTool, workspaceRoot);
    if (footprintAsk) {
      if (isAntigravity) {
        process.stdout.write(JSON.stringify({ decision: 'ask', reason: footprintAsk }) + '\n');
        process.exit(0);
        return;
      }
      emitAdvisory(footprintAsk, false, isClaude);
      return;
    }

    const manifestFiles = ['package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'Gemfile'];
    const isManifest = manifestFiles.some(function (m) { return filePath.endsWith(m); });
    if (!isManifest) {
      emitAllow(isAntigravity);
      return;
    }

    const newDeps = extractManifestDeps(filePath, normalizedEdit.newContent);
    const oldDeps = extractManifestDeps(filePath, normalizedEdit.oldContent);

    added = newDeps.filter(function (d) { return oldDeps.indexOf(d) === -1; });
  }

  if (added.length === 0) {
    emitAllow(isAntigravity);
    return;
  }

  const allowlist = loadAllowlist(workspaceRoot);
  const notAllowed = added.filter(function (dep) {
    return !allowlist.has(dep);
  });
  const forbidden = notAllowed.filter(function (dep) {
    return knownDuplicates.has(dep) || reviewDuplicates.has(dep);
  });

  const blocked = forbidden.filter(function (dep) {
    return knownDuplicates.has(dep);
  });
  const reviewOnly = forbidden.filter(function (dep) {
    return !knownDuplicates.has(dep) && reviewDuplicates.has(dep);
  });

  if (blocked.length > 0) {
    const reason = '[ASC Hard-Block] Dependency ' + blocked.map(function (d) { return "'" + d + "'"; }).join(', ')
      + ' duplicates standard library or native platform features. '
      + 'Ladder step 3: use stdlib/native features instead, or add to ' + allowlistHintPath + ' (or local .asc/dependency-allowlist.json) to override.';
    emitGateDecision('deny', reason, isAntigravity, isClaude);
    return;
  }

  if (reviewOnly.length > 0) {
    const reasons = reviewOnly.map(function (dep) {
      return "'" + dep + "': " + (reviewReasons[dep] || 'native alternative exists; confirm the package-specific need');
    }).join(' ');
    const reason = '[ASC Review] Dependency ' + reviewOnly.join(', ')
      + ' may duplicate stdlib/native features. ' + reasons
      + ' Confirm the package-specific need or silence via ' + allowlistHintPath + ' (or local .asc/dependency-allowlist.json).';
    emitAdvisory(reason, isAntigravity, isClaude);
    return;
  }

  emitAllow(isAntigravity);
}

if (process.stdin.isTTY) {
  process.exit(0);
}

let handled = false;
let inputBuffer = '';
const stdinTimer = setTimeout(function () {
  if (!handled) {
    handled = true;
    process.exit(0);
  }
}, 3000);

process.stdin.setEncoding('utf8');
process.stdin.on('data', function (chunk) {
  inputBuffer += chunk;
  try {
    const data = JSON.parse(inputBuffer);
    if (!handled) {
      handled = true;
      clearTimeout(stdinTimer);
      handlePayload(data);
    }
  } catch (_) {
    // Wait for remaining chunks
  }
});

process.stdin.on('end', function () {
  if (handled) return;
  handled = true;
  clearTimeout(stdinTimer);
  if (!inputBuffer.trim()) {
    process.exit(0);
    return;
  }
  try {
    handlePayload(JSON.parse(inputBuffer));
  } catch (_) {
    process.exit(0);
  }
});

function isGitCommitOrPush(command) {
  if (!command || typeof command !== 'string') return false;

  const subcommands = command.split(/[\r\n;&|]+/);

  for (let i = 0; i < subcommands.length; i++) {
    const sub = subcommands[i].trim();
    if (!sub || !/\b(?:git|git\.exe)\b/i.test(sub)) continue;

    const tokens = sub.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    let gitIdx = -1;

    for (let j = 0; j < tokens.length; j++) {
      const clean = tokens[j].replace(/^['"]|['"]$/g, '').toLowerCase();
      if (clean === 'git' || clean === 'git.exe') {
        gitIdx = j;
        break;
      }
    }

    if (gitIdx === -1) continue;

    for (let k = gitIdx + 1; k < tokens.length; k++) {
      let tok = tokens[k].replace(/^['"]|['"]$/g, '');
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
      const clean = tokens[j].replace(/^['"]|['"]$/g, '').toLowerCase();
      if (clean === 'git' || clean === 'git.exe') {
        gitIdx = j;
        break;
      }
    }

    if (gitIdx === -1) continue;

    let isClone = false;
    let nextIdx = gitIdx + 1;
    for (; nextIdx < tokens.length; nextIdx++) {
      let tok = tokens[nextIdx].replace(/^['"]|['"]$/g, '');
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
      let tok = tokens[k].replace(/^['"]|['"]$/g, '');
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
        reason: '[ASC Hard-Block] Insecure git clone protocol detected (' + repoArg + '). '
          + 'Use secure HTTPS or SSH (git@) with verified TLS.',
      };
    }

    const normalized = repoArg.toLowerCase().replace(/\.git$/, '');

    let ownerRepo = '';
    const ghMatch = repoArg.match(/(?:github\.com|gitlab\.com|bitbucket\.org)[:\/]([^\/\s]+\/[^\/\s#?]+)/i);
    if (ghMatch) {
      ownerRepo = ghMatch[1].toLowerCase().replace(/\.git$/, '');
    }

    const isAllowed = allowlist && (
      (allowlist.has && (allowlist.has(repoArg) || allowlist.has(normalized) || (ownerRepo && allowlist.has(ownerRepo)))) ||
      (allowlist.repositories && (allowlist.repositories.has(repoArg.toLowerCase()) || allowlist.repositories.has(normalized) || (ownerRepo && allowlist.repositories.has(ownerRepo))))
    );

    if (!isAllowed) {
      return {
        blocked: true,
        reason: '[ASC Hard-Block] Unverified git clone target: \'' + repoArg + '\'. '
          + 'Verify repository provenance against trusted sources (mitigate HalluSquatting) '
          + 'or add to allowedRepositories in ' + hintPath + ' (or local .asc/dependency-allowlist.json) to allow.',
      };
    }
  }

  return null;
}

const NON_DEP_METADATA_KEYS = new Set(['version', 'node', 'npm', 'pnpm', 'yarn', 'bun', 'engines']);

function checkDangerousShellCommand(command) {
  if (!command || typeof command !== 'string') return null;
  if (/(?:curl|wget)\b[^|;\r\n]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh|dash)\b|(?:irm|iwr|invoke-restmethod|invoke-webrequest)\b[^|;\r\n]*\|\s*(?:iex|invoke-expression)\b/i.test(command)) {
    return {
      antigravityDecision: 'deny',
      reason: '[ASC Hard-Block] Pipe-to-shell remote execution detected. Download and inspect the script before running.',
    };
  }
  if (/\bgit\b[^;&\r\n]*\breset\b[^;&\r\n]*--hard\b|\bgit\b[^;&\r\n]*\bclean\b[^;&\r\n]*-(?:[a-z]*f|--force)\b|\bgit\b[^;&\r\n]*\bcheckout\s+--\s+\.(?:\s|$)|\brm\b[^;&\r\n]*-(?:[a-z]*r[a-z]*f|[a-z]*f[a-z]*r)\s+(?:\/(?:\s|$|\*)|~(?:\/|\s|$)|\*|\.\.(?:\/|\s|$))|\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b/i.test(command)) {
    return {
      antigravityDecision: 'force_ask',
      reason: '[ASC Gate] Destructive or irreversible shell command detected. Confirm explicit user intent before executing.',
    };
  }
  if (isDangerousPowerShellRemove(command)) {
    return {
      antigravityDecision: 'force_ask',
      reason: '[ASC Gate] Destructive recursive PowerShell Remove-Item target detected. Confirm explicit user intent before executing.',
    };
  }
  return null;
}

function isDangerousPowerShellRemove(command) {
  const segments = command.split(/[\r\n;&|]+/);
  const dangerTargetRe = /^(?:[\/\\]|~(?:[\/\\].*)?|\$(?:env:)?(?:home|userprofile)|[a-z]:[\/\\]?|\.\.(?:[\/\\].*)?|\*|\.[\/\\]\*)$/i;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i].trim();
    if (!/\b(?:Remove-Item|ri|rd|rmdir)\b/i.test(seg)) continue;
    const tokens = (seg.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [])
      .map(function (t) { return t.replace(/^['"]|['"]$/g, ''); });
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
  if (!rel.startsWith('.asc/') && !rel.startsWith('.agents/')) return null;
  if (fs.existsSync(resolvedTarget)) return null;
  if (resolveProjectProfile(root).profile !== 'team-guest') return null;
  return '[ASC Zero-Footprint] Repository detected as team-guest. Confirm creating new repo-root ' + rel + ' instead of using out-of-repo config.';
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

function extractDeps(text, pattern) {
  const matches = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    matches.push(match[1]);
  }
  return matches;
}

function extractCommandDeps(command) {
  const installRegex = /(?:npm|yarn|pnpm|bun|ascx|pip3?|uv|poetry|cargo|gem|bundle)\s+(?:install|i|add|get)(?:\s+[^\s]+)*/i;
  if (!installRegex.test(command)) return [];

  const parts = command.split(/\s+/);
  const pkgIndex = parts.findIndex(p => ['install', 'i', 'add'].includes(p.toLowerCase()));
  if (pkgIndex === -1 || pkgIndex >= parts.length - 1) return [];

  const rawArgs = parts.slice(pkgIndex + 1);
  const deps = [];
  for (const arg of rawArgs) {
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

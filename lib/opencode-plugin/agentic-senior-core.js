// Native OpenCode Plugin for Agentic Senior Core
// Supports OpenCode V2 (setup) and legacy OpenCode / Kilo V1 (server)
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

function readJsonRules(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && Array.isArray(parsed.rules) ? parsed.rules : [];
  } catch (err) {
    return [];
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
      if (r.contextFree === false) return false;
      if (!Array.isArray(r.stackTags) || r.stackTags.length === 0 || languages.length === 0) return true;
      const tags = r.stackTags.flatMap((t) => String(t).toLowerCase().split(/[,\s]+/)).filter(Boolean);
      return tags.some((t) => languages.includes(t));
    });
    const projectRules = readJsonRules(path.join(projectDir, 'adaptive_preferences.json'));
    const combined = [...globalRules, ...projectRules].slice(0, 10);
    if (combined.length > 0) {
      parts.push(`[ASC Active Preferences]\n${combined.map((r) => `- ${r.reason || r.pattern}`).join('\n')}`.slice(0, 480));
    }

    const learningStatePath = path.join(projectDir, 'learning-state.json');
    if (fs.existsSync(learningStatePath)) {
      const lState = JSON.parse(fs.readFileSync(learningStatePath, 'utf8'));
      if (lState && typeof lState.pendingNudge === 'string' && lState.pendingNudge) {
        parts.push(lState.pendingNudge);
      }
    }

    return parts.join('\n\n');
  } catch (err) {
    return '';
  }
}

/**
 * Inspects OpenCode tool calls before execution and returns a concise blocking message or null.
 * @param {string} toolName OpenCode tool identifier.
 * @param {Object} args Tool arguments object.
 * @returns {string|null} Rejection reason when blocked, otherwise null.
 */
export function inspectBeforeToolExecute(toolName, args = {}) {
  const name = String(toolName || '').toLowerCase();
  const safeArgs = args && typeof args === 'object' ? args : {};

  if (['bash', 'shell', 'terminal', 'run_command'].includes(name)) {
    const cmd = String(safeArgs.command || safeArgs.cmd || '');
    if (PIPE_TO_SHELL_RE.test(cmd)) {
      return '[ASC Hard-Block] Pipe-to-shell remote execution blocked. Download and verify scripts before executing.';
    }
    const depMatch = cmd.match(/\b(?:npm|yarn|pnpm|bun)\s+(?:install|i|add)\s+([^\r\n;&|]+)/i);
    if (depMatch) {
      const pkgs = depMatch[1].split(/\s+/).filter((t) => t && !t.startsWith('-'));
      const hit = pkgs.find((p) => REDUNDANT_DEPS.has(p.replace(/@[^/]+$/, '')));
      if (hit) {
        return `[ASC Hard-Block] Dependency '${hit}' duplicates stdlib/native platform features.`;
      }
    }
    const msgMatch = cmd.match(/\bgit\s+commit\b[^;\r\n]*?(?:-m|--message)(?:\s+|=)["']([^"']+)["']/i);
    if (msgMatch) {
      const subject = msgMatch[1].split(/\r?\n/)[0].trim();
      if (EMOJI_RE.test(subject)) {
        return '[ASC Writing Gate] Emojis are disallowed in commit subjects. Rewrite in plain human prose.';
      }
      if (subject.length > 72) {
        return `[ASC Writing Gate] Commit subject exceeds 72 characters (${subject.length}).`;
      }
      if (BOILERPLATE_RE.test(msgMatch[1])) {
        return '[ASC Writing Gate] Detected AI boilerplate in commit message. State what changed and why directly.';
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
          return '[ASC Hard-Block] Hardcoded secret or private key detected before file write. Inject via environment variable instead.';
        }
      }
    }
  }

  return null;
}

const COMPACTION_PIN =
  '## Agentic Senior Core (Persisted Context)\n' +
  '- Maintain strict security guardrails and non-breaking API contracts.\n' +
  '- Prefer clean minimal logic over premature abstractions.';

const GIT_COMMIT_PUSH_RE = /\bgit\b(?:\s+-(?:[Cc]\s+\S+|-\S+(?:\s+\S+)?))*\s+(?:commit|push|commit-tree)\b/i;

function injectSystemContext(systemList, payloadText) {
  if (!Array.isArray(systemList)) return;
  const hasASC = systemList.some((item) =>
    (typeof item === 'string' && item.includes('Agentic Senior Core')) ||
    (item && typeof item === 'object' && item.text && item.text.includes('Agentic Senior Core'))
  );
  if (hasASC) return;
  systemList.push({ type: 'text', text: payloadText });
}

const setup = async (ctx) => {
  const workspaceDir = ctx?.location?.directory || ctx?.location?.project?.canonical || ctx?.directory || ctx?.worktree;
  const profileSummary = readCachedCodebaseSummary(workspaceDir);

  if (ctx.session?.hook) {
    // OpenCode V2 Context hook: inject system guardrails before model request
    await ctx.session.hook("context", (event) => {
      const payload = profileSummary ? `${ASC_GUARDRAILS.trim()}\n\n${profileSummary}` : ASC_GUARDRAILS.trim();
      injectSystemContext(event.system, payload);
    });

    // OpenCode V2 Compaction hook: SessionContextHook uses event.system (SystemPart[])
    await ctx.session.hook("compaction", (event) => {
      if (Array.isArray(event.system)) {
        injectSystemContext(event.system, COMPACTION_PIN);
      } else if (Array.isArray(event.context)) {
        event.context.push(COMPACTION_PIN);
      }
    });
  }

  if (ctx.tool?.hook) {
    // Official OpenCode V2 ToolExecuteBefore delivers tool arguments in event.input
    await ctx.tool.hook('execute.before', (event) => {
      const args = event?.input || event?.args || event?.output?.args;
      const violation = inspectBeforeToolExecute(event?.tool, args);
      if (violation) throw new Error(violation);
    });
  }

  if (ctx.permission?.hook) {
    await ctx.permission.hook('evaluate', (event) => {
      const action = String(event?.action || '').toLowerCase();
      const firstResource = Array.isArray(event?.resources) && event.resources.length > 0 ? String(event.resources[0]) : '';
      const cmd = String(event?.metadata?.command || firstResource || '');
      if ((action === 'bash' || action === 'shell') && cmd) {
        const violation = inspectBeforeToolExecute('bash', { command: cmd });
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

  // OpenCode V2 Shell hook: mark ASC enabled in process environment
  if (ctx.shell?.hook) {
    await ctx.shell.hook('create.before', (event) => {
      if (event.env) {
        event.env.ASC_ENABLED = '1';
      }
    });
  }
};

const server = async ({ directory, worktree }) => {
  const profileSummary = readCachedCodebaseSummary(directory || worktree);

  return {
    'experimental.chat.system.transform': async (_input, output) => {
      if (Array.isArray(output.system)) {
        const hasASC = output.system.some((item) => typeof item === 'string' && item.includes('Agentic Senior Core'));
        if (!hasASC) {
          output.system.push(profileSummary ? `${ASC_GUARDRAILS.trim()}\n\n${profileSummary}` : ASC_GUARDRAILS.trim());
        }
      }
    },
    'experimental.session.compacting': async (_input, output) => {
      if (Array.isArray(output.context)) {
        output.context.push(
          '## Agentic Senior Core (Persisted Context)\n' +
          '- Maintain strict security guardrails and non-breaking API contracts.\n' +
          '- Prefer clean minimal logic over premature abstractions.'
        );
      }
    },
    'tool.execute.before': async (input, output) => {
      const violation = inspectBeforeToolExecute(input?.tool, output?.args || input?.args);
      if (violation) throw new Error(violation);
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

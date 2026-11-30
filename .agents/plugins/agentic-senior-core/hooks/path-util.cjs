const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');

function getAscConfigRoot(env = process.env, platform = process.platform) {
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

function normalizeFsPathForHash(targetPath, platform = process.platform) {
  const forward = String(targetPath || '').replace(/\\/g, '/').replace(/\/+$/, '') || '/';
  const isWin = platform === 'win32' || /^[a-zA-Z]:\//.test(forward);
  return isWin ? forward.toLowerCase() : forward;
}

const POSIX_TEMP_ROOTS = ['/tmp', '/var/tmp', '/private/tmp', '/private/var/folders', '/dev/shm'];

function isUnderTempRoot(candidate, tmpRoots, caseInsensitive) {
  const norm = caseInsensitive ? candidate.toLowerCase() : candidate;
  for (let i = 0; i < tmpRoots.length; i++) {
    const root = caseInsensitive ? tmpRoots[i].toLowerCase() : tmpRoots[i];
    if (!root) continue;
    if (norm === root || norm.startsWith(root + '/')) return true;
  }
  if (norm.includes('/appdata/local/temp/') || norm.endsWith('/appdata/local/temp')) {
    return true;
  }
  return false;
}

/**
 * Returns true when projectPath points to an OS/process temp workspace so ephemeral
 * test directories never leave orphan hash folders in ~/.config/agentic-senior-core/projects/.
 */
function isTempWorkspacePath(projectPath, platform = process.platform) {
  if (!projectPath || typeof projectPath !== 'string') return false;
  const rawForward = projectPath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!rawForward) return false;

  const caseInsensitive = platform === 'win32' || platform === 'darwin';
  if (rawForward.startsWith('/') && isUnderTempRoot(rawForward, POSIX_TEMP_ROOTS, caseInsensitive)) {
    return true;
  }

  const resolved = path.resolve(projectPath);
  const candidates = [resolved];
  try {
    if (fs.existsSync(resolved)) {
      candidates.push(fs.realpathSync(resolved));
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-path] realpathSync failed: ' + err.message + '\n');
    }
  }

  const tmpRoots = [...POSIX_TEMP_ROOTS];
  const sysTmp = os.tmpdir();
  if (sysTmp) {
    tmpRoots.push(sysTmp.replace(/\\/g, '/').replace(/\/+$/, ''));
    try {
      if (fs.existsSync(sysTmp)) {
        tmpRoots.push(fs.realpathSync(sysTmp).replace(/\\/g, '/').replace(/\/+$/, ''));
      }
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write('[asc-path] tmpdir realpathSync failed: ' + err.message + '\n');
      }
    }
  }

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i].replace(/\\/g, '/').replace(/\/+$/, '');
    if (isUnderTempRoot(cand, tmpRoots, caseInsensitive)) return true;
  }
  return false;
}

function shouldPersistProjectStore(projectPath, env = process.env) {
  if (env && typeof env.ASC_CONFIG_HOME === 'string' && env.ASC_CONFIG_HOME.trim()) {
    return true;
  }
  if (env && env.NODE_TEST_CONTEXT) {
    return false;
  }
  return !isTempWorkspacePath(projectPath);
}

/**
 * Normalizes a git remote URL into a credential-free canonical identifier.
 * Strips embedded user:pass@ credentials before hashing so secrets never enter keys.
 */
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
    if (scpMatch) {
      u = scpMatch[1] + '/' + scpMatch[2];
    }
  }
  return u
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .toLowerCase()
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
}

function readOriginUrlFromGitConfig(configPath) {
  try {
    if (!fs.existsSync(configPath)) return '';
    const lines = fs.readFileSync(configPath, 'utf8').split(/\r?\n/);
    let inOrigin = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#') || line.startsWith(';')) continue;
      if (line.startsWith('[')) {
        inOrigin = /^\[\s*remote\s+"origin"\s*\]$/i.test(line);
        continue;
      }
      if (inOrigin) {
        const m = line.match(/^url\s*=\s*(.+)$/i);
        if (m) return m[1].trim();
      }
    }
  } catch (_) {}
  return '';
}

function findGitDirs(startDir) {
  let dir = path.resolve(startDir || process.cwd());
  for (let depth = 0; depth < 15; depth++) {
    const dotGit = path.join(dir, '.git');
    try {
      if (fs.existsSync(dotGit)) {
        const st = fs.statSync(dotGit);
        if (st.isDirectory()) return { gitDir: dotGit, commonDir: dotGit };
        if (st.isFile()) {
          const content = fs.readFileSync(dotGit, 'utf8');
          const m = content.match(/^gitdir:\s*(.+)$/im);
          if (m) {
            const rawGitDir = m[1].trim();
            const gitDir = path.isAbsolute(rawGitDir) ? path.resolve(rawGitDir) : path.resolve(dir, rawGitDir);
            let commonDir = gitDir;
            const commonDirFile = path.join(gitDir, 'commondir');
            if (fs.existsSync(commonDirFile)) {
              const cdRaw = fs.readFileSync(commonDirFile, 'utf8').trim();
              if (cdRaw) {
                commonDir = path.isAbsolute(cdRaw) ? path.resolve(cdRaw) : path.resolve(gitDir, cdRaw);
              }
            }
            return { gitDir, commonDir };
          }
        }
      }
    } catch (_) {}
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return { gitDir: '', commonDir: '' };
}

function findGitCommonDir(startDir) {
  return findGitDirs(startDir).commonDir;
}

/**
 * Resolves ordered Repo Identity candidates from highest to lowest priority
 * (`remote` -> `git-common-dir` -> `path`) without spawning git subprocesses.
 */
function resolveRepoIdentityChain(projectPath) {
  const resolved = path.resolve(projectPath || process.cwd());
  const chain = [];
  const commonDir = findGitCommonDir(resolved);
  if (commonDir) {
    const originUrl = readOriginUrlFromGitConfig(path.join(commonDir, 'config'));
    const normalizedRemote = normalizeRemoteUrl(originUrl);
    if (normalizedRemote) {
      const key = 'remote:' + normalizedRemote;
      chain.push({
        hash: crypto.createHash('sha256').update(key).digest('hex').substring(0, 16),
        source: 'remote',
        key,
      });
    }
    const normCommon = normalizeFsPathForHash(path.resolve(commonDir));
    const gitKey = 'git:' + normCommon;
    chain.push({
      hash: crypto.createHash('sha256').update(gitKey).digest('hex').substring(0, 16),
      source: 'git-common-dir',
      key: gitKey,
    });
  }
  const normalizedPath = normalizeFsPathForHash(resolved);
  chain.push({
    hash: crypto.createHash('sha256').update(normalizedPath).digest('hex').substring(0, 16),
    source: 'path',
    key: normalizedPath,
  });
  return chain;
}

/**
 * Resolves a stable Repo Identity Key without spawning git subprocesses (< 0.5ms):
 * 1) normalized remote.origin.url (credential-free)
 * 2) git common-dir path (shared across local git worktrees)
 * 3) normalized workspace path (non-git fallback)
 */
function resolveRepoIdentity(projectPath) {
  return resolveRepoIdentityChain(projectPath)[0];
}

function getProjectHash(projectPath) {
  return resolveRepoIdentity(projectPath).hash;
}

/**
 * Migrates out-of-repo project config once when a project advances from `path` -> `git-common-dir` -> `remote`.
 * Skips temp workspaces unless ASC_CONFIG_HOME is explicitly set to keep disk footprints zero.
 */
function migrateLegacyProjectConfigDir(projectPath) {
  const chain = resolveRepoIdentityChain(projectPath);
  const projectsRoot = path.join(getAscConfigRoot(), 'projects');
  const currentDir = path.join(projectsRoot, chain[0].hash);

  if (chain.length <= 1 || !shouldPersistProjectStore(projectPath) || fs.existsSync(currentDir)) {
    return { migrated: false, dir: currentDir };
  }

  for (let i = 1; i < chain.length; i++) {
    const fallbackDir = path.join(projectsRoot, chain[i].hash);
    try {
      if (!fs.existsSync(fallbackDir)) continue;
      if (!fs.statSync(fallbackDir).isDirectory()) continue;
      if (fs.readdirSync(fallbackDir).length === 0) continue;

      fs.mkdirSync(projectsRoot, { recursive: true });
      try {
        fs.renameSync(fallbackDir, currentDir);
      } catch (renameErr) {
        if (process.env.ASC_DEBUG === '1') {
          process.stderr.write('[asc-path] renameSync fallback to copy: ' + renameErr.message + '\n');
        }
        fs.cpSync(fallbackDir, currentDir, { recursive: true });
        try {
          fs.rmSync(fallbackDir, { recursive: true, force: true });
        } catch (rmErr) {
          if (process.env.ASC_DEBUG === '1') {
            process.stderr.write('[asc-path] legacy dir cleanup failed: ' + rmErr.message + '\n');
          }
        }
      }
      return { migrated: true, from: fallbackDir, dir: currentDir };
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write('[asc-path] project dir migration failed: ' + err.message + '\n');
      }
    }
  }

  return { migrated: false, dir: currentDir };
}

function getProjectConfigDir(projectPath) {
  return migrateLegacyProjectConfigDir(projectPath).dir;
}

/**
 * Computes a stable path for the workflow gate file based on the project path.
 * Normalizes the path (resolves absolute, lowercase, forward slashes, no trailing slash)
 * to ensure identical hashes regardless of OS path separator or drive letter casing.
 *
 * @param {string} projectPath - The root path of the project.
 * @returns {string} Absolute path to the global workflow gate JSON file.
 */
function getWorkflowGatePath(projectPath) {
  return path.join(getAscConfigRoot(), 'gates', `${getProjectHash(projectPath)}.json`);
}

/**
 * Detects whether a hook stdin payload originates from Antigravity (App, CLI, or IDE).
 */
function isAntigravityPayload(data) {
  if (!data || typeof data !== 'object') return false;
  return Boolean(
    data.toolCall ||
    Array.isArray(data.workspacePaths) ||
    typeof data.transcriptPath === 'string' ||
    typeof data.invocationNum === 'number' ||
    typeof data.executionNum === 'number'
  );
}

const EXPLICIT_HOSTS = new Set(['antigravity', 'claude', 'codex', 'cursor', 'copilot']);

/**
 * Reads an explicit `--host=<name>` flag from CLI args so host routing never relies
 * solely on ambient environment variables when manifests declare their host directly.
 */
function resolveExplicitHost(argv = process.argv) {
  if (!Array.isArray(argv)) return '';
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i] || '');
    if (arg.startsWith('--host=')) {
      const candidate = arg.slice(7).trim().toLowerCase();
      if (EXPLICIT_HOSTS.has(candidate)) return candidate;
    }
  }
  return '';
}

const CURSOR_HOOK_EVENTS = new Set([
  'sessionStart',
  'beforeShellExecution',
  'afterFileEdit',
  'preToolUse',
  'postToolUse',
  'stop',
  'beforeReadFile',
]);

/**
 * Detects whether a hook stdin payload originates from Cursor agent hooks.
 */
function isCursorPayload(data) {
  if (!data || typeof data !== 'object') return false;
  if (isAntigravityPayload(data)) return false;
  return Boolean(
    Array.isArray(data.workspace_roots) ||
    (typeof data.hook_event_name === 'string' && CURSOR_HOOK_EVENTS.has(data.hook_event_name))
  );
}

/**
 * Resolves the active user workspace directory from hook stdin JSON.
 * Antigravity executes hooks with cwd set to the directory containing hooks.json,
 * so workspacePaths[0] or toolCall.args.Cwd must take precedence over process.cwd().
 */
function resolveWorkspaceRoot(data) {
  if (data && typeof data === 'object') {
    if (data.toolCall && data.toolCall.args && typeof data.toolCall.args.Cwd === 'string' && data.toolCall.args.Cwd.trim()) {
      return path.resolve(data.toolCall.args.Cwd);
    }
    if (Array.isArray(data.workspacePaths) && data.workspacePaths.length > 0 && typeof data.workspacePaths[0] === 'string' && data.workspacePaths[0].trim()) {
      return path.resolve(data.workspacePaths[0]);
    }
    if (Array.isArray(data.workspace_roots) && data.workspace_roots.length > 0 && typeof data.workspace_roots[0] === 'string' && data.workspace_roots[0].trim()) {
      return path.resolve(data.workspace_roots[0]);
    }
    if (typeof data.cwd === 'string' && data.cwd.trim()) {
      return path.resolve(data.cwd);
    }
  }
  return process.cwd();
}

/**
 * Normalizes file edit/write tool calls across Antigravity (edit_file, write_file,
 * replace_file_content, multi_replace_file_content, write_to_file) and Claude/Codex/Copilot (Edit, Write).
 */
function normalizeEditToolCall(toolName, rawArgs) {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const name = String(toolName || '');

  if (name === 'edit_file') {
    return {
      canonicalTool: 'Edit',
      filePath: args.Path || args.file_path || '',
      newContent: args.Replacement || '',
      oldContent: args.Target || '',
    };
  }

  if (name === 'replace_file_content') {
    return {
      canonicalTool: 'Edit',
      filePath: args.TargetFile || args.file_path || '',
      newContent: args.ReplacementContent || '',
      oldContent: args.TargetContent || '',
    };
  }

  if (name === 'multi_replace_file_content') {
    const chunks = Array.isArray(args.ReplacementChunks) ? args.ReplacementChunks : [];
    return {
      canonicalTool: 'Edit',
      filePath: args.TargetFile || args.file_path || '',
      newContent: chunks.length > 0
        ? chunks.map(function (c) { return (c && c.ReplacementContent) || ''; }).join('\n')
        : (args.ReplacementContent || ''),
      oldContent: chunks.length > 0
        ? chunks.map(function (c) { return (c && c.TargetContent) || ''; }).join('\n')
        : (args.TargetContent || ''),
    };
  }

  if (name === 'Edit') {
    return {
      canonicalTool: 'Edit',
      filePath: args.file_path || args.path || args.TargetFile || args.Path || '',
      newContent: args.new_string || args.ReplacementContent || args.Replacement || args.content || '',
      oldContent: args.old_string || args.TargetContent || args.Target || '',
    };
  }

  if (name === 'MultiEdit') {
    const edits = Array.isArray(args.edits) ? args.edits : [];
    return {
      canonicalTool: 'Edit',
      filePath: args.file_path || args.path || '',
      newContent: edits.map(function (e) { return (e && e.new_string) || ''; }).join('\n'),
      oldContent: edits.map(function (e) { return (e && e.old_string) || ''; }).join('\n'),
    };
  }

  if (name === 'NotebookEdit') {
    return {
      canonicalTool: args.edit_mode === 'insert' ? 'Write' : 'Edit',
      filePath: args.notebook_path || args.file_path || '',
      newContent: args.new_source || '',
      oldContent: '',
    };
  }

  if (name === 'StrReplace') {
    return {
      canonicalTool: 'Edit',
      filePath: args.path || args.file_path || '',
      newContent: args.new_string || '',
      oldContent: args.old_string || '',
    };
  }

  if (name === 'write_file') {
    return {
      canonicalTool: 'Write',
      filePath: args.Path || args.file_path || '',
      newContent: args.Content || args.content || '',
      oldContent: '',
    };
  }

  if (name === 'write_to_file') {
    return {
      canonicalTool: 'Write',
      filePath: args.TargetFile || args.file_path || '',
      newContent: args.CodeContent || args.content || '',
      oldContent: '',
    };
  }

  if (name === 'Write') {
    return {
      canonicalTool: 'Write',
      filePath: args.file_path || args.path || args.TargetFile || args.Path || '',
      newContent: args.content || args.CodeContent || args.Content || '',
      oldContent: '',
    };
  }

  if (name === 'apply_patch') {
    const patchText = typeof rawArgs === 'string'
      ? rawArgs
      : String(args.command || args.patch || args.input || args.content || '');
    const fileMatch = patchText.match(/^\*\*\*\s+(Update|Add)\s+File:\s+(.+)$/m);
    const filePath = fileMatch ? fileMatch[2].trim() : (args.file_path || args.path || '');
    const lines = patchText.split(/\r?\n/);
    const addedLines = [];
    const removedLines = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('+') && !line.startsWith('+++')) {
        addedLines.push(line.slice(1));
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        removedLines.push(line.slice(1));
      }
    }
    return {
      canonicalTool: fileMatch && fileMatch[1] === 'Add' ? 'Write' : 'Edit',
      filePath,
      newContent: addedLines.join('\n'),
      oldContent: removedLines.join('\n'),
    };
  }

  return null;
}

/**
 * Detects whether a hook runs inside Claude Code (and not Antigravity/Cursor/Codex/Copilot).
 */
function isClaudeCodeContext(data) {
  if (isAntigravityPayload(data) || isCursorPayload(data)) return false;
  if (process.env.COPILOT_PLUGIN_DATA || process.env.PLUGIN_DATA || process.env.CODEX_HOME) return false;
  return Boolean(process.env.CLAUDE_PLUGIN_ROOT || process.env.CLAUDE_PLUGIN_DATA || process.env.CLAUDE_PROJECT_DIR);
}

// Omit metadata: agy 1.5.18 utils.scrubMessage panics on string values inside systemMessage.metadata.
function makeSystemMessageStep(text) {
  return {
    systemMessage: {
      systemMessage: String(text || ''),
    },
  };
}

module.exports = {
  getAscConfigRoot,
  normalizeFsPathForHash,
  isTempWorkspacePath,
  shouldPersistProjectStore,
  normalizeRemoteUrl,
  findGitDirs,
  findGitCommonDir,
  resolveRepoIdentityChain,
  resolveRepoIdentity,
  getProjectHash,
  migrateLegacyProjectConfigDir,
  getProjectConfigDir,
  getWorkflowGatePath,
  resolveExplicitHost,
  isAntigravityPayload,
  isCursorPayload,
  isClaudeCodeContext,
  resolveWorkspaceRoot,
  normalizeEditToolCall,
  makeSystemMessageStep,
};

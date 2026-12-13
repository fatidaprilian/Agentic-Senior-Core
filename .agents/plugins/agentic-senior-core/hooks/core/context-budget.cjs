// Deterministic 3-phase session context budget and PreToolUse auto-wrap planner.

const fs = require('fs');
const path = require('path');
const { getProjectConfigDir, shouldPersistProjectStore } = require('../path-util.cjs');

const SHORT_MAX_CALLS = 11;
const SHORT_MAX_TRANSCRIPT_BYTES = 120 * 1024;
const MEDIUM_MAX_CALLS = 34;
const MEDIUM_MAX_TRANSCRIPT_BYTES = 350 * 1024;
const MAX_BUDGET_FILES = 10;
const BUDGET_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const SHELL_OPERATOR_RE = /(?:[|&;<>`]|[\r\n]|\$\()/;
const ENV_PREFIX_RE = /^[A-Za-z_][A-Za-z0-9_]*=\S/;
const WRAPPABLE_CMD_RE = /^(?:git\s+(?:status|diff)|npm\s+(?:test|run\s+build|install|i|ci)|yarn(?:\s+install)?|pnpm\s+(?:install|i)|rg|tsc|npx\s+tsc|pytest|(?:python|python3|py)\s+-m\s+pytest|go\s+test|cargo\s+test|curl|node\s+(?!-e\b|--eval\b)\S+)(?:\s|$)/;

function sanitizeSessionId(sessionId) {
  const clean = String(sessionId || 'default').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 64);
  return clean || 'default';
}

function readTranscriptSize(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return 0;
  try {
    return fs.statSync(transcriptPath).size || 0;
  } catch (err) {
    if (err && err.code !== 'ENOENT' && process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-budget] stat transcript failed: ' + err.message + '\n');
    }
    return 0;
  }
}

function pruneOldBudgetFiles(budgetDir) {
  try {
    const names = fs.readdirSync(budgetDir).filter((n) => n.endsWith('.json'));
    const now = Date.now();
    const entries = [];
    for (let i = 0; i < names.length; i++) {
      const fullPath = path.join(budgetDir, names[i]);
      try {
        const st = fs.statSync(fullPath);
        if (now - st.mtimeMs > BUDGET_TTL_MS) {
          fs.unlinkSync(fullPath);
          continue;
        }
        entries.push({ fullPath, mtimeMs: st.mtimeMs });
      } catch (err) {
        if (process.env.ASC_DEBUG === '1') {
          process.stderr.write('[asc-budget] prune stat failed: ' + err.message + '\n');
        }
      }
    }
    if (entries.length > MAX_BUDGET_FILES) {
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (let i = 0; i < entries.length - MAX_BUDGET_FILES; i++) {
        try { fs.unlinkSync(entries[i].fullPath); } catch (_) {}
      }
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT' && process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-budget] prune readdir failed: ' + err.message + '\n');
    }
  }
}

function computeBudgetPhase(toolCalls, transcriptBytes, compacted) {
  if (compacted || toolCalls > MEDIUM_MAX_CALLS || transcriptBytes >= MEDIUM_MAX_TRANSCRIPT_BYTES) {
    return 'long';
  }
  if (toolCalls > SHORT_MAX_CALLS || transcriptBytes >= SHORT_MAX_TRANSCRIPT_BYTES) {
    return 'medium';
  }
  return 'short';
}

function resolveSessionBudgetState({
  workspaceRoot = process.cwd(),
  sessionId = '',
  transcriptPath = '',
  increment = true,
  markCompacted = false,
} = {}) {
  const transcriptBytes = readTranscriptSize(transcriptPath);
  const canPersist = Boolean(sessionId && workspaceRoot && shouldPersistProjectStore(workspaceRoot));
  let state = { toolCalls: 0, compacted: false };
  let stateFile = '';

  if (canPersist) {
    const budgetDir = path.join(getProjectConfigDir(workspaceRoot), 'session-budget');
    stateFile = path.join(budgetDir, sanitizeSessionId(sessionId) + '.json');
    try {
      if (fs.existsSync(stateFile)) {
        const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          state.toolCalls = Number.isFinite(parsed.toolCalls) ? parsed.toolCalls : 0;
          state.compacted = Boolean(parsed.compacted);
        }
      }
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write('[asc-budget] read state failed: ' + err.message + '\n');
      }
    }
  }

  if (increment) state.toolCalls += 1;
  if (markCompacted) state.compacted = true;

  if (canPersist && stateFile) {
    try {
      const budgetDir = path.dirname(stateFile);
      fs.mkdirSync(budgetDir, { recursive: true });
      fs.writeFileSync(stateFile, JSON.stringify({
        toolCalls: state.toolCalls,
        compacted: state.compacted,
        updatedAt: new Date().toISOString(),
      }), 'utf8');
      pruneOldBudgetFiles(budgetDir);
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write('[asc-budget] write state failed: ' + err.message + '\n');
      }
    }
  }

  return {
    phase: computeBudgetPhase(state.toolCalls, transcriptBytes, state.compacted),
    toolCalls: state.toolCalls,
    transcriptBytes,
    compacted: state.compacted,
  };
}

function isAutoWrappableShellCommand(command) {
  const trimmed = String(command || '').trim();
  if (!trimmed) return false;
  if (/^ascx(?:\s|$)/i.test(trimmed)) return false;
  if (SHELL_OPERATOR_RE.test(trimmed)) return false;
  if (ENV_PREFIX_RE.test(trimmed)) return false;
  if (!WRAPPABLE_CMD_RE.test(trimmed)) return false;
  if (/^curl\b/i.test(trimmed) && /(?:^|\s)(?:-o|-O|--output(?:=|\s|$))/.test(trimmed)) {
    return false;
  }
  return true;
}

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

function evaluateCommandRewrite({ command, budgetPhase = 'short', env = process.env } = {}) {
  if (env && env.ASC_AUTO_WRAP === '0') {
    return { rewrite: false, reason: 'auto-wrap disabled' };
  }
  if (env && env.ASC_CACHE_SAFE === '1') {
    return { rewrite: false, reason: 'cache-safe mode' };
  }
  if (!isAscxAvailableInPath(env)) {
    return { rewrite: false, reason: 'ascx not in PATH' };
  }
  const envOverride = String((env && env.ASCX_BUDGET_PHASE) || '').toLowerCase();
  const effectivePhase = (envOverride === 'short' || envOverride === 'medium' || envOverride === 'long')
    ? envOverride
    : budgetPhase;
  if (effectivePhase === 'short') {
    return { rewrite: false, reason: 'short-session passthrough' };
  }
  if (!isAutoWrappableShellCommand(command)) {
    return { rewrite: false, reason: 'not wrappable' };
  }
  return {
    rewrite: true,
    budgetPhase: effectivePhase,
    rewrittenCommand: 'ascx ' + String(command).trim(),
  };
}

module.exports = {
  resolveSessionBudgetState,
  isAutoWrappableShellCommand,
  evaluateCommandRewrite,
  computeBudgetPhase,
  isAscxAvailableInPath,
};

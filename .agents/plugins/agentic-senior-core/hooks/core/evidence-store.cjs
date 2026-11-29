// Zero-dependency Priority #5 Evidence Log, 3-Outcome Evaluator, Auto-Tuning & Learning Store.
// Strictly project-isolated by default under $ASC_CONFIG_HOME/projects/<repoHash>/ (< 2ms hook overhead).

const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  getAscConfigRoot,
  getProjectHash,
  getProjectConfigDir,
  resolveRepoIdentity,
  shouldPersistProjectStore,
} = require('../path-util.cjs');
const { addAllowedDependency } = require('../project-profile.cjs');

const MAX_EVIDENCE_LINES = 2000;
const MAX_EVIDENCE_BYTES = 245760;
const ROTATION_CHECK_INTERVAL = 50;
const MIN_CONFIRMED_SAMPLE = 5;
const CONSECUTIVE_OVERRIDE_DEMOTE = 3;
const DEFAULT_TUNING_WINDOW_DAYS = 60;
const NUDGE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const NUDGE_DISMISS_DAYS = 14;
const MAX_FROZEN_PREFS_CHARS = 900;
const BLOCK_DEMOTE_THRESHOLD = 0.15;
const ADVISORY_TIGHTEN_THRESHOLD = 0.30;
const AUTO_ALLOWLIST_THRESHOLD = 3;
const MAX_RECENT_TRACKED_FILES = 20;

const ALLOWED_EVENT_KINDS = new Set(['hook_hit', 'hook_outcome', 'git_revert', 'explicit_correction']);
const ALLOWED_OUTCOMES = new Set(['confirmed_fix', 'explicit_override', 'unaddressed']);
const PROTECTED_SECURITY_RULES = new Set([
  'pre-write-secret',
  'shell-pipe-to-shell',
  'git-clone-insecure',
  'sec-sql-injection',
  'sec-command-injection',
  'sec-xss',
  'sec-eval',
  'sec-hardcoded-secret',
]);

const appendCounters = new Map();

function debugLog(context, err) {
  if (process.env.ASC_DEBUG === '1') {
    process.stderr.write(`[asc-evidence] ${context}: ${err && err.message ? err.message : String(err)}\n`);
  }
}

function isProtectedSecurityRule(ruleId) {
  const id = String(ruleId || '').trim();
  return PROTECTED_SECURITY_RULES.has(id) || /^sec-/i.test(id);
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch (err) {
    debugLog('readJsonSafe', err);
    return fallback;
  }
}

function writeJsonSafe(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
}

function getGlobalLearningConfigPath() {
  return path.join(getAscConfigRoot(), 'learning-config.json');
}

function getLearningStatePath(workspaceRoot) {
  return path.join(getProjectConfigDir(workspaceRoot), 'learning-state.json');
}

function defaultLearningState() {
  return {
    version: '1.0.0',
    autoDemotedRules: [],
    candidateDisableRules: [],
    disabledRules: [],
    shadowRules: [],
    autoAllowlistedTargets: [],
    recentHitsByFile: {},
    pendingNudge: '',
    pendingNudgeKey: '',
    dismissedNudgeKeys: {},
    nudgeCooldowns: {},
  };
}

function loadLearningState(workspaceRoot) {
  const raw = readJsonSafe(getLearningStatePath(workspaceRoot), {});
  return Object.assign(defaultLearningState(), raw);
}

function saveLearningState(workspaceRoot, updaterOrNext) {
  const current = loadLearningState(workspaceRoot);
  const next = typeof updaterOrNext === 'function'
    ? updaterOrNext(current)
    : Object.assign({}, current, updaterOrNext);
  writeJsonSafe(getLearningStatePath(workspaceRoot), next);
  return next;
}

function getLearningMode(workspaceRoot) {
  const envMode = String(process.env.ASC_LEARN_MODE || '').trim().toLowerCase();
  if (envMode === 'off' || envMode === 'ephemeral' || envMode === 'on') {
    return envMode;
  }
  const projectState = loadLearningState(workspaceRoot);
  if (typeof projectState.enabled === 'boolean') {
    return projectState.enabled ? 'on' : 'off';
  }
  const globalCfg = readJsonSafe(getGlobalLearningConfigPath(), {});
  if (typeof globalCfg.enabled === 'boolean') {
    return globalCfg.enabled ? 'on' : 'off';
  }
  return 'on';
}

function isLearningEnabled(workspaceRoot) {
  return getLearningMode(workspaceRoot) !== 'off';
}

function setLearningEnabled(workspaceRoot, enabled, { global = false } = {}) {
  const flag = Boolean(enabled);
  if (global) {
    const cfgPath = getGlobalLearningConfigPath();
    const prev = readJsonSafe(cfgPath, {});
    writeJsonSafe(cfgPath, Object.assign({}, prev, { enabled: flag, updatedAt: new Date().toISOString() }));
    return { scope: 'global', enabled: flag, path: cfgPath };
  }
  const updated = saveLearningState(workspaceRoot, { enabled: flag, updatedAt: new Date().toISOString() });
  return { scope: 'project', enabled: updated.enabled, path: getLearningStatePath(workspaceRoot) };
}

function getEphemeralEvidencePath(workspaceRoot) {
  const sessionId = String(process.env.ASC_SESSION_ID || process.ppid || '0').replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(os.tmpdir(), `asc-ephemeral-${getProjectHash(workspaceRoot)}-${sessionId}.jsonl`);
}

function getEvidencePath(workspaceRoot) {
  if (getLearningMode(workspaceRoot) === 'ephemeral') {
    return getEphemeralEvidencePath(workspaceRoot);
  }
  return path.join(getProjectConfigDir(workspaceRoot), 'evidence.jsonl');
}

function clearEphemeralEvidence(workspaceRoot) {
  const ephPath = getEphemeralEvidencePath(workspaceRoot);
  try {
    if (fs.existsSync(ephPath)) fs.unlinkSync(ephPath);
    appendCounters.delete(ephPath);
  } catch (err) {
    debugLog('clearEphemeralEvidence', err);
  }
}

function sanitizeText(value, maxLen) {
  return String(value || '')
    .replace(/https?:\/\/[^@\s/]+@/gi, 'https://[REDACTED]@')
    .replace(/\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|npm_[A-Za-z0-9_]{20,}|xox[baprs]-[^\s]+)\b/g, '[REDACTED]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeStackTags(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  const tags = new Set();
  for (let i = 0; i < rawTags.length; i++) {
    const parts = sanitizeText(rawTags[i], 64).toLowerCase().split(/[,\s]+/);
    for (let j = 0; j < parts.length; j++) {
      if (parts[j]) tags.add(parts[j]);
    }
  }
  return Array.from(tags);
}

function buildSanitizedEvent(event) {
  const out = {
    ts: typeof event.ts === 'string' && event.ts ? event.ts : new Date().toISOString(),
    kind: event.kind,
  };
  if (event.rule) out.rule = sanitizeText(event.rule, 80);
  if (event.severity) out.severity = sanitizeText(event.severity, 20);
  if (event.outcome) out.outcome = event.outcome;
  if (event.action) out.action = sanitizeText(event.action, 24);
  if (event.ext) out.ext = sanitizeText(event.ext, 16);
  if (event.target) out.target = sanitizeText(event.target, 120);
  if (event.command) out.command = sanitizeText(event.command, 120);
  if (typeof event.filesCount === 'number') out.filesCount = event.filesCount;
  if (event.scope) out.scope = sanitizeText(event.scope, 20);
  if (typeof event.contextFree === 'boolean') out.contextFree = event.contextFree;
  if (event.summary) out.summary = sanitizeText(event.summary, 200);
  if (event.pattern) out.pattern = sanitizeText(event.pattern, 160);
  if (event.ruleType) out.ruleType = event.ruleType === 'syntactic' ? 'syntactic' : 'taste';
  if (Array.isArray(event.stackTags) && event.stackTags.length > 0) {
    const normalizedTags = normalizeStackTags(event.stackTags);
    if (normalizedTags.length > 0) out.stackTags = normalizedTags;
  }
  return out;
}

function rotateEvidenceFile(filePath, maxLines = MAX_EVIDENCE_LINES) {
  try {
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    if (lines.length <= maxLines) return;
    const trimmed = lines.slice(lines.length - maxLines).join('\n') + '\n';
    fs.writeFileSync(filePath, trimmed, 'utf8');
  } catch (err) {
    debugLog('rotateEvidenceFile', err);
  }
}

function recordEvidence(workspaceRoot, event, options = {}) {
  if (!event || !ALLOWED_EVENT_KINDS.has(event.kind)) {
    return { recorded: false, reason: 'invalid_kind' };
  }
  if (event.kind === 'hook_outcome' && !ALLOWED_OUTCOMES.has(event.outcome)) {
    return { recorded: false, reason: 'invalid_outcome' };
  }
  if (!isLearningEnabled(workspaceRoot)) {
    return { recorded: false, reason: 'disabled' };
  }
  if (!shouldPersistProjectStore(workspaceRoot)) {
    return { recorded: false, reason: 'temp_workspace' };
  }

  const filePath = getEvidencePath(workspaceRoot);
  const payload = buildSanitizedEvent(event);
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, JSON.stringify(payload) + '\n', 'utf8');

    const count = (appendCounters.get(filePath) || 0) + 1;
    appendCounters.set(filePath, count);
    let shouldCheck = options.checkCap === true || count >= ROTATION_CHECK_INTERVAL;
    if (!shouldCheck) {
      const stat = fs.statSync(filePath);
      if (stat.size >= MAX_EVIDENCE_BYTES) shouldCheck = true;
    }
    if (shouldCheck) {
      appendCounters.set(filePath, 0);
      rotateEvidenceFile(filePath, MAX_EVIDENCE_LINES);
    }
    return { recorded: true, path: filePath, event: payload };
  } catch (err) {
    debugLog('recordEvidence', err);
    return { recorded: false, reason: err.message };
  }
}

function readEvidenceFromFile(filePath, { windowDays = DEFAULT_TUNING_WINDOW_DAYS } = {}) {
  if (!fs.existsSync(filePath)) return [];
  let raw = '';
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    debugLog('readEvidenceFromFile', err);
    return [];
  }
  const cutoffMs = windowDays > 0 ? Date.now() - (windowDays * 86400000) : 0;
  const out = [];
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      if (!parsed || !ALLOWED_EVENT_KINDS.has(parsed.kind)) continue;
      if (cutoffMs > 0 && parsed.ts) {
        const tsMs = Date.parse(parsed.ts);
        if (!Number.isNaN(tsMs) && tsMs < cutoffMs) continue;
      }
      out.push(parsed);
    } catch (err) {
      debugLog('readEvidenceLine', err);
    }
  }
  return out;
}

function readEvidence(workspaceRoot, options = {}) {
  return readEvidenceFromFile(getEvidencePath(workspaceRoot), options);
}

function clearEvidence(workspaceRoot, { all = false } = {}) {
  const resetStateTuning = (statePath) => {
    if (!fs.existsSync(statePath)) return;
    const prev = readJsonSafe(statePath, {});
    const cleared = Object.assign(defaultLearningState(), {
      enabled: prev.enabled,
      shadowRules: Array.isArray(prev.shadowRules) ? prev.shadowRules : [],
    });
    writeJsonSafe(statePath, cleared);
  };

  if (all) {
    const projectsRoot = path.join(getAscConfigRoot(), 'projects');
    let clearedCount = 0;
    if (fs.existsSync(projectsRoot)) {
      const entries = fs.readdirSync(projectsRoot, { withFileTypes: true });
      for (let i = 0; i < entries.length; i++) {
        if (!entries[i].isDirectory()) continue;
        const projDir = path.join(projectsRoot, entries[i].name);
        const evFile = path.join(projDir, 'evidence.jsonl');
        if (fs.existsSync(evFile)) {
          fs.unlinkSync(evFile);
          appendCounters.delete(evFile);
          clearedCount++;
        }
        resetStateTuning(path.join(projDir, 'learning-state.json'));
      }
    }
    clearEphemeralEvidence(workspaceRoot);
    return { scope: 'all', clearedCount };
  }

  const projDir = getProjectConfigDir(workspaceRoot);
  const evFile = path.join(projDir, 'evidence.jsonl');
  let removed = false;
  if (fs.existsSync(evFile)) {
    fs.unlinkSync(evFile);
    appendCounters.delete(evFile);
    removed = true;
  }
  resetStateTuning(path.join(projDir, 'learning-state.json'));
  clearEphemeralEvidence(workspaceRoot);
  return { scope: 'project', removed, path: evFile };
}

function computeRuleMetrics(events) {
  const byRule = Object.create(null);

  const ensureRule = (rule) => {
    if (!byRule[rule]) {
      byRule[rule] = {
        rule,
        severity: 'advisory',
        hits: 0,
        shadowHits: 0,
        confirmedFix: 0,
        explicitOverride: 0,
        unaddressed: 0,
        consecutiveOverrides: 0,
      };
    }
    return byRule[rule];
  };

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev || !ev.rule) continue;
    if (ev.kind === 'hook_hit') {
      const entry = ensureRule(ev.rule);
      if (ev.severity === 'shadow' || ev.action === 'shadow') {
        entry.shadowHits++;
        if (entry.hits === 0) entry.severity = 'shadow';
      } else {
        entry.hits++;
        if (ev.severity === 'block') entry.severity = 'block';
        else if (entry.severity === 'shadow') entry.severity = ev.severity || 'advisory';
      }
    } else if (ev.kind === 'hook_outcome') {
      const entry = ensureRule(ev.rule);
      if (ev.outcome === 'confirmed_fix') {
        entry.confirmedFix++;
        entry.consecutiveOverrides = 0;
      } else if (ev.outcome === 'explicit_override') {
        entry.explicitOverride++;
        entry.consecutiveOverrides++;
      } else if (ev.outcome === 'unaddressed') {
        entry.unaddressed++;
      }
    }
  }

  return Object.values(byRule).map((item) => {
    const confirmedSample = item.confirmedFix + item.explicitOverride;
    const overrideRate = confirmedSample > 0 ? item.explicitOverride / confirmedSample : 0;
    const effectiveTotal = confirmedSample + item.unaddressed;
    const effectiveFalsePositiveRate = effectiveTotal > 0 ? (item.explicitOverride + item.unaddressed) / effectiveTotal : 0;
    const protectedSec = isProtectedSecurityRule(item.rule);
    const fastPathDemote = item.severity === 'block' && !protectedSec && item.consecutiveOverrides >= CONSECUTIVE_OVERRIDE_DEMOTE;

    let status = 'HEALTHY';
    if (item.severity === 'shadow' && item.hits === 0) {
      status = 'SHADOW';
    } else if (fastPathDemote || (item.severity === 'block' && !protectedSec && confirmedSample >= MIN_CONFIRMED_SAMPLE && overrideRate >= BLOCK_DEMOTE_THRESHOLD)) {
      status = 'AUTO-DEMOTED';
    } else if (confirmedSample < MIN_CONFIRMED_SAMPLE) {
      status = 'INSUFFICIENT SAMPLE';
    } else if (item.severity === 'advisory' && overrideRate >= ADVISORY_TIGHTEN_THRESHOLD) {
      status = 'CANDIDATE DISABLE / TIGHTEN';
    }
    return Object.assign({}, item, {
      confirmedSample,
      overrideRate,
      effectiveFalsePositiveRate,
      status,
    });
  }).sort((a, b) => (b.hits + b.confirmedSample) - (a.hits + a.confirmedSample) || a.rule.localeCompare(b.rule));
}

function evaluateTrack1AutoTuning(workspaceRoot, { windowDays = DEFAULT_TUNING_WINDOW_DAYS } = {}) {
  const events = readEvidence(workspaceRoot, { windowDays });
  const metrics = computeRuleMetrics(events);
  const autoDemotedRules = [];
  const candidateDisableRules = [];

  for (let i = 0; i < metrics.length; i++) {
    if (metrics[i].status === 'AUTO-DEMOTED' && !isProtectedSecurityRule(metrics[i].rule)) {
      autoDemotedRules.push(metrics[i].rule);
    } else if (metrics[i].status === 'CANDIDATE DISABLE / TIGHTEN') {
      candidateDisableRules.push(metrics[i].rule);
    }
  }

  const depOverrideCounts = Object.create(null);
  const reverts = [];
  const corrections = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.kind === 'hook_outcome' && ev.outcome === 'explicit_override' && ev.target
      && (ev.rule === 'dep-duplicate-review' || ev.rule === 'dep-duplicate-block')) {
      depOverrideCounts[ev.target] = (depOverrideCounts[ev.target] || 0) + 1;
    } else if (ev.kind === 'git_revert') {
      reverts.push(ev);
    } else if (ev.kind === 'explicit_correction') {
      corrections.push(ev);
    }
  }

  const autoAllowlistedTargets = Object.keys(depOverrideCounts)
    .filter((pkg) => depOverrideCounts[pkg] >= AUTO_ALLOWLIST_THRESHOLD)
    .sort();

  if (isLearningEnabled(workspaceRoot)
    && getLearningMode(workspaceRoot) === 'on'
    && shouldPersistProjectStore(workspaceRoot)
    && (events.length > 0 || fs.existsSync(getLearningStatePath(workspaceRoot)))) {
    for (let i = 0; i < autoAllowlistedTargets.length; i++) {
      try {
        addAllowedDependency(workspaceRoot, autoAllowlistedTargets[i]);
      } catch (err) {
        debugLog('autoAllowlist', err);
      }
    }
    const nudgeObj = computeNudgeFromData(workspaceRoot, events, reverts, corrections, autoDemotedRules, candidateDisableRules, autoAllowlistedTargets);
    saveLearningState(workspaceRoot, {
      autoDemotedRules,
      candidateDisableRules,
      autoAllowlistedTargets,
      lastEvaluatedAt: new Date().toISOString(),
      pendingNudge: nudgeObj.text,
      pendingNudgeKey: nudgeObj.key,
    });
  }

  return { metrics, autoDemotedRules, candidateDisableRules, autoAllowlistedTargets, reverts, corrections, events };
}

function getEffectiveRuleMode(workspaceRoot, ruleId, defaultSeverity = 'advisory') {
  const id = String(ruleId || '').trim();
  const state = loadLearningState(workspaceRoot);
  const cfg = readJsonSafe(path.join(getProjectConfigDir(workspaceRoot), 'config.json'), {});
  const cfgShadows = cfg.hooks && Array.isArray(cfg.hooks.shadowRules) ? cfg.hooks.shadowRules : [];
  const shadowSet = new Set([...(state.shadowRules || []), ...cfgShadows]);

  if (shadowSet.has(id)) return 'shadow';
  if (!isProtectedSecurityRule(id) && Array.isArray(state.disabledRules) && state.disabledRules.includes(id)) {
    return 'disabled';
  }
  if (defaultSeverity === 'block' && !isProtectedSecurityRule(id)
    && Array.isArray(state.autoDemotedRules) && state.autoDemotedRules.includes(id)) {
    return 'advisory';
  }
  return defaultSeverity;
}

function setShadowRule(workspaceRoot, ruleId, enabled = true) {
  const id = String(ruleId || '').trim();
  if (!id) throw new Error('Rule ID is required');
  return saveLearningState(workspaceRoot, (prev) => {
    const current = new Set(Array.isArray(prev.shadowRules) ? prev.shadowRules : []);
    if (enabled) current.add(id);
    else current.delete(id);
    return Object.assign({}, prev, { shadowRules: Array.from(current).sort() });
  });
}

function normalizeFileKey(workspaceRoot, filePath) {
  const root = path.resolve(workspaceRoot || process.cwd());
  const abs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
  const forward = abs.replace(/\\/g, '/');
  return (process.platform === 'win32' || process.platform === 'darwin') ? forward.toLowerCase() : forward;
}

function trackRecentHit(workspaceRoot, filePath, ruleId, severity = 'advisory') {
  if (!isLearningEnabled(workspaceRoot) || !shouldPersistProjectStore(workspaceRoot) || !filePath || !ruleId) return;
  const key = normalizeFileKey(workspaceRoot, filePath);
  saveLearningState(workspaceRoot, (prev) => {
    const map = Object.assign({}, prev.recentHitsByFile || {});
    const list = Array.isArray(map[key]) ? map[key].filter((h) => h.rule !== ruleId) : [];
    list.push({ rule: ruleId, severity, target: path.basename(filePath), ts: new Date().toISOString() });
    map[key] = list;
    const keys = Object.keys(map);
    if (keys.length > MAX_RECENT_TRACKED_FILES) delete map[keys[0]];
    return Object.assign({}, prev, { recentHitsByFile: map });
  });
}

function reconcileFileOutcomes(workspaceRoot, filePath, activeRuleIds = []) {
  if (!isLearningEnabled(workspaceRoot) || !filePath) return [];
  const key = normalizeFileKey(workspaceRoot, filePath);
  const state = loadLearningState(workspaceRoot);
  const tracked = state.recentHitsByFile && Array.isArray(state.recentHitsByFile[key]) ? state.recentHitsByFile[key] : [];
  if (tracked.length === 0) return [];

  const activeSet = new Set(activeRuleIds);
  const resolvedRules = [];
  const remaining = [];
  for (let i = 0; i < tracked.length; i++) {
    const item = tracked[i];
    if (!activeSet.has(item.rule)) {
      resolvedRules.push(item.rule);
      recordEvidence(workspaceRoot, {
        kind: 'hook_outcome',
        rule: item.rule,
        outcome: 'confirmed_fix',
        target: path.basename(filePath),
      });
    } else {
      remaining.push(item);
    }
  }

  if (resolvedRules.length > 0) {
    saveLearningState(workspaceRoot, (prev) => {
      const map = Object.assign({}, prev.recentHitsByFile || {});
      if (remaining.length === 0) delete map[key];
      else map[key] = remaining;
      return Object.assign({}, prev, { recentHitsByFile: map });
    });
  }
  return resolvedRules;
}

function flushUnaddressedHits(workspaceRoot, options = {}) {
  if (!isLearningEnabled(workspaceRoot)) return 0;
  const recheckFile = options && typeof options.recheckFile === 'function' ? options.recheckFile : null;
  const onlyOlderThanMs = options && typeof options.onlyOlderThanMs === 'number' ? options.onlyOlderThanMs : 0;
  const nowMs = Date.now();
  const state = loadLearningState(workspaceRoot);
  const map = state.recentHitsByFile || {};
  const keys = Object.keys(map);
  if (keys.length === 0) return 0;

  let flushed = 0;
  const remainingMap = {};
  for (let i = 0; i < keys.length; i++) {
    const fileKey = keys[i];
    const hits = Array.isArray(map[fileKey]) ? map[fileKey] : [];
    const eligible = [];
    const kept = [];

    for (let j = 0; j < hits.length; j++) {
      const h = hits[j];
      if (!h) continue;
      if (onlyOlderThanMs > 0 && h.ts) {
        const ageMs = nowMs - Date.parse(h.ts);
        if (!Number.isNaN(ageMs) && ageMs < onlyOlderThanMs) {
          kept.push(h);
          continue;
        }
      }
      eligible.push(h);
    }

    if (kept.length > 0) {
      remainingMap[fileKey] = kept;
    }
    if (eligible.length === 0) continue;

    let stillActive = null;
    const nonShadowRuleIds = eligible.filter((h) => h.severity !== 'shadow').map((h) => h.rule);
    if (recheckFile && nonShadowRuleIds.length > 0) {
      try {
        const checked = recheckFile(fileKey, nonShadowRuleIds);
        if (Array.isArray(checked)) stillActive = new Set(checked);
      } catch (err) {
        debugLog('recheckFile', err);
      }
    }

    for (let j = 0; j < eligible.length; j++) {
      if (eligible[j].severity === 'shadow') continue;
      const outcome = (stillActive !== null && !stillActive.has(eligible[j].rule))
        ? 'confirmed_fix'
        : 'unaddressed';
      recordEvidence(workspaceRoot, {
        kind: 'hook_outcome',
        rule: eligible[j].rule,
        outcome,
        target: eligible[j].target || path.basename(fileKey),
      });
      flushed++;
    }
  }
  saveLearningState(workspaceRoot, { recentHitsByFile: remainingMap });
  return flushed;
}

function analyzeRuleContextLeak(text) {
  const input = String(text || '').trim();
  const reasons = [];
  if (!input) return { contextFree: false, reasons: ['empty_rule_text'] };

  if (/(?:^|[\s"'`(])(?:\.\.?\/|[A-Za-z]:\\|(?:src|lib|app|components|pages|api|server|client|services|models|routes|migrations)\/[^\s]+|[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|rb|php|sql|prisma|vue|svelte|css|scss|env|yml|yaml|json))\b/i.test(input)) {
    reasons.push('contains_project_file_path');
  }
  if (/\b(?:table|tabel|column|kolom|schema|skema|migration)\s+[`"'a-z_][a-z0-9_.]*/i.test(input)
    || /\b(?:tbl_|col_|idx_|fk_|stg_|dim_|fact_)[a-z0-9_]+/i.test(input)
    || /`[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*`/.test(input)) {
    reasons.push('contains_db_schema_identifier');
  }
  if (/\b(?:JIRA|LINEAR|TICKET|INC|BUG)-\d+\b/i.test(input)
    || /\b(?:PR|MR|issue)\s*#\d+\b/i.test(input)
    || /\b(?:yesterday|kemarin|last\s+(?:week|sprint)|minggu\s+lalu|in\s+this\s+repo|di\s+repo\s+ini|proyek\s+ini|this\s+project|client\s+[A-Z])\b/i.test(input)) {
    reasons.push('contains_project_incident_narrative');
  }

  return { contextFree: reasons.length === 0, reasons };
}

const TOKEN_STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'with', 'in', 'on', 'for', 'of', 'and', 'or', 'using', 'by', 'from', 'into', 'this', 'that',
]);
const NEGATIVE_TOKENS = new Set(['no', 'never', 'avoid', 'dont', 'not', 'ban', 'forbid', 'prevent', 'skip']);

function extractNormalizedTokens(text) {
  const words = String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const tokens = new Set();
  let hasNegation = false;
  for (let i = 0; i < words.length; i++) {
    let w = words[i];
    if (TOKEN_STOP_WORDS.has(w)) continue;
    if (NEGATIVE_TOKENS.has(w)) {
      hasNegation = true;
      tokens.add('no');
      continue;
    }
    if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) {
      w = w.slice(0, -1);
    }
    if (w.length > 1) tokens.add(w);
  }
  return { tokens, hasNegation };
}

function tokenJaccard(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  setA.forEach((tok) => {
    if (setB.has(tok)) intersection++;
  });
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function scanGlobalPromotionCandidates({ minProjects = 2 } = {}) {
  const cfgRoot = getAscConfigRoot();
  const projectsRoot = path.join(cfgRoot, 'projects');
  if (!fs.existsSync(projectsRoot)) return [];

  const globalPrefs = readJsonSafe(path.join(cfgRoot, 'adaptive_preferences.json'), { rules: [] });
  const activeGlobalKeys = new Set(
    (Array.isArray(globalPrefs.rules) ? globalPrefs.rules : [])
      .map((r) => String(r.pattern || r.reason || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const grouped = new Map();
  const projectDirs = fs.readdirSync(projectsRoot, { withFileTypes: true });
  for (let i = 0; i < projectDirs.length; i++) {
    if (!projectDirs[i].isDirectory()) continue;
    const projHash = projectDirs[i].name;
    const projDir = path.join(projectsRoot, projHash);

    const addCandidate = (rawPattern, rawSummary, ruleType, stackTags, contextFreeFlag) => {
      if (contextFreeFlag === false) return;
      const summary = String(rawSummary || rawPattern || '').trim();
      const pattern = String(rawPattern || summary).trim();
      if (!summary || !analyzeRuleContextLeak(summary).contextFree || !analyzeRuleContextLeak(pattern).contextFree) {
        return;
      }
      const key = pattern.toLowerCase();
      if (activeGlobalKeys.has(key) || activeGlobalKeys.has(summary.toLowerCase())) return;
      const candidateSig = extractNormalizedTokens(pattern + ' ' + summary);

      let matchedKey = grouped.has(key) ? key : '';
      if (!matchedKey && candidateSig.tokens.size >= 2) {
        let bestScore = 0;
        for (const [existingKey, existingEntry] of grouped.entries()) {
          if (existingEntry.hasNegation !== candidateSig.hasNegation) continue;
          if (existingEntry.tokens.size < 2) continue;
          const score = tokenJaccard(candidateSig.tokens, existingEntry.tokens);
          if (score >= 0.5 && score > bestScore) {
            bestScore = score;
            matchedKey = existingKey;
          }
        }
      }

      const targetKey = matchedKey || key;
      if (!grouped.has(targetKey)) {
        grouped.set(targetKey, {
          pattern,
          summary,
          ruleType: ruleType === 'syntactic' ? 'syntactic' : 'taste',
          stackTags: new Set(),
          projects: new Set(),
          tokens: candidateSig.tokens,
          hasNegation: candidateSig.hasNegation,
        });
      }
      const entry = grouped.get(targetKey);
      entry.projects.add(projHash);
      normalizeStackTags(stackTags).forEach((t) => entry.stackTags.add(t));
    };

    const evs = readEvidenceFromFile(path.join(projDir, 'evidence.jsonl'), { windowDays: 0 });
    for (let j = 0; j < evs.length; j++) {
      if (evs[j].kind === 'explicit_correction') {
        addCandidate(evs[j].pattern || evs[j].summary, evs[j].summary, evs[j].ruleType, evs[j].stackTags, evs[j].contextFree);
      }
    }

    const projPrefs = readJsonSafe(path.join(projDir, 'adaptive_preferences.json'), { rules: [] });
    const projRules = Array.isArray(projPrefs.rules) ? projPrefs.rules : [];
    for (let j = 0; j < projRules.length; j++) {
      const r = projRules[j];
      if (r && r.contextFree === true) {
        addCandidate(r.pattern, r.reason || r.pattern, r.type, r.stackTags, true);
      }
    }
  }

  return Array.from(grouped.values())
    .map((item) => ({
      pattern: item.pattern,
      summary: item.summary,
      ruleType: item.ruleType,
      stackTags: Array.from(item.stackTags).filter(Boolean).sort(),
      projectCount: item.projects.size,
      projects: Array.from(item.projects).sort(),
    }))
    .filter((item) => item.projectCount >= minProjects)
    .sort((a, b) => b.projectCount - a.projectCount || a.pattern.localeCompare(b.pattern));
}

function promoteCandidateToGlobal(candidate) {
  if (!candidate || !candidate.pattern) throw new Error('Promotion candidate pattern is required');
  const summary = String(candidate.summary || candidate.pattern).trim();
  const patternCheck = analyzeRuleContextLeak(candidate.pattern);
  const summaryCheck = analyzeRuleContextLeak(summary);
  if (!patternCheck.contextFree || !summaryCheck.contextFree) {
    throw new Error(`Rejected global promotion: contains project context (${[...patternCheck.reasons, ...summaryCheck.reasons].join(', ')})`);
  }

  const globalPath = path.join(getAscConfigRoot(), 'adaptive_preferences.json');
  const prefs = readJsonSafe(globalPath, { version: '1.0.0', rules: [] });
  if (!Array.isArray(prefs.rules)) prefs.rules = [];

  const normKey = String(candidate.pattern).trim().toLowerCase();
  const nextRule = {
    id: `global_${Date.now()}`,
    type: candidate.ruleType === 'syntactic' ? 'syntactic' : 'taste',
    pattern: String(candidate.pattern).trim(),
    reason: summary,
    source: 'global-promotion',
    contextFree: true,
    createdAt: new Date().toISOString(),
  };
  if (Array.isArray(candidate.stackTags) && candidate.stackTags.length > 0) {
    nextRule.stackTags = normalizeStackTags(candidate.stackTags);
  }

  const existingIdx = prefs.rules.findIndex((r) => String(r.pattern || '').trim().toLowerCase() === normKey);
  if (existingIdx >= 0) prefs.rules[existingIdx] = Object.assign({}, prefs.rules[existingIdx], nextRule);
  else prefs.rules.push(nextRule);
  prefs.updatedAt = new Date().toISOString();

  writeJsonSafe(globalPath, prefs);
  return { path: globalPath, rule: nextRule };
}

function buildFrozenPreferencesBlock(workspaceRoot, detectedLanguages = []) {
  const langs = Array.isArray(detectedLanguages) ? detectedLanguages.map((l) => String(l).toLowerCase()) : [];
  const globalPrefs = readJsonSafe(path.join(getAscConfigRoot(), 'adaptive_preferences.json'), { rules: [] });
  const projectPrefs = readJsonSafe(path.join(getProjectConfigDir(workspaceRoot), 'adaptive_preferences.json'), { rules: [] });

  const globalRules = (Array.isArray(globalPrefs.rules) ? globalPrefs.rules : []).filter((r) => {
    if (!r || r.contextFree === false) return false;
    const ruleTags = normalizeStackTags(r.stackTags);
    if (ruleTags.length === 0 || langs.length === 0) return true;
    return ruleTags.some((t) => langs.includes(t));
  });
  const projectRules = Array.isArray(projectPrefs.rules) ? projectPrefs.rules : [];

  const merged = new Map();
  globalRules.concat(projectRules).forEach((r) => {
    if (r && (r.pattern || r.reason)) {
      merged.set(String(r.pattern || r.reason).trim().toLowerCase(), r);
    }
  });
  const active = Array.from(merged.values());
  if (active.length === 0) return { text: '', ruleCount: 0, estimatedTokens: 0 };

  const lines = active.map((r) => `- ${r.reason || r.pattern}`);
  const header = '[ASC Active Preferences]';
  let block = header;
  let keptCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const candidate = `${block}\n${lines[i]}`;
    const remaining = lines.length - (i + 1);
    const overflowReserve = remaining > 0 ? `\n- (+${remaining} more)` : '';
    if (candidate.length + overflowReserve.length <= MAX_FROZEN_PREFS_CHARS) {
      block = candidate;
      keptCount++;
    } else {
      if (keptCount === 0) {
        block = candidate.slice(0, MAX_FROZEN_PREFS_CHARS - 3) + '...';
        keptCount = 1;
      }
      break;
    }
  }

  if (keptCount < lines.length) {
    const omittedNote = `\n- (+${lines.length - keptCount} more)`;
    if (block.length + omittedNote.length <= MAX_FROZEN_PREFS_CHARS) {
      block += omittedNote;
    }
  }

  return {
    text: block,
    ruleCount: keptCount,
    totalRuleCount: active.length,
    estimatedTokens: Math.ceil(block.length / 4),
  };
}

function computeNudgeFromData(workspaceRoot, _events, reverts, corrections, autoDemotedRules, candidateDisableRules, autoAllowlistedTargets = []) {
  if (!isLearningEnabled(workspaceRoot)) return { key: '', text: '' };
  if (reverts.length >= 2) {
    const targets = Array.from(new Set(reverts.map((r) => r.target).filter(Boolean))).slice(0, 2).join(', ');
    return {
      key: `reverts:${reverts.length}`,
      text: `[ASC Learning] ${reverts.length} git reverts detected${targets ? ' (' + targets + ')' : ''}. Offer 1-click rule capture via \`asc learn record\` or run \`/asc learn\`.`.slice(0, 220),
    };
  }
  const projPrefs = readJsonSafe(path.join(getProjectConfigDir(workspaceRoot), 'adaptive_preferences.json'), { rules: [] });
  const activePatterns = new Set((projPrefs.rules || []).map((r) => String(r.pattern || r.reason || '').toLowerCase()));
  const uncaptured = corrections.filter((c) => !activePatterns.has(String(c.pattern || c.summary || '').toLowerCase()));
  if (uncaptured.length >= 2) {
    return {
      key: `corrections:${uncaptured.length}`,
      text: `[ASC Learning] ${uncaptured.length} repeated corrections ready to codify (confirm 1-click or run \`asc learn record\`).`.slice(0, 220),
    };
  }
  if (autoDemotedRules.length > 0 || candidateDisableRules.length > 0) {
    const sample = autoDemotedRules[0] || candidateDisableRules[0];
    return {
      key: `tuned:${sample}`,
      text: `[ASC Learning] Gate auto-tuned (${sample}); inspect \`asc insights\` for 3-outcome stats.`.slice(0, 220),
    };
  }
  if (autoAllowlistedTargets.length > 0) {
    return {
      key: `allowlisted:${autoAllowlistedTargets.join(',')}`,
      text: `[ASC Learning] Auto-allowlisted dependency (${autoAllowlistedTargets.slice(0, 3).join(', ')}) after repeated overrides.`.slice(0, 220),
    };
  }
  const globalCandidates = scanGlobalPromotionCandidates({ minProjects: 2 });
  if (globalCandidates.length > 0) {
    return {
      key: `promote:${globalCandidates.length}`,
      text: `[ASC Learning] ${globalCandidates.length} context-free rule(s) eligible for global promotion; review with \`asc learn promote\`.`.slice(0, 220),
    };
  }
  return { key: '', text: '' };
}

function isNudgeSuppressed(state, key, { respectCooldown = true, nowMs = Date.now() } = {}) {
  if (!key) return false;
  const dismissed = state && state.dismissedNudgeKeys && typeof state.dismissedNudgeKeys === 'object'
    ? state.dismissedNudgeKeys
    : {};
  const checkDismissTs = (val) => {
    if (!val) return false;
    const ms = Date.parse(val);
    return !Number.isNaN(ms) && ms > nowMs;
  };
  if (checkDismissTs(dismissed['*']) || checkDismissTs(dismissed[key])) {
    return true;
  }
  if (respectCooldown) {
    const cooldowns = state && state.nudgeCooldowns && typeof state.nudgeCooldowns === 'object'
      ? state.nudgeCooldowns
      : {};
    if (cooldowns[key]) {
      const shownMs = Date.parse(cooldowns[key]);
      if (!Number.isNaN(shownMs) && (nowMs - shownMs) < NUDGE_COOLDOWN_MS) {
        return true;
      }
    }
  }
  return false;
}

function buildLearningNudge(workspaceRoot, { markShown = false, respectCooldown = true } = {}) {
  if (!isLearningEnabled(workspaceRoot)) return '';
  const state = loadLearningState(workspaceRoot);
  if (typeof state.pendingNudge !== 'string' || !state.pendingNudge) {
    return '';
  }
  const key = state.pendingNudgeKey || 'default';
  if (isNudgeSuppressed(state, key, { respectCooldown })) {
    return '';
  }
  if (markShown && getLearningMode(workspaceRoot) === 'on' && shouldPersistProjectStore(workspaceRoot)) {
    const nowIso = new Date().toISOString();
    saveLearningState(workspaceRoot, (prev) => {
      const cooldowns = Object.assign({}, prev.nudgeCooldowns || {});
      cooldowns[key] = nowIso;
      return Object.assign({}, prev, { nudgeCooldowns: cooldowns });
    });
  }
  return state.pendingNudge;
}

function dismissLearningNudge(workspaceRoot, { key = '', all = false } = {}) {
  const untilIso = new Date(Date.now() + (NUDGE_DISMISS_DAYS * 86400000)).toISOString();
  const state = loadLearningState(workspaceRoot);
  const targetKey = all ? '*' : (key || state.pendingNudgeKey || '');
  if (!targetKey) {
    return { dismissed: false, key: '', reason: 'no_active_nudge' };
  }
  saveLearningState(workspaceRoot, (prev) => {
    const map = Object.assign({}, prev.dismissedNudgeKeys || {});
    map[targetKey] = untilIso;
    const clearActive = all || prev.pendingNudgeKey === targetKey || (!prev.pendingNudgeKey && targetKey);
    return Object.assign({}, prev, {
      dismissedNudgeKeys: map,
      pendingNudge: clearActive ? '' : prev.pendingNudge,
      pendingNudgeKey: clearActive ? '' : prev.pendingNudgeKey,
    });
  });
  return { dismissed: true, key: targetKey, until: untilIso };
}

function buildProjectInsights(workspaceRoot, { windowDays = DEFAULT_TUNING_WINDOW_DAYS } = {}) {
  const identity = resolveRepoIdentity(workspaceRoot);
  const mode = getLearningMode(workspaceRoot);
  const evaluated = evaluateTrack1AutoTuning(workspaceRoot, { windowDays });
  const frozen = buildFrozenPreferencesBlock(workspaceRoot);
  const globalCandidates = scanGlobalPromotionCandidates({ minProjects: 2 });

  return {
    workspaceRoot: path.resolve(workspaceRoot || process.cwd()),
    repoIdentity: identity,
    learningMode: mode,
    windowDays,
    evidenceCount: evaluated.events.length,
    frozenTokens: frozen.estimatedTokens,
    activePreferenceCount: frozen.ruleCount,
    metrics: evaluated.metrics,
    reverts: evaluated.reverts,
    corrections: evaluated.corrections,
    autoDemotedRules: evaluated.autoDemotedRules,
    candidateDisableRules: evaluated.candidateDisableRules,
    autoAllowlistedTargets: evaluated.autoAllowlistedTargets,
    pendingNudge: buildLearningNudge(workspaceRoot, { respectCooldown: false }),
    globalPromotionCandidates: globalCandidates,
  };
}

module.exports = {
  MAX_EVIDENCE_LINES,
  MAX_EVIDENCE_BYTES,
  MIN_CONFIRMED_SAMPLE,
  CONSECUTIVE_OVERRIDE_DEMOTE,
  DEFAULT_TUNING_WINDOW_DAYS,
  NUDGE_COOLDOWN_MS,
  MAX_FROZEN_PREFS_CHARS,
  BLOCK_DEMOTE_THRESHOLD,
  ADVISORY_TIGHTEN_THRESHOLD,
  AUTO_ALLOWLIST_THRESHOLD,
  PROTECTED_SECURITY_RULES,
  isProtectedSecurityRule,
  getGlobalLearningConfigPath,
  getLearningStatePath,
  getLearningMode,
  isLearningEnabled,
  setLearningEnabled,
  getEvidencePath,
  clearEphemeralEvidence,
  rotateEvidenceFile,
  recordEvidence,
  readEvidence,
  clearEvidence,
  computeRuleMetrics,
  evaluateTrack1AutoTuning,
  getEffectiveRuleMode,
  setShadowRule,
  trackRecentHit,
  reconcileFileOutcomes,
  flushUnaddressedHits,
  analyzeRuleContextLeak,
  scanGlobalPromotionCandidates,
  promoteCandidateToGlobal,
  buildFrozenPreferencesBlock,
  buildLearningNudge,
  dismissLearningNudge,
  buildProjectInsights,
};

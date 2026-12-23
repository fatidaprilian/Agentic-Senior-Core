import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'module';

const requireCJS = createRequire(import.meta.url);
const {
  getAscConfigRoot,
  getProjectHash,
  getProjectConfigDir: resolveHookProjectConfigDir,
  resolveRepoIdentity,
} = requireCJS('../../.agents/plugins/agentic-senior-core/hooks/path-util.cjs');

export const DEFAULT_RULE_CAP = 25;
export const PROVISIONAL_TTL_DAYS = 21;
export const PROVISIONAL_ACTIVE_CAP = 15;
export const MAX_PROVISIONAL_SUMMARY_CHARS = 120;

const SECURITY_WEAKENING_RE = /\b(?:disable|skip|ignore|bypass|turn\s+off|allow|relax)\b[^.\r\n]{0,40}\b(?:security|sec-[a-z0-9-]+|secrets?|hardcoded[- ]?secrets?|sql[- ]?injection|xss|authz|authorization|input[- ]?validation|parameteriz\w+|pre-write-secret|pipe-to-shell|git-clone-insecure)\b|\b(?:security|sec-[a-z0-9-]+|pre-write-secret|pipe-to-shell|git-clone-insecure)\b[^.\r\n]{0,40}\b(?:disable|skip|ignore|bypass|turn\s+off|relax)\b/i;

export function isProvisionalExpired(rule, nowMs = Date.now()) {
  if (!rule || rule.provisional !== true || !rule.expiresAt) return false;
  if (typeof rule.matchCount === 'number' && rule.matchCount > 0) return false;
  const expMs = Date.parse(rule.expiresAt);
  return !Number.isNaN(expMs) && expMs <= nowMs;
}

export function isSecurityWeakeningRule(text) {
  return SECURITY_WEAKENING_RE.test(String(text || ''));
}

export { getProjectHash, resolveRepoIdentity };

export function getAscConfigHome() {
  return getAscConfigRoot();
}

/**
 * Resolves the canonical global user configuration directory path.
 * @returns {string} Absolute path to global config directory.
 */
export function getUserConfigDir() {
  return getAscConfigHome();
}

/**
 * Legacy pre-v6.27 user preference directory kept read-only as fallback.
 * @returns {string} Absolute path to legacy user config directory.
 */
export function getLegacyUserConfigDir() {
  return path.join(os.homedir(), '.gemini', 'config');
}

/**
 * Resolves the out-of-repo project configuration directory path (zero-footprint default).
 * @param {string} cwd Working directory of the project.
 * @returns {string} Absolute path to project config directory outside the repository.
 */
export function getProjectConfigDir(cwd = process.cwd()) {
  return resolveHookProjectConfigDir(cwd);
}

/**
 * Resolves the explicit in-repo configuration directory path (.agents).
 * @param {string} cwd Working directory of the project.
 * @returns {string} Absolute path to local project config directory.
 */
export function getLocalConfigDir(cwd = process.cwd()) {
  return path.join(cwd, '.agents');
}

/**
 * Resolves the JSON preferences file path for a given scope.
 * @param {Object} options
 * @param {string} [options.cwd] Project working directory.
 * @param {'user'|'project'|'local'} options.scope Preference scope.
 * @returns {string} Absolute path to preferences JSON file.
 */
export function getPreferencesFilePath({ cwd = process.cwd(), scope = 'project' } = {}) {
  let baseDir;
  if (scope === 'user') {
    baseDir = getUserConfigDir();
  } else if (scope === 'local') {
    baseDir = getLocalConfigDir(cwd);
  } else {
    baseDir = getProjectConfigDir(cwd);
  }
  return path.join(baseDir, 'adaptive_preferences.json');
}

/**
 * Initializes an empty preferences structure.
 * @returns {Object} Fresh preferences data object.
 */
export function createEmptyPreferences() {
  return {
    version: '1.0.0',
    updatedAt: new Date().toISOString(),
    rules: []
  };
}

/**
 * Loads preference rules from storage for a specific scope.
 * @param {Object} options
 * @param {string} [options.cwd] Project working directory.
 * @param {'user'|'project'} [options.scope] Target scope.
 * @returns {Object} Preferences data object.
 */
export function loadPreferences({ cwd = process.cwd(), scope = 'project' } = {}) {
  let filePath = getPreferencesFilePath({ cwd, scope });
  if (!fs.existsSync(filePath) && scope === 'project') {
    const legacyLocalPath = getPreferencesFilePath({ cwd, scope: 'local' });
    if (fs.existsSync(legacyLocalPath)) {
      filePath = legacyLocalPath;
    } else {
      return createEmptyPreferences();
    }
  } else if (!fs.existsSync(filePath) && scope === 'user') {
    const hasExplicitConfigHome = typeof process.env.ASC_CONFIG_HOME === 'string' && process.env.ASC_CONFIG_HOME.trim().length > 0;
    const legacyUserPath = path.join(getLegacyUserConfigDir(), 'adaptive_preferences.json');
    if (!hasExplicitConfigHome && fs.existsSync(legacyUserPath)) {
      filePath = legacyUserPath;
    } else {
      return createEmptyPreferences();
    }
  } else if (!fs.existsSync(filePath)) {
    return createEmptyPreferences();
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rules)) {
      return createEmptyPreferences();
    }
    return parsed;
  } catch (err) {
    return createEmptyPreferences();
  }
}

/**
 * Saves preference rules to storage for a specific scope.
 * @param {Object} options
 * @param {string} [options.cwd] Project working directory.
 * @param {'user'|'project'} [options.scope] Target scope.
 * @param {Object} options.preferences Preferences payload to write.
 */
export function savePreferences({ cwd = process.cwd(), scope = 'project', preferences } = {}) {
  const filePath = getPreferencesFilePath({ cwd, scope });
  const dirPath = path.dirname(filePath);

  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }

  const payload = {
    ...createEmptyPreferences(),
    ...preferences,
    updatedAt: new Date().toISOString()
  };

  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

/**
 * Adds or updates a rule within the specified scope, enforcing deduplication and max rule cap.
 * @param {Object} options
 * @param {string} [options.cwd] Project working directory.
 * @param {'user'|'project'} [options.scope] Target scope.
 * @param {Object} options.rule Rule definition object.
 * @param {number} [options.maxCap] Maximum allowed rules per scope.
 * @returns {{ preferences: Object, added: boolean, capExceeded: boolean }} Result summary.
 */
export function addRule({ cwd = process.cwd(), scope = 'project', rule, maxCap = DEFAULT_RULE_CAP } = {}) {
  if (!rule || !rule.pattern) {
    throw new Error('Rule pattern is required');
  }

  const isProvisional = rule.provisional === true;
  if (isProvisional && (isSecurityWeakeningRule(rule.reason || '') || isSecurityWeakeningRule(rule.pattern || ''))) {
    throw new Error('Provisional auto-learned rules cannot weaken security protections');
  }

  const prefs = loadPreferences({ cwd, scope });
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  prefs.rules = prefs.rules.filter((r) => !isProvisionalExpired(r, nowMs));

  const normalizedPattern = String(rule.pattern).trim().toLowerCase();
  const existingIndex = prefs.rules.findIndex(
    r => String(r.pattern).trim().toLowerCase() === normalizedPattern
  );

  const rawReason = String(rule.reason || '').trim();
  const reason = isProvisional ? rawReason.slice(0, MAX_PROVISIONAL_SUMMARY_CHARS) : rawReason;

  const formattedRule = {
    id: rule.id || `rule_${nowMs}_${Math.random().toString(36).substring(2, 7)}`,
    type: rule.type === 'syntactic' ? 'syntactic' : 'taste',
    pattern: String(rule.pattern).trim(),
    reason,
    source: rule.source || (isProvisional ? 'host-llm' : 'learn'),
    createdAt: rule.createdAt || nowIso,
    reinforcedCount: typeof rule.reinforcedCount === 'number' ? rule.reinforcedCount : 1,
    lastReinforcedAt: rule.lastReinforcedAt || rule.createdAt || nowIso,
  };

  if (isProvisional) {
    formattedRule.provisional = true;
    formattedRule.expiresAt = rule.expiresAt || new Date(nowMs + (PROVISIONAL_TTL_DAYS * 86400000)).toISOString();
  }

  if (typeof rule.contextFree === 'boolean') {
    formattedRule.contextFree = rule.contextFree;
  }
  if (Array.isArray(rule.stackTags) && rule.stackTags.length > 0) {
    formattedRule.stackTags = Array.from(new Set(
      rule.stackTags.flatMap((t) => String(t).split(/[,\s]+/)).map((t) => t.trim().toLowerCase()).filter(Boolean)
    ));
  }

  let added = false;
  let savedRule;
  if (existingIndex >= 0) {
    const existing = prefs.rules[existingIndex];
    const prevCount = typeof existing.reinforcedCount === 'number' ? existing.reinforcedCount : 1;
    savedRule = {
      ...existing,
      ...formattedRule,
      id: existing.id || formattedRule.id,
      createdAt: existing.createdAt || formattedRule.createdAt,
      reinforcedCount: prevCount + 1,
      lastReinforcedAt: nowIso,
    };
    if (!isProvisional || savedRule.reinforcedCount >= 2) {
      delete savedRule.provisional;
      delete savedRule.expiresAt;
    }
    prefs.rules[existingIndex] = savedRule;
  } else {
    savedRule = formattedRule;
    prefs.rules.push(savedRule);
    added = true;
  }

  const effectiveCap = isProvisional ? Math.min(maxCap, PROVISIONAL_ACTIVE_CAP) : maxCap;
  let capExceeded = false;
  if (prefs.rules.length > effectiveCap) {
    capExceeded = true;
    if (isProvisional) {
      while (prefs.rules.length > effectiveCap) {
        const provIdx = prefs.rules.findIndex((r) => r && r.provisional === true && !(typeof r.matchCount === 'number' && r.matchCount > 0));
        if (provIdx >= 0) {
          prefs.rules.splice(provIdx, 1);
        } else {
          prefs.rules.shift();
        }
      }
    } else {
      prefs.rules = prefs.rules.slice(prefs.rules.length - effectiveCap);
    }
  }

  const saved = savePreferences({ cwd, scope, preferences: prefs });
  return { preferences: saved, added, capExceeded, rule: savedRule };
}

/**
 * Removes a rule by id or case-insensitive pattern, or defaults to the newest provisional rule.
 * @param {Object} options
 * @param {string} [options.cwd] Project working directory.
 * @param {'user'|'project'|'local'} [options.scope] Target scope.
 * @param {string} [options.idOrPattern] Rule id or pattern to undo.
 * @returns {{ removed: boolean, rule?: Object, remainingCount?: number, reason?: string }}
 */
export function removeRule({ cwd = process.cwd(), scope = 'project', idOrPattern = '' } = {}) {
  const prefs = loadPreferences({ cwd, scope });
  if (prefs.rules.length === 0) {
    return { removed: false, reason: 'not_found' };
  }

  const target = String(idOrPattern || '').trim();
  let idx = -1;
  if (target) {
    const lower = target.toLowerCase();
    idx = prefs.rules.findIndex((r) => r && (r.id === target || String(r.pattern || '').trim().toLowerCase() === lower));
  } else {
    for (let i = prefs.rules.length - 1; i >= 0; i--) {
      if (prefs.rules[i] && prefs.rules[i].provisional === true) {
        idx = i;
        break;
      }
    }
    if (idx === -1) {
      idx = prefs.rules.length - 1;
    }
  }

  if (idx === -1) {
    return { removed: false, reason: 'not_found' };
  }

  const [removedRule] = prefs.rules.splice(idx, 1);
  savePreferences({ cwd, scope, preferences: prefs });
  return { removed: true, rule: removedRule, remainingCount: prefs.rules.length };
}

/**
 * Resolves active combined rules from both user and project scopes.
 * User scope rules come first, project scope rules override or extend.
 * @param {Object} options
 * @param {string} [options.cwd] Project working directory.
 * @param {number} [options.nowMs] Reference timestamp for provisional TTL expiry.
 * @returns {{ syntactic: Array<Object>, taste: Array<Object> }} Active rules grouped by track.
 */
export function resolveActiveRules({ cwd = process.cwd(), nowMs = Date.now() } = {}) {
  const userPrefs = loadPreferences({ cwd, scope: 'user' });
  const localPrefs = loadPreferences({ cwd, scope: 'local' });
  const projectPrefs = loadPreferences({ cwd, scope: 'project' });

  const combinedRules = [...userPrefs.rules, ...localPrefs.rules, ...projectPrefs.rules]
    .filter((r) => !isProvisionalExpired(r, nowMs));

  // Deduplicate combined by pattern (project scope overrides user scope if identical)
  const ruleMap = new Map();
  for (const r of combinedRules) {
    const key = String(r.pattern).trim().toLowerCase();
    ruleMap.set(key, r);
  }

  const allActive = Array.from(ruleMap.values());

  return {
    syntactic: allActive.filter(r => r.type === 'syntactic'),
    taste: allActive.filter(r => r.type === 'taste')
  };
}

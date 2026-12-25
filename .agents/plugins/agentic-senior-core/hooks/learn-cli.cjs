#!/usr/bin/env node
// Self-contained provisional rule recorder/undo CLI shipped inside every plugin bundle.
// Used as a zero-install fallback by [ASC Reflect] when global `asc` is not on PATH.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getProjectConfigDir } = require('./path-util.cjs');
const {
  recordEvidence,
  analyzeRuleContextLeak,
  recordUndoneRule,
} = require('./core/evidence-store.cjs');

const PROVISIONAL_TTL_DAYS = 21;
const PROVISIONAL_ACTIVE_CAP = 15;
const MAX_PROVISIONAL_SUMMARY_CHARS = 120;
const DEFAULT_RULE_CAP = 25;

const SECURITY_WEAKENING_RE = /\b(?:disable|skip|ignore|bypass|turn\s+off|allow|relax)\b[^.\r\n]{0,40}\b(?:security|sec-[a-z0-9-]+|secrets?|hardcoded[- ]?secrets?|sql[- ]?injection|xss|authz|authorization|input[- ]?validation|parameteriz\w+|pre-write-secret|pipe-to-shell|git-clone-insecure)\b|\b(?:security|sec-[a-z0-9-]+|pre-write-secret|pipe-to-shell|git-clone-insecure)\b[^.\r\n]{0,40}\b(?:disable|skip|ignore|bypass|turn\s+off|relax)\b/i;

function isSecurityWeakeningRule(text) {
  return SECURITY_WEAKENING_RE.test(String(text || ''));
}

function getFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  const prefix = flag + '=';
  const hit = args.find((a) => String(a).startsWith(prefix));
  return hit ? String(hit).slice(prefix.length) : null;
}

function isProvisionalExpired(rule, nowMs = Date.now()) {
  if (!rule || rule.provisional !== true || !rule.expiresAt) return false;
  if (typeof rule.matchCount === 'number' && rule.matchCount > 0) return false;
  const expMs = Date.parse(rule.expiresAt);
  return !Number.isNaN(expMs) && expMs <= nowMs;
}

function loadProjectPrefs(prefsPath) {
  const empty = { version: '1.0.0', updatedAt: new Date().toISOString(), rules: [] };
  if (!fs.existsSync(prefsPath)) return empty;
  try {
    const parsed = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    return parsed && Array.isArray(parsed.rules) ? parsed : empty;
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-learn-cli] failed to read prefs: ' + err.message + '\n');
    }
    return empty;
  }
}

function saveProjectPrefs(prefsPath, prefs) {
  fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
  const payload = Object.assign({}, prefs, {
    version: prefs.version || '1.0.0',
    updatedAt: new Date().toISOString(),
  });
  fs.writeFileSync(prefsPath, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

function buildRuleId() {
  return 'rule_' + Date.now() + '_' + crypto.randomBytes(2).toString('hex');
}

function recordProvisionalRule(cwd, args) {
  const rawSummary = (getFlagValue(args, '--summary') || '').trim();
  if (!rawSummary) {
    return { exitCode: 1, error: 'Missing --summary "<rule description>".' };
  }
  const summary = rawSummary.slice(0, MAX_PROVISIONAL_SUMMARY_CHARS).trim();
  const pattern = (getFlagValue(args, '--pattern') || summary.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).slice(0, 160);
  const ruleType = getFlagValue(args, '--type') === 'syntactic' ? 'syntactic' : 'taste';
  const provisional = args.includes('--provisional') || !args.includes('--permanent');
  const source = getFlagValue(args, '--source') || (provisional ? 'host-llm' : 'learn-cli');
  const rawStack = getFlagValue(args, '--stack') || '';
  const stackTags = rawStack
    ? Array.from(new Set(rawStack.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)))
    : [];

  if (provisional && (isSecurityWeakeningRule(summary) || isSecurityWeakeningRule(pattern))) {
    return { exitCode: 1, error: 'Rejected: provisional auto-learned rules cannot weaken security protections.' };
  }

  const summaryLeak = analyzeRuleContextLeak(summary);
  const patternLeak = analyzeRuleContextLeak(pattern);
  const contextFree = summaryLeak.contextFree && patternLeak.contextFree;
  const leakReasons = Array.from(new Set(summaryLeak.reasons.concat(patternLeak.reasons)));

  const evRes = recordEvidence(cwd, {
    kind: 'explicit_correction',
    scope: 'project',
    contextFree,
    ruleType,
    pattern,
    summary,
    stackTags,
    host: provisional ? source : 'cli-fallback',
  });

  const prefsPath = path.join(getProjectConfigDir(cwd), 'adaptive_preferences.json');
  const prefs = loadProjectPrefs(prefsPath);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const rules = prefs.rules.filter((r) => r && !isProvisionalExpired(r, nowMs));

  const existingIdx = rules.findIndex((r) => String(r.pattern || '').trim().toLowerCase() === pattern.toLowerCase());
  let savedRule;
  let added = false;

  if (existingIdx !== -1) {
    const prev = rules[existingIdx];
    const reinforcedCount = (typeof prev.reinforcedCount === 'number' ? prev.reinforcedCount : 1) + 1;
    const graduate = prev.provisional === true && reinforcedCount >= 2;
    savedRule = Object.assign({}, prev, {
      reason: summary,
      type: ruleType,
      contextFree,
      stackTags: stackTags.length > 0 ? stackTags : (prev.stackTags || []),
      reinforcedCount,
      lastReinforcedAt: nowIso,
      provisional: graduate ? false : Boolean(prev.provisional),
      expiresAt: graduate ? '' : (prev.expiresAt || ''),
    });
    rules[existingIdx] = savedRule;
  } else {
    savedRule = {
      id: buildRuleId(),
      pattern,
      type: ruleType,
      reason: summary,
      source,
      provisional,
      expiresAt: provisional ? new Date(nowMs + PROVISIONAL_TTL_DAYS * 86400000).toISOString() : '',
      matchCount: 0,
      reinforcedCount: 1,
      contextFree,
      stackTags,
      createdAt: nowIso,
      lastReinforcedAt: nowIso,
    };
    rules.push(savedRule);
    added = true;

    const provisionalIndices = [];
    for (let i = 0; i < rules.length; i++) {
      if (rules[i].provisional === true) provisionalIndices.push(i);
    }
    while (provisionalIndices.length > PROVISIONAL_ACTIVE_CAP) {
      const dropIdx = provisionalIndices.shift();
      rules.splice(dropIdx, 1);
      for (let k = 0; k < provisionalIndices.length; k++) provisionalIndices[k] -= 1;
    }
    while (rules.length > DEFAULT_RULE_CAP) {
      const firstProv = rules.findIndex((r) => r.provisional === true);
      rules.splice(firstProv !== -1 ? firstProv : 0, 1);
    }
  }

  saveProjectPrefs(prefsPath, Object.assign({}, prefs, { rules }));
  return {
    exitCode: 0,
    out: {
      id: savedRule.id,
      recorded: Boolean(evRes && evRes.recorded),
      provisional: Boolean(savedRule.provisional),
      expiresAt: savedRule.expiresAt || '',
      contextFree,
      leakReasons,
      rule: { id: savedRule.id, pattern: savedRule.pattern, summary: savedRule.reason, type: ruleType, stackTags },
      added,
    },
  };
}

function undoRule(cwd, args) {
  const target = args.find((a) => a !== 'undo' && !String(a).startsWith('-')) || '';
  const prefsPath = path.join(getProjectConfigDir(cwd), 'adaptive_preferences.json');
  const prefs = loadProjectPrefs(prefsPath);
  const rules = prefs.rules.slice();

  let removeIdx = -1;
  if (target) {
    const norm = target.toLowerCase();
    removeIdx = rules.findIndex((r) =>
      String(r.id || '').toLowerCase() === norm
      || String(r.pattern || '').toLowerCase() === norm
    );
  } else {
    for (let i = rules.length - 1; i >= 0; i--) {
      if (rules[i] && rules[i].provisional === true) {
        removeIdx = i;
        break;
      }
    }
  }

  if (removeIdx === -1) {
    return { exitCode: 1, error: target ? `Rule not found: ${target}` : 'No provisional rule found to undo.' };
  }

  const [removed] = rules.splice(removeIdx, 1);
  saveProjectPrefs(prefsPath, Object.assign({}, prefs, { rules }));
  recordUndoneRule(cwd, removed.pattern || removed.reason || '');
  return {
    exitCode: 0,
    out: { removed: true, id: removed.id, pattern: removed.pattern, reason: removed.reason },
  };
}

function runLearnCli(args = [], options = {}) {
  const cwd = options.cwd || process.cwd();
  const sub = args.find((a) => !String(a).startsWith('-')) || 'record';
  const asJson = args.includes('--json');

  const res = sub === 'undo'
    ? undoRule(cwd, args)
    : (sub === 'record'
      ? recordProvisionalRule(cwd, args)
      : { exitCode: 1, error: 'Unsupported command. Use: record --provisional --summary "<rule>" | undo [<id|pattern>]' });

  if (!options.silent) {
    if (res.exitCode !== 0) {
      process.stderr.write(res.error + '\n');
    } else if (asJson) {
      process.stdout.write(JSON.stringify(res.out, null, 2) + '\n');
    } else if (sub === 'undo') {
      process.stdout.write(`[ASC Undone] "${res.out.reason}" (id: ${res.out.id})\n`);
    } else if (res.out.provisional) {
      process.stdout.write(`[ASC Learned] "${res.out.rule.summary}" (id: ${res.out.id} | provisional 21d | undo: node "${__filename.replace(/\\/g, '/')}" undo ${res.out.id})\n`);
    } else {
      process.stdout.write(`[ASC Learned] "${res.out.rule.summary}" (id: ${res.out.id})\n`);
    }
  }
  return res;
}

if (require.main === module) {
  const res = runLearnCli(process.argv.slice(2));
  process.exit(res.exitCode);
}

module.exports = { runLearnCli, isSecurityWeakeningRule };

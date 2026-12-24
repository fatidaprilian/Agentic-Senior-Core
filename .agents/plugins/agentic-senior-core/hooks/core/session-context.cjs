// Host-agnostic SessionStart & SubagentStart context builder.

const fs = require('fs');
const path = require('path');
const { scanComponentRegistry } = require('../component-registry.cjs');
const { scanCodebaseProfile } = require('../codebase-profiler.cjs');
const { resolveProjectProfile } = require('../project-profile.cjs');
const {
  evaluateTrack1AutoTuning,
  buildFrozenPreferencesBlock,
  buildLearningNudge,
  flushUnaddressedHits,
  resetTurnBlastRadius,
  getAuditWatermarkContext,
} = require('./evidence-store.cjs');
const { inspectFileActiveRules } = require('./post-edit-eval.cjs');

const STALE_HIT_AGE_MS = 30 * 60 * 1000;

function resolvePluginRoot() {
  return process.env.PLUGIN_ROOT || process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '..', '..');
}

function readRulesText(pluginRoot) {
  const root = pluginRoot || resolvePluginRoot();
  try {
    return fs.readFileSync(path.join(root, 'rules', 'agentic-senior-core.md'), 'utf8');
  } catch (_) {
    return '';
  }
}

function trimBlocksToBudget(blocks, maxChars) {
  if (!maxChars || maxChars <= 0) {
    return blocks.join('\n\n');
  }
  const kept = blocks.slice();
  let joined = kept.join('\n\n');
  // Drop optional tail blocks (component registry, then codebase profile) before touching core rules.
  while (joined.length > maxChars && kept.length > 1) {
    kept.pop();
    joined = kept.join('\n\n');
  }
  if (joined.length > maxChars) {
    return joined.slice(0, maxChars);
  }
  return joined;
}

/**
 * Builds deterministic startup context for a workspace without host formatting assumptions.
 * @param {string} workspaceRoot
 * @param {string} pluginRoot
 * @param {{ includeRules?: boolean, maxChars?: number }} [options]
 * @returns {{ text: string, hasContent: boolean }}
 */
function buildSessionContext(workspaceRoot, pluginRoot, options = {}) {
  const includeRules = options.includeRules !== false;
  const maxChars = typeof options.maxChars === 'number' ? options.maxChars : 0;

  const blocks = [];
  if (includeRules) {
    const rulesText = readRulesText(pluginRoot).trimEnd();
    if (!rulesText) {
      return { text: '', hasContent: false };
    }
    blocks.push(rulesText);
  }

  const resolved = resolveProjectProfile(workspaceRoot);
  if (resolved.profile === 'team-guest') {
    blocks.push(
      '[ASC Profile: team-guest (zero-footprint)] Follow existing repository conventions and Clean as You Code; do not create .asc/ or .agents/ files in the project root.'
    );
  } else if (resolved.manualOverride === 'solo' && resolved.detectedProfile === 'team-guest') {
    blocks.push(
      '[ASC Profile Notice] Manual profile is locked to solo, but team signals were detected (' +
      resolved.signals.join(', ') +
      '). Run `asc profile --reset` to switch to team-guest zero-footprint mode.'
    );
  }

  let detectedLanguages = [];
  const codebaseProfile = scanCodebaseProfile(workspaceRoot);
  if (Array.isArray(codebaseProfile.languages)) {
    detectedLanguages = codebaseProfile.languages;
  }
  const registry = scanComponentRegistry(workspaceRoot);

  try {
    resetTurnBlastRadius(workspaceRoot);
    flushUnaddressedHits(workspaceRoot, {
      onlyOlderThanMs: STALE_HIT_AGE_MS,
      recheckFile: function (fp) {
        return inspectFileActiveRules(fp, workspaceRoot);
      },
    });
    evaluateTrack1AutoTuning(workspaceRoot);
    const frozenPrefs = buildFrozenPreferencesBlock(workspaceRoot, detectedLanguages, {
      queryText: options.queryText,
      filePaths: options.filePaths,
    });
    if (frozenPrefs.text) {
      blocks.push(frozenPrefs.text);
    }
    const watermarkLine = getAuditWatermarkContext(workspaceRoot);
    if (watermarkLine) {
      blocks.push(watermarkLine);
    }
    const nudge = buildLearningNudge(workspaceRoot, { markShown: true });
    if (nudge) {
      blocks.push(nudge);
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-session] learning context failed: ' + err.message + '\n');
    }
  }

  if (codebaseProfile.formatted) {
    blocks.push(codebaseProfile.formatted);
  }
  if (registry.formatted) {
    blocks.push(registry.formatted);
  }

  if (blocks.length === 0) {
    return { text: '', hasContent: false };
  }

  const text = trimBlocksToBudget(blocks, maxChars);
  return { text, hasContent: text.length > 0 };
}

module.exports = {
  resolvePluginRoot,
  readRulesText,
  buildSessionContext,
};

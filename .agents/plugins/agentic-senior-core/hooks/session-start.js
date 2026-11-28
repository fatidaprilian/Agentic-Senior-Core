#!/usr/bin/env node
// Backwards-compatible SessionStart shim — delegates to per-host adapters in hooks/hosts/.

const fs = require('fs');
const path = require('path');
const { readStdinJson } = require('./core/io.cjs');
const { resolvePluginRoot, buildSessionContext } = require('./core/session-context.cjs');
const { isAntigravityPayload, isCursorPayload, resolveExplicitHost, resolveWorkspaceRoot } = require('./path-util.cjs');

const hosts = {
  antigravity: require('./hosts/antigravity/session-start.js'),
  claude: require('./hosts/claude/session-start.js'),
  codex: require('./hosts/codex/session-start.js'),
  cursor: require('./hosts/cursor/session-start.js'),
};

function dispatch(data) {
  const explicitHost = resolveExplicitHost();
  if (explicitHost && hosts[explicitHost]) {
    hosts[explicitHost].run(data);
    return;
  }
  if (isCursorPayload(data)) { hosts.cursor.run(data); return; }
  const isAgyEnv = Boolean(process.env.ANTIGRAVITY_LS_ADDRESS || process.env.ANTIGRAVITY_CSRF_TOKEN || process.env.ANTIGRAVITY_CLI);
  if (isAgyEnv || isAntigravityPayload(data)) { hosts.antigravity.run(data); return; }

  if (process.env.COPILOT_PLUGIN_DATA) {
    const { text, hasContent } = buildSessionContext(resolveWorkspaceRoot(data), resolvePluginRoot(), { includeRules: true });
    if (hasContent) process.stdout.write(JSON.stringify({ additionalContext: text }));
    process.exit(0);
    return;
  }

  if (process.env.PLUGIN_DATA || process.env.CODEX_HOME) { hosts.codex.run(data); return; }

  // Default / Claude Code fallback referencing canonical plugin rules path.
  const rulesMarker = path.join(resolvePluginRoot(), 'rules', 'agentic-senior-core.md');
  if (fs.existsSync(rulesMarker)) {
    hosts.claude.run(data);
  }
  process.exit(0);
}

readStdinJson(250, dispatch, function () { dispatch(null); });

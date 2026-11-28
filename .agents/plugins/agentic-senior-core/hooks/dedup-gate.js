#!/usr/bin/env node
// Backwards-compatible PostToolUse dedup shim — delegates to per-host adapters in hooks/hosts/.

const { readStdinJson } = require('./core/io.cjs');
const { evaluateSingleDedup } = require('./core/dedup-eval.cjs');
const {
  resolveExplicitHost,
  isAntigravityPayload,
  isCursorPayload,
  resolveWorkspaceRoot,
} = require('./path-util.cjs');

const hosts = {
  antigravity: require('./hosts/antigravity/dedup-gate.js'),
  claude: require('./hosts/claude/dedup-gate.js'),
  codex: require('./hosts/codex/dedup-gate.js'),
  cursor: require('./hosts/cursor/dedup-gate.js'),
};

function dispatch(data) {
  const explicitHost = resolveExplicitHost();
  if (explicitHost && hosts[explicitHost]) {
    hosts[explicitHost].run(data);
    return;
  }
  if (isAntigravityPayload(data)) { hosts.antigravity.run(data); return; }
  if (isCursorPayload(data)) { hosts.cursor.run(data); return; }

  if (process.env.COPILOT_PLUGIN_DATA) {
    const res = evaluateSingleDedup(data.tool_name || '', data.tool_input || {}, resolveWorkspaceRoot(data));
    if (res && res.nudge) process.stdout.write(JSON.stringify({ additionalContext: res.nudge }) + '\n');
    process.exit(0);
    return;
  }

  if (process.env.PLUGIN_DATA || process.env.CODEX_HOME) {
    hosts.codex.run(data);
    return;
  }

  hosts.claude.run(data);
}

readStdinJson(3000, dispatch, function () { process.exit(0); });

#!/usr/bin/env node
// Backwards-compatible SubagentStart shim — delegates to per-host adapters in hooks/hosts/.

const fs = require('fs');
const path = require('path');
const { resolveExplicitHost } = require('./path-util.cjs');
const { resolvePluginRoot, readRulesText } = require('./core/session-context.cjs');

const explicitHost = resolveExplicitHost();
if (explicitHost === 'codex' || (!explicitHost && !process.env.COPILOT_PLUGIN_DATA && (process.env.PLUGIN_DATA || process.env.CODEX_HOME))) {
  require('./hosts/codex/subagent-start.js').run();
} else if (process.env.COPILOT_PLUGIN_DATA) {
  const ruleFile = path.join(resolvePluginRoot(), 'rules', 'agentic-senior-core.md');
  const content = fs.existsSync(ruleFile) ? readRulesText(resolvePluginRoot()) : '';
  if (content) process.stdout.write(JSON.stringify({ additionalContext: content }));
  process.exit(0);
} else {
  require('./hosts/claude/subagent-start.js').run();
}

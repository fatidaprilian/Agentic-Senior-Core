#!/usr/bin/env node
// Claude Code SubagentStart hook adapter.

const { resolvePluginRoot, readRulesText } = require('../../core/session-context.cjs');

function run() {
  const content = readRulesText(resolvePluginRoot());
  if (content) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SubagentStart',
        additionalContext: content,
      },
    }) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  run();
}

module.exports = { run };

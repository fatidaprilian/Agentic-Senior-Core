#!/usr/bin/env node
// Codex CLI SessionStart hook adapter.
// Official contract: JSON with hookSpecificOutput { hookEventName: "SessionStart", additionalContext } on exit 0.

const { readStdinJson } = require('../../core/io.cjs');
const { resolvePluginRoot, buildSessionContext } = require('../../core/session-context.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function run(data) {
  const { text, hasContent } = buildSessionContext(resolveWorkspaceRoot(data), resolvePluginRoot(), {
    includeRules: true,
  });
  if (hasContent) {
    process.stdout.write(JSON.stringify({
      systemMessage: 'ASC:ACTIVE',
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: text,
      },
    }) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(250, run, function () { run(null); });
}

module.exports = { run };

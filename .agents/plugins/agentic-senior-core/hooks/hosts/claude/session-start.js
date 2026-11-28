#!/usr/bin/env node
// Claude Code SessionStart hook adapter (plain-text stdout under 10,000 char cap).

const { readStdinJson } = require('../../core/io.cjs');
const { resolvePluginRoot, buildSessionContext } = require('../../core/session-context.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

const CLAUDE_STDOUT_SAFE_CAP = 9500;

function run(data) {
  const { text, hasContent } = buildSessionContext(resolveWorkspaceRoot(data), resolvePluginRoot(), {
    includeRules: true,
    maxChars: CLAUDE_STDOUT_SAFE_CAP,
  });
  if (hasContent) {
    process.stdout.write(text);
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(250, run, function () { run(null); });
}

module.exports = { run, CLAUDE_STDOUT_SAFE_CAP };

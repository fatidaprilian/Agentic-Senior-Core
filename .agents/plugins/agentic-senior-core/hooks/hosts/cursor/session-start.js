#!/usr/bin/env node
// Cursor sessionStart hook adapter.
// Official contract: { additional_context: "..." } (snake_case) on exit 0.
// Skips full rule duplication when workspace .cursor/rules/agentic-senior-core.mdc already exists.

const fs = require('fs');
const path = require('path');
const { readStdinJson } = require('../../core/io.cjs');
const { resolvePluginRoot, buildSessionContext } = require('../../core/session-context.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const hasCursorMdc = fs.existsSync(path.join(workspaceRoot, '.cursor', 'rules', 'agentic-senior-core.mdc'));
  const { text, hasContent } = buildSessionContext(workspaceRoot, resolvePluginRoot(), {
    includeRules: !hasCursorMdc,
  });
  if (hasContent) {
    process.stdout.write(JSON.stringify({ additional_context: text }) + '\n');
  } else {
    process.stdout.write('{}\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(250, run, function () { run(null); });
}

module.exports = { run };

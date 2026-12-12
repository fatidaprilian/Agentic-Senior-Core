#!/usr/bin/env node
// Antigravity SessionStart hook adapter.

const { readStdinJson } = require('../../core/io.cjs');
const { resolvePluginRoot, buildSessionContext } = require('../../core/session-context.cjs');
const { resolveWorkspaceRoot, makeSystemMessageStep } = require('../../path-util.cjs');

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const { text, hasContent } = buildSessionContext(workspaceRoot, resolvePluginRoot(), {
    includeRules: false,
    queryText: data && typeof data.lastUserInput === 'string' ? data.lastUserInput : '',
  });
  if (hasContent) {
    process.stdout.write(JSON.stringify({
      injectSteps: [makeSystemMessageStep(text)],
    }) + '\n');
  } else {
    process.stdout.write('{}\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(250, run, function () { run(null); });
}

module.exports = { run };

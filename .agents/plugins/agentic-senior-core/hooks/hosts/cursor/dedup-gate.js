#!/usr/bin/env node
// Cursor postToolUse duplicate-code detection hook adapter.
// Official contract: top-level { additional_context: "..." } (snake_case) on exit 0.

const { readStdinJson } = require('../../core/io.cjs');
const { evaluateSingleDedup } = require('../../core/dedup-eval.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const res = evaluateSingleDedup(data.tool_name || '', data.tool_input || {}, workspaceRoot, { host: 'cursor' });
  if (res && res.nudge) {
    process.stdout.write(JSON.stringify({ additional_context: res.nudge }) + '\n');
  } else {
    process.stdout.write('{}\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(3000, run, function () {
    process.stdout.write('{}\n');
    process.exit(0);
  });
}

module.exports = { run };

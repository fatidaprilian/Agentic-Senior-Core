#!/usr/bin/env node
// Claude Code Stop hook adapter — enforces fresh verification + Page Copy Audit + Scope Drift check.

const { readStdinJson } = require('../../core/io.cjs');
const { parseClaudeTranscript, runStandardStopHook } = require('../../core/stop-eval.cjs');

function run(data) {
  const out = runStandardStopHook(data, { host: 'claude', parseTranscript: parseClaudeTranscript });
  if (out) {
    process.stdout.write(JSON.stringify(out) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(2500, run, function () { process.exit(0); });
}

module.exports = { run };

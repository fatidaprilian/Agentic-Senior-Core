#!/usr/bin/env node
// Codex CLI Stop hook adapter — enforces fresh verification + Page Copy Audit + Scope Drift check.

const { readStdinJson } = require('../../core/io.cjs');
const { parseCodexTranscript, runStandardStopHook } = require('../../core/stop-eval.cjs');

function run(data) {
  const out = runStandardStopHook(data, { host: 'codex', parseTranscript: parseCodexTranscript });
  if (out) {
    process.stdout.write(JSON.stringify(out) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(2500, run, function () { process.exit(0); });
}

module.exports = { run };

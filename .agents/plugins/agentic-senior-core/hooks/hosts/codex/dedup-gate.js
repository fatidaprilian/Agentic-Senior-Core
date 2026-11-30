#!/usr/bin/env node
// Codex CLI PostToolUse duplicate-code detection hook adapter.
// Official contract: top-level { decision: "block", reason } on exit 0 when blocking.

const { readStdinJson } = require('../../core/io.cjs');
const { evaluateSingleDedup } = require('../../core/dedup-eval.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const res = evaluateSingleDedup(data.tool_name || '', data.tool_input || {}, workspaceRoot, { host: 'codex' });
  if (res) {
    if (res.mode === 'block') {
      process.stdout.write(JSON.stringify({
        decision: 'block',
        reason: res.nudge,
      }) + '\n');
    } else {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PostToolUse',
          additionalContext: res.nudge,
        },
      }) + '\n');
    }
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(3000, run, function () { process.exit(0); });
}

module.exports = { run };

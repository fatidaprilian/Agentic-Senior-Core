#!/usr/bin/env node
// Claude Code PreCompact hook adapter.
// Official spec (`PreCompact output`): exit 0 plain-text stdout becomes compaction instructions.

const { readStdinJson } = require('../../core/io.cjs');
const { buildCompactionRecoveryBlock } = require('../../core/pins.cjs');
const { resolveSessionBudgetState } = require('../../core/context-budget.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const sessionId = (data && data.session_id) || '';
  if (workspaceRoot && sessionId) {
    resolveSessionBudgetState({
      workspaceRoot,
      sessionId,
      transcriptPath: (data && data.transcript_path) || '',
      increment: false,
      markCompacted: true,
    });
  }
  process.stdout.write(buildCompactionRecoveryBlock(workspaceRoot, { sessionId }) + '\n');
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(1000, run, function () { run(null); });
}

module.exports = { run };

#!/usr/bin/env node
// Claude Code SessionStart hook adapter (plain-text stdout under 10,000 char cap).

const { readStdinJson } = require('../../core/io.cjs');
const { resolvePluginRoot, buildSessionContext } = require('../../core/session-context.cjs');
const { buildSessionLedgerSection } = require('../../core/pins.cjs');
const { resolveSessionBudgetState } = require('../../core/context-budget.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

const CLAUDE_STDOUT_SAFE_CAP = 9500;

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const { text, hasContent } = buildSessionContext(workspaceRoot, resolvePluginRoot(), {
    includeRules: true,
    maxChars: CLAUDE_STDOUT_SAFE_CAP,
  });
  let outputText = hasContent ? text : '';
  if (data && data.source === 'compact') {
    if (workspaceRoot && data.session_id) {
      resolveSessionBudgetState({
        workspaceRoot,
        sessionId: data.session_id,
        transcriptPath: data.transcript_path || '',
        increment: false,
        markCompacted: true,
      });
    }
    const ledger = buildSessionLedgerSection(workspaceRoot);
    if (ledger) {
      const joined = outputText ? (outputText + '\n\n' + ledger) : ledger;
      outputText = joined.length <= CLAUDE_STDOUT_SAFE_CAP ? joined : joined.slice(0, CLAUDE_STDOUT_SAFE_CAP);
    }
  }
  if (outputText) {
    process.stdout.write(outputText);
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(250, run, function () { run(null); });
}

module.exports = { run, CLAUDE_STDOUT_SAFE_CAP };

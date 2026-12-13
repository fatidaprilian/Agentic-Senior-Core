#!/usr/bin/env node
// Codex CLI SessionStart hook adapter.
// Official contract: JSON with hookSpecificOutput { hookEventName: "SessionStart", additionalContext } on exit 0.

const { readStdinJson } = require('../../core/io.cjs');
const { resolvePluginRoot, buildSessionContext } = require('../../core/session-context.cjs');
const { buildSessionLedgerSection } = require('../../core/pins.cjs');
const { resolveSessionBudgetState } = require('../../core/context-budget.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

const CODEX_ADDITIONAL_CONTEXT_CAP = 3900;

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const { text, hasContent } = buildSessionContext(workspaceRoot, resolvePluginRoot(), {
    includeRules: true,
    maxChars: CODEX_ADDITIONAL_CONTEXT_CAP,
  });
  let additionalContext = hasContent ? text : '';
  if (data && data.source === 'compact') {
    const sessionId = data.session_id || data.thread_id || '';
    if (workspaceRoot && sessionId) {
      resolveSessionBudgetState({
        workspaceRoot,
        sessionId,
        transcriptPath: data.transcript_path || '',
        increment: false,
        markCompacted: true,
      });
    }
    const ledger = buildSessionLedgerSection(workspaceRoot);
    if (ledger) {
      const safeLedger = ledger.length <= CODEX_ADDITIONAL_CONTEXT_CAP
        ? ledger
        : ledger.slice(0, CODEX_ADDITIONAL_CONTEXT_CAP);
      const rulesBudget = CODEX_ADDITIONAL_CONTEXT_CAP - safeLedger.length - 2;
      if (additionalContext && rulesBudget > 0) {
        const trimmedRules = additionalContext.length <= rulesBudget
          ? additionalContext
          : additionalContext.slice(0, rulesBudget);
        additionalContext = trimmedRules + '\n\n' + safeLedger;
      } else {
        additionalContext = safeLedger;
      }
    }
  }
  if (additionalContext) {
    process.stdout.write(JSON.stringify({
      systemMessage: 'ASC:ACTIVE',
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext,
      },
    }) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(250, run, function () { run(null); });
}

module.exports = { run };

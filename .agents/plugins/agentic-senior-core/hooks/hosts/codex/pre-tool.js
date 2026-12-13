#!/usr/bin/env node
// Codex CLI PreToolUse hook adapter.
// Official contract: permissionDecision "deny" | additionalContext on exit 0.
// ("ask" is unsupported in Codex PreToolUse and fails the hook.)

const { readStdinJson } = require('../../core/io.cjs');
const { evaluatePreTool } = require('../../core/pre-tool-eval.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function run(data) {
  if (!data || typeof data !== 'object') {
    process.exit(0);
    return;
  }

  const workspaceRoot = resolveWorkspaceRoot(data);
  const toolName = data.tool_name || '';
  const toolInput = data.tool_input || {};
  const isShell = toolName === 'Bash';
  const command = typeof toolInput === 'string'
    ? toolInput
    : (toolInput.command || toolInput.cmd || '');

  const sessionId = data.session_id || data.thread_id || '';
  const transcriptPath = data.transcript_path || '';
  const res = evaluatePreTool({
    toolName,
    toolInput,
    command,
    workspaceRoot,
    isShell,
    host: 'codex',
    sessionId,
    transcriptPath,
  });

  if (res.action === 'deny' || res.action === 'force_ask') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: res.reason,
      },
    }) + '\n');
  } else if (res.action === 'advisory' || res.action === 'ask') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext: res.reason,
      },
    }) + '\n');
  } else if (res.action === 'allow' && res.rewrittenCommand) {
    const baseInput = toolInput && typeof toolInput === 'object' ? toolInput : {};
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        updatedInput: Object.assign({}, baseInput, { command: res.rewrittenCommand }),
      },
    }) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(3000, run, function () { process.exit(0); });
}

module.exports = { run };

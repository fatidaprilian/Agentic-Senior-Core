#!/usr/bin/env node
// Claude Code PreToolUse hook adapter (structured JSON on exit 0; never auto-approves).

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
  const isShell = toolName === 'Bash' || toolName === 'PowerShell';
  const command = toolInput.command || '';

  const res = evaluatePreTool({
    toolName,
    toolInput,
    command,
    workspaceRoot,
    isShell,
    host: 'claude',
    sessionId: data.session_id || '',
    transcriptPath: data.transcript_path || '',
  });

  if (res.action === 'deny') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: res.reason,
      },
    }) + '\n');
  } else if (res.action === 'ask' || res.action === 'force_ask') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason: res.reason,
      },
    }) + '\n');
  } else if (res.action === 'advisory') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext: res.reason,
      },
    }) + '\n');
  } else if (res.action === 'allow' && res.rewrittenCommand) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        updatedInput: Object.assign({}, toolInput, { command: res.rewrittenCommand }),
      },
    }) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(3000, run, function () { process.exit(0); });
}

module.exports = { run };

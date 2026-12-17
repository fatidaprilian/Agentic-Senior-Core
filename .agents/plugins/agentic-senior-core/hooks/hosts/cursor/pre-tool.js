#!/usr/bin/env node
// Cursor preToolUse hook adapter (file edits only; shell commands run in before-shell.js).
// Official contract: preToolUse supports "allow" | "deny" ("ask" is not enforced by Cursor on preToolUse).

const { readStdinJson } = require('../../core/io.cjs');
const { evaluatePreTool } = require('../../core/pre-tool-eval.cjs');
const { recordTurnCommand } = require('../../core/stop-eval.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function allowCursor() {
  process.stdout.write(JSON.stringify({ permission: 'allow' }) + '\n');
  process.exit(0);
}

function run(data) {
  if (!data || typeof data !== 'object') {
    allowCursor();
    return;
  }

  const workspaceRoot = resolveWorkspaceRoot(data);
  const toolName = data.tool_name || '';
  const toolInput = data.tool_input || {};
  const isShell = toolName === 'Shell' || toolName === 'Bash';
  const command = isShell ? (toolInput.command || toolInput.cmd || '') : '';
  const sessionId = data.conversation_id || data.session_id || '';
  const transcriptPath = data.transcript_path || '';
  const res = evaluatePreTool({
    toolName,
    toolInput,
    command,
    workspaceRoot,
    isShell,
    host: 'cursor',
    sessionId,
    transcriptPath,
  });

  if (res.action !== 'deny' && isShell && command) {
    recordTurnCommand(workspaceRoot, sessionId || 'default', command);
  }
  if (res.action === 'deny') {
    process.stdout.write(JSON.stringify({
      permission: 'deny',
      user_message: res.reason,
      agent_message: res.reason,
    }) + '\n');
  } else if (res.action === 'advisory' || res.action === 'ask' || res.action === 'force_ask') {
    process.stdout.write(JSON.stringify({
      permission: 'allow',
      agent_message: res.reason,
    }) + '\n');
  } else if (res.action === 'allow' && res.rewrittenCommand) {
    process.stdout.write(JSON.stringify({
      permission: 'allow',
      updated_input: Object.assign({}, toolInput, { command: res.rewrittenCommand }),
    }) + '\n');
  } else {
    process.stdout.write(JSON.stringify({ permission: 'allow' }) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(3000, run, allowCursor);
}

module.exports = { run };

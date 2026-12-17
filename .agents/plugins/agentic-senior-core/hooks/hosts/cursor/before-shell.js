#!/usr/bin/env node
// Cursor beforeShellExecution hook adapter.
// Official contract: { permission: "allow"|"ask"|"deny", user_message?, agent_message? }.
// Always prints { permission: "allow" } on empty/invalid input because Cursor blocks on empty permission output.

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
  const command = data.command || (data.tool_input && data.tool_input.command) || '';
  const res = evaluatePreTool({
    toolName: 'Shell',
    toolInput: data.tool_input || {},
    command,
    workspaceRoot,
    isShell: true,
    host: 'cursor',
  });

  if (res.action !== 'deny' && command) {
    recordTurnCommand(workspaceRoot, data.conversation_id || data.session_id || 'default', command);
  }
  if (res.action === 'deny') {
    process.stdout.write(JSON.stringify({
      permission: 'deny',
      user_message: res.reason,
      agent_message: res.reason,
    }) + '\n');
  } else if (res.action === 'ask' || res.action === 'force_ask') {
    process.stdout.write(JSON.stringify({
      permission: 'ask',
      user_message: res.reason,
      agent_message: res.reason,
    }) + '\n');
  } else if (res.action === 'advisory') {
    process.stdout.write(JSON.stringify({
      permission: 'allow',
      agent_message: res.reason,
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

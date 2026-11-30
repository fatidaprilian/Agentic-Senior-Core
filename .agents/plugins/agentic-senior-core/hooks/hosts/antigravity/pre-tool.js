#!/usr/bin/env node
// Antigravity PreToolUse hook adapter.

const { readStdinJson } = require('../../core/io.cjs');
const { evaluatePreTool } = require('../../core/pre-tool-eval.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function run(data) {
  if (!data || typeof data !== 'object') {
    process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
    process.exit(0);
    return;
  }

  const workspaceRoot = resolveWorkspaceRoot(data);
  const toolName = data.toolCall ? (data.toolCall.name || '') : (data.tool_name || '');
  const toolInput = data.toolCall ? (data.toolCall.args || {}) : (data.tool_input || {});
  const isShell = ['run_command', 'run_shell_command', 'terminal', 'execute_command', 'Bash'].includes(toolName);
  const command = toolInput.CommandLine || toolInput.command || toolInput.cmd || toolInput.commandLine || toolInput.script || '';

  const res = evaluatePreTool({ toolName, toolInput, command, workspaceRoot, isShell, host: 'antigravity' });
  if (res.action === 'allow') {
    process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
  } else if (res.action === 'advisory') {
    process.stdout.write(JSON.stringify({ decision: 'allow', reason: res.reason }) + '\n');
  } else {
    process.stdout.write(JSON.stringify({ decision: res.action, reason: res.reason }) + '\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(3000, run, function () { run(null); });
}

module.exports = { run };

#!/usr/bin/env node
// Backwards-compatible PreToolUse shim — delegates to per-host adapters in hooks/hosts/.

const { readStdinJson } = require('./core/io.cjs');
const { evaluatePreTool } = require('./core/pre-tool-eval.cjs');
const {
  resolveExplicitHost,
  isAntigravityPayload,
  isCursorPayload,
  isClaudeCodeContext,
  resolveWorkspaceRoot,
} = require('./path-util.cjs');

const hosts = {
  antigravity: require('./hosts/antigravity/pre-tool.js'),
  claude: require('./hosts/claude/pre-tool.js'),
  codex: require('./hosts/codex/pre-tool.js'),
};

function emitGenericFallback(data) {
  if (!data || typeof data !== 'object') {
    process.exit(0);
    return;
  }
  const workspaceRoot = resolveWorkspaceRoot(data);
  const toolName = data.tool_name || data.toolName || '';
  const toolInput = data.tool_input || data.toolInput || {};
  const isShell = ['Bash', 'PowerShell', 'Shell', 'run_command', 'run_shell_command', 'terminal', 'execute_command'].includes(toolName);
  const command = data.command || toolInput.command || toolInput.CommandLine || toolInput.cmd || toolInput.commandLine || toolInput.script || '';
  const res = evaluatePreTool({ toolName, toolInput, command, workspaceRoot, isShell });

  if (res.action === 'allow') {
    process.exit(0);
    return;
  }
  if (res.action === 'advisory' || res.action === 'ask') {
    process.stdout.write(JSON.stringify({
      allow_tool: true,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: res.reason,
      },
    }) + '\n');
    process.exit(0);
    return;
  }
  const reason = res.action === 'force_ask' && /git commit\/push/i.test(res.reason)
    ? '[ASC Hard-Block] git commit/push detected. Never run git commit, git push, or git push --force unless the user explicitly requests it this turn.'
    : res.reason;
  process.stderr.write(reason + '\n');
  process.stdout.write(JSON.stringify({
    allow_tool: false,
    deny_reason: reason,
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }) + '\n');
  process.exit(2);
}

function dispatch(data) {
  const explicitHost = resolveExplicitHost();
  if (explicitHost === 'cursor' || (!explicitHost && isCursorPayload(data))) {
    const isShellEvent = Boolean(data && (data.hook_event_name === 'beforeShellExecution' || typeof data.command === 'string'));
    require(isShellEvent ? './hosts/cursor/before-shell.js' : './hosts/cursor/pre-tool.js').run(data);
    return;
  }
  if (explicitHost && hosts[explicitHost]) {
    hosts[explicitHost].run(data);
    return;
  }
  if (isAntigravityPayload(data)) { hosts.antigravity.run(data); return; }
  if (isClaudeCodeContext(data)) { hosts.claude.run(data); return; }
  if (process.env.PLUGIN_DATA || process.env.CODEX_HOME) { hosts.codex.run(data); return; }

  emitGenericFallback(data);
}

readStdinJson(3000, dispatch, function () { process.exit(0); });

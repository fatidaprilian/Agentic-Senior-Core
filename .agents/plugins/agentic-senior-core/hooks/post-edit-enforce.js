#!/usr/bin/env node
// Backwards-compatible PostToolUse shim — delegates to per-host adapters in hooks/hosts/.

const path = require('path');
const { readStdinJson } = require('./core/io.cjs');
const { evaluateSingleEdit } = require('./core/post-edit-eval.cjs');
const {
  resolveExplicitHost,
  isAntigravityPayload,
  isCursorPayload,
  resolveWorkspaceRoot,
  normalizeEditToolCall,
} = require('./path-util.cjs');

const hosts = {
  antigravity: require('./hosts/antigravity/post-edit-enforce.js'),
  claude: require('./hosts/claude/post-edit-enforce.js'),
  codex: require('./hosts/codex/post-edit-enforce.js'),
  cursor: require('./hosts/cursor/post-edit-enforce.js'),
};

function dispatch(data) {
  const explicitHost = resolveExplicitHost();
  if (explicitHost && hosts[explicitHost]) {
    hosts[explicitHost].run(data);
    return;
  }
  if (isAntigravityPayload(data)) { hosts.antigravity.run(data); return; }
  if (isCursorPayload(data)) { hosts.cursor.run(data); return; }

  if (process.env.COPILOT_PLUGIN_DATA) {
    const workspaceRoot = resolveWorkspaceRoot(data);
    const norm = normalizeEditToolCall(data.tool_name || data.toolName || '', data.tool_input || data.toolInput || {});
    if (norm) {
      const mapped = norm.canonicalTool === 'Edit'
        ? { file_path: path.normalize(norm.filePath), new_string: norm.newContent, old_string: norm.oldContent }
        : { file_path: path.normalize(norm.filePath), content: norm.newContent };
      const { nudge } = evaluateSingleEdit(norm.canonicalTool, mapped, workspaceRoot, { skipSessionCounter: false });
      if (nudge) process.stdout.write(JSON.stringify({ additionalContext: nudge }) + '\n');
    }
    process.exit(0);
    return;
  }

  if (process.env.PLUGIN_DATA || process.env.CODEX_HOME) {
    hosts.codex.run(data);
    return;
  }

  // Claude Code / default PostToolUse contract ({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext } })
  hosts.claude.run(data);
}

readStdinJson(3000, dispatch, function () { process.exit(0); });

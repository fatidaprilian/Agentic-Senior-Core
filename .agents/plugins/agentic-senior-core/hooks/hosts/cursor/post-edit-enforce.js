#!/usr/bin/env node
// Cursor postToolUse enforcement hook adapter.
// Official contract: top-level { additional_context: "..." } (snake_case) on exit 0.

const { readStdinJson } = require('../../core/io.cjs');
const { evaluateSingleEdit } = require('../../core/post-edit-eval.cjs');
const { recordTurnEdit } = require('../../core/stop-eval.cjs');
const { resolveWorkspaceRoot, normalizeEditToolCall } = require('../../path-util.cjs');

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const norm = normalizeEditToolCall(data.tool_name || '', data.tool_input || {});
  if (norm) {
    recordTurnEdit(workspaceRoot, (data && (data.conversation_id || data.session_id)) || 'default', norm.filePath);
    const mappedInput = norm.canonicalTool === 'Edit'
      ? { file_path: norm.filePath, new_string: norm.newContent, old_string: norm.oldContent }
      : { file_path: norm.filePath, content: norm.newContent };
    const { nudge } = evaluateSingleEdit(norm.canonicalTool, mappedInput, workspaceRoot, { skipSessionCounter: false, host: 'cursor' });
    if (nudge) {
      process.stdout.write(JSON.stringify({ additional_context: nudge }) + '\n');
      process.exit(0);
      return;
    }
  }
  process.stdout.write('{}\n');
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(3000, run, function () {
    process.stdout.write('{}\n');
    process.exit(0);
  });
}

module.exports = { run };

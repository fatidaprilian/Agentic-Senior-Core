#!/usr/bin/env node
// Cursor stop hook adapter — enforces fresh verification + Page Copy Audit + Scope Drift check.
// Official contract: stdin { status, loop_count, conversation_id, workspace_roots, transcript_path };
// stdout { followup_message: "..." } to continue, or {} to allow stop (exit 0).

const fs = require('fs');
const { readStdinJson } = require('../../core/io.cjs');
const {
  evaluateTurnStop,
  parseClaudeTranscript,
  consumeTurnState,
  flushStopEvidence,
} = require('../../core/stop-eval.cjs');
const {
  recordSkillInvocation,
  recordAuditWatermark,
  captureChatCorrectionCandidate,
  detectCorrectionIntent,
} = require('../../core/evidence-store.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');

function allowCursorStop(workspaceRoot) {
  flushStopEvidence(workspaceRoot, 'cursor');
  process.stdout.write('{}\n');
  process.exit(0);
}

function run(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const sessionId = (data && (data.conversation_id || data.session_id)) || 'default';
  try {
    if (!data || typeof data !== 'object') { allowCursorStop(workspaceRoot); return; }
    if (data.status && data.status !== 'completed') {
      consumeTurnState(workspaceRoot, sessionId);
      allowCursorStop(workspaceRoot);
      return;
    }
    if (typeof data.loop_count === 'number' && data.loop_count > 0) {
      consumeTurnState(workspaceRoot, sessionId);
      allowCursorStop(workspaceRoot);
      return;
    }

    const turnState = consumeTurnState(workspaceRoot, sessionId);
    let parsed = null;
    if (data.transcript_path && fs.existsSync(data.transcript_path)) {
      parsed = parseClaudeTranscript(data.transcript_path, workspaceRoot);
      if (workspaceRoot && parsed.invokedSkills && parsed.invokedSkills.size > 0) {
        parsed.invokedSkills.forEach(function (skill) {
          recordSkillInvocation(workspaceRoot, { skill, host: 'cursor', source: 'transcript' });
        });
      }
      if (workspaceRoot && parsed.invokedSkills && parsed.invokedSkills.has('asc-review') && parsed.reviewCleanApproved) {
        recordAuditWatermark(workspaceRoot, { scope: 'diff', verdict: 'CLEAN / APPROVE', host: 'cursor', blockingCount: 0 });
      }
    }

    if (workspaceRoot && parsed && parsed.lastUserPrompt) {
      captureChatCorrectionCandidate(workspaceRoot, parsed.lastUserPrompt, { host: 'cursor' });
    }
    const hasCorrection = Boolean(parsed && parsed.lastUserPrompt && detectCorrectionIntent(parsed.lastUserPrompt));
    const useTranscript = Boolean(parsed && parsed.lastSourceEditIdx !== -1);
    const active = useTranscript ? parsed : turnState;
    if ((!active || active.lastSourceEditIdx === -1) && !hasCorrection) {
      allowCursorStop(workspaceRoot);
      return;
    }

    const res = evaluateTurnStop({
      host: 'cursor',
      workspaceRoot,
      editedFiles: active ? active.editedFiles : new Set(),
      editedUiFiles: active ? active.editedUiFiles : new Set(),
      lastSourceEditIdx: active ? active.lastSourceEditIdx : -1,
      lastUiEditIdx: active ? active.lastUiEditIdx : -1,
      postEditCommands: active ? active.postEditCommands : [],
      userPrompt: parsed ? parsed.lastUserPrompt : '',
      alreadyWarnedScopeDrift: parsed ? parsed.alreadyWarnedScopeDrift : false,
      alreadyReflected: parsed ? parsed.alreadyReflected : false,
      allowWideEdits: parsed ? parsed.hasPlanApprovalContext : false,
    });

    if (res.block) {
      process.stdout.write(JSON.stringify({ followup_message: res.reason }) + '\n');
      process.exit(0);
      return;
    }

    allowCursorStop(workspaceRoot);
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-stop] cursor error: ' + err.message + '\n');
    }
    allowCursorStop(workspaceRoot);
  }
}

if (require.main === module) {
  readStdinJson(2500, run, function () { allowCursorStop(''); });
}

module.exports = { run };

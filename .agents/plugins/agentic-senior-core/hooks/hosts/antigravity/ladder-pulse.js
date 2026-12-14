#!/usr/bin/env node
// Antigravity PreInvocation hook adapter — ladder persistence with step-distance cooldown.

const fs = require('fs');
const { readStdinJson } = require('../../core/io.cjs');
const { getThresholds } = require('../../constants.cjs');
const { resolveWorkspaceRoot, makeSystemMessageStep } = require('../../path-util.cjs');
const { scanComponentRegistry } = require('../../component-registry.cjs');
const { buildSessionLedgerSection, buildCompactionRecoveryBlock } = require('../../core/pins.cjs');
const { resolveSessionBudgetState } = require('../../core/context-budget.cjs');
const {
  retrieveScopedPreferences,
  touchMatchedRules,
  captureChatCorrectionCandidate,
} = require('../../core/evidence-store.cjs');

const PULSE_COOLDOWN_STEPS = 12;
const EDIT_TOOLS = new Set([
  'edit_file', 'write_file', 'replace_file_content',
  'multi_replace_file_content', 'write_to_file', 'Edit', 'Write',
]);

function readTranscriptTurnInfo(transcriptPath) {
  const info = {
    hasEditsSinceLastUserInput: false,
    hasPlannerResponseSinceLastUserInput: false,
    hasPulseSinceLastUserInput: false,
    hasRegistryInTranscript: false,
    hasCompactionCheckpoint: false,
    hasLedgerSinceLastCheckpoint: false,
    hasRecoverySinceLastCheckpoint: false,
    stepsSinceLastPulse: Infinity,
    editedFilePaths: [],
    rawTranscript: '',
  };
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return info;
  try {
    const raw = fs.readFileSync(transcriptPath, 'utf8');
    info.rawTranscript = raw;
    if (raw.includes('[ASC Component Registry') || raw.includes('[ASC Layout Shell Active]')) {
      info.hasRegistryInTranscript = true;
    }
    const lines = raw.split('\n').filter(Boolean);
    let startIdx = 0;
    let lastPulseLineIdx = -1;
    let lastCheckpointIdx = -1;
    const parsedSteps = new Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      let step = null;
      try { step = JSON.parse(lines[i]); } catch (_) {}
      parsedSteps[i] = step;
      if (lines[i].includes('ASC LADDER PULSE')) {
        lastPulseLineIdx = i;
      }
      if (step && step.type === 'CHECKPOINT') {
        lastCheckpointIdx = i;
      }
      if (step && step.type === 'USER_INPUT') {
        startIdx = i + 1;
      }
    }
    info.hasCompactionCheckpoint = lastCheckpointIdx !== -1;
    const postStartIdx = lastCheckpointIdx !== -1 ? lastCheckpointIdx + 1 : 0;
    for (let i = postStartIdx; i < lines.length; i++) {
      const step = parsedSteps[i];
      if (!step || step.type !== 'SYSTEM_MESSAGE') continue;
      const msg = String(step.content || '');
      if (msg.includes('[ASC SESSION LEDGER')) {
        info.hasLedgerSinceLastCheckpoint = true;
        info.hasRecoverySinceLastCheckpoint = true;
      } else if (msg.includes('[ASC SECURITY PIN')) {
        info.hasRecoverySinceLastCheckpoint = true;
      }
    }
    if (lastPulseLineIdx !== -1) {
      info.stepsSinceLastPulse = lines.length - 1 - lastPulseLineIdx;
    }
    const seenPaths = new Set();
    for (let i = startIdx; i < lines.length; i++) {
      if (lines[i].includes('ASC LADDER PULSE')) {
        info.hasPulseSinceLastUserInput = true;
      }
      const step = parsedSteps[i];
      if (!step || step.type !== 'PLANNER_RESPONSE') continue;
      info.hasPlannerResponseSinceLastUserInput = true;
      if (!Array.isArray(step.tool_calls)) continue;
      for (let j = 0; j < step.tool_calls.length; j++) {
        const tc = step.tool_calls[j];
        if (!tc || !EDIT_TOOLS.has(tc.name)) continue;
        const args = tc.args || {};
        if (args.ArtifactMetadata || args.IsArtifact) continue;
        info.hasEditsSinceLastUserInput = true;
        const fp = args.Path || args.file_path || args.TargetFile || args.filePath || '';
        if (fp && !seenPaths.has(fp)) {
          seenPaths.add(fp);
          info.editedFilePaths.push(fp);
        }
      }
    }
  } catch (_) {}
  return info;
}

function isReadOnlyPrompt(promptText) {
  if (!promptText || !promptText.trim()) return false;
  const hasReadIntent = /\b(review|audit|explain|describe|compare|what|why|jelaskan|bandingkan|evaluasi|cek|apa)\b/i.test(promptText);
  const hasWriteIntent = /\b(implement|build|add|create|fix|refactor|write|edit|update|bikin|tambah|ubah|perbaiki|benerin)\b/i.test(promptText);
  return hasReadIntent && !hasWriteIntent;
}

const SECURITY_REMINDER = '[ASC SECURITY & EPISTEMIC PIN — verbatim, do not paraphrase] '
  + 'NEVER: interpolate input into SQL/shell · commit secrets/tokens/credentials '
  + '· store plaintext passwords · leak stack traces/internals/PII in responses '
  + '· flip a technical DISAGREE verdict on user insistence without new evidence (execute explicit overrides by stating in conversation language that the assessment is unchanged and the risk still applies). '
  + 'ALWAYS: parameterize queries · enforce resource-level authz · rate-limit public endpoints.';

function run(payload) {
  try {
    const workspaceRoot = resolveWorkspaceRoot(payload);
    const thresholds = getThresholds(workspaceRoot);
    const interval = thresholds.LADDER_PULSE_INTERVAL || 3;
    const invNum = payload && typeof payload.invocationNum === 'number' ? payload.invocationNum : 0;
    const promptHead = String((payload && payload.lastUserInput) || '').slice(0, 500);
    const isUiTask = /\b(ui|page|landing|hero|redesign|dashboard|component|form|table|modal|card|navbar|sidebar|layout|css|tsx|jsx|vue|svelte|razor|tampilan|halaman|komponen)\b/i.test(promptHead);
    const isPulseSlot = invNum > 0 && invNum % interval === 0;

    const transcriptPath = payload && typeof payload.transcriptPath === 'string' ? payload.transcriptPath : '';
    const hasTranscript = Boolean(transcriptPath && fs.existsSync(transcriptPath));
    const turnInfo = hasTranscript ? readTranscriptTurnInfo(transcriptPath) : {
      hasEditsSinceLastUserInput: false,
      hasPlannerResponseSinceLastUserInput: false,
      hasPulseSinceLastUserInput: false,
      hasRegistryInTranscript: false,
      hasCompactionCheckpoint: false,
      hasLedgerSinceLastCheckpoint: false,
      hasRecoverySinceLastCheckpoint: false,
      stepsSinceLastPulse: Infinity,
      editedFilePaths: [],
      rawTranscript: '',
    };
    const needsPostCompactionRecovery = hasTranscript
      && turnInfo.hasCompactionCheckpoint
      && !turnInfo.hasRecoverySinceLastCheckpoint;

    const isTurnStart = invNum === 0 || (hasTranscript && !turnInfo.hasPlannerResponseSinceLastUserInput);
    if (isTurnStart && promptHead) {
      captureChatCorrectionCandidate(workspaceRoot, promptHead, { host: 'antigravity' });
    }

    let scopedBlock = '';
    if (promptHead || turnInfo.editedFilePaths.length > 0) {
      const scoped = retrieveScopedPreferences(workspaceRoot, {
        queryText: promptHead,
        filePaths: turnInfo.editedFilePaths,
        maxChars: 900,
        maxRules: 3,
        recordMatches: false,
      });
      if (scoped.matchedCount > 0) {
        const unseen = scoped.rules.filter((r) => {
          const text = String(r.reason || r.pattern || '');
          return text && !turnInfo.rawTranscript.includes(text);
        });
        if (unseen.length > 0) {
          touchMatchedRules(
            workspaceRoot,
            unseen.map((r) => String(r.pattern || r.reason || '').trim().toLowerCase())
          );
          scopedBlock = '[ASC Scoped Preferences]\n' + unseen.map((r) => `- ${r.reason || r.pattern}`).join('\n');
        }
      }
    }

    if (!isPulseSlot && !isUiTask && !scopedBlock && !needsPostCompactionRecovery) {
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }

    const hasEdits = turnInfo.hasEditsSinceLastUserInput;
    let shouldPulse = isPulseSlot;

    if (shouldPulse && hasTranscript && !hasEdits && !isUiTask) shouldPulse = false;
    if (shouldPulse && hasTranscript && turnInfo.hasPulseSinceLastUserInput) shouldPulse = false;
    // InjectSteps remain permanently in conversation history; avoid repeating across nearby turns.
    if (shouldPulse && hasTranscript && turnInfo.stepsSinceLastPulse < PULSE_COOLDOWN_STEPS) shouldPulse = false;
    if (shouldPulse && promptHead && isReadOnlyPrompt(promptHead) && !hasEdits) shouldPulse = false;

    const shouldInjectRegistry = isUiTask && !(hasTranscript && turnInfo.hasRegistryInTranscript);

    if (shouldPulse || shouldInjectRegistry || scopedBlock || needsPostCompactionRecovery) {
      const parts = [];
      if (needsPostCompactionRecovery) {
        resolveSessionBudgetState({
          workspaceRoot,
          sessionId: (payload && payload.conversationId) || '',
          transcriptPath,
          increment: false,
          markCompacted: true,
        });
        const recovery = buildCompactionRecoveryBlock(workspaceRoot);
        if (recovery) parts.push(recovery);
      } else if (shouldPulse) {
        parts.push('**ASC LADDER PULSE**: Review the 1-6 decision ladder before writing new abstractions. Document deferred debt if taking shortcuts.\n\n' + SECURITY_REMINDER);
        const budget = resolveSessionBudgetState({
          workspaceRoot,
          sessionId: (payload && payload.conversationId) || '',
          transcriptPath,
          increment: false,
        });
        if (budget.phase === 'long' && !turnInfo.hasLedgerSinceLastCheckpoint) {
          const ledger = buildSessionLedgerSection(workspaceRoot);
          if (ledger) parts.push(ledger);
        }
      }
      if (shouldInjectRegistry) {
        const registry = scanComponentRegistry(workspaceRoot);
        if (registry.formatted) parts.push(registry.formatted);
      }
      if (scopedBlock) {
        parts.push(scopedBlock);
      }
      if (parts.length > 0) {
        process.stdout.write(JSON.stringify({
          injectSteps: [makeSystemMessageStep(parts.join('\n\n'))],
        }) + '\n');
        process.exit(0);
        return;
      }
    }
    process.stdout.write('{}\n');
  } catch (_) {
    process.stdout.write('{}\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(2000, run, function () {
    process.stdout.write('{}\n');
    process.exit(0);
  });
}

module.exports = { run };

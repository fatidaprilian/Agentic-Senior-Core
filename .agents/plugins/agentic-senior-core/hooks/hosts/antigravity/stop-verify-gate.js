#!/usr/bin/env node
// Antigravity Stop hook — enforces fresh verification + Page Copy Audit + Scope Drift check.

const fs = require('fs');
const path = require('path');
const { readStdinJson } = require('../../core/io.cjs');
const { SOURCE_EXTENSIONS } = require('../../constants.cjs');
const { normalizeEditToolCall } = require('../../path-util.cjs');
const { recordSkillInvocation, recordAuditWatermark } = require('../../core/evidence-store.cjs');
const {
  UI_EXTENSIONS,
  isCopyAuditBlocking,
  detectScopeDrift,
  isInspectionCommand,
  extractSkillNameFromPath,
  evaluateTurnStop,
  flushStopEvidence,
} = require('../../core/stop-eval.cjs');

function allowStop(workspaceRoot) {
  flushStopEvidence(workspaceRoot, 'antigravity');
  process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
  process.exit(0);
}

function run(data) {
  try {
    if (!data || typeof data !== 'object') { allowStop(); return; }
    if (data.fullyIdle !== true) { allowStop(); return; }

    const validStopReasons = new Set(['NO_TOOL_CALL', 'model_stop']);
    if (data.terminationReason && !validStopReasons.has(data.terminationReason)) { allowStop(); return; }
    if (data.continuationActive === true || (typeof data.executionNum === 'number' && data.executionNum >= 2)) { allowStop(); return; }
    if (!data.transcriptPath || !fs.existsSync(data.transcriptPath)) { allowStop(); return; }

    const lines = fs.readFileSync(data.transcriptPath, 'utf8').split('\n').filter(Boolean);
    const steps = [];
    for (let i = 0; i < lines.length; i++) {
      try {
        steps.push(JSON.parse(lines[i]));
      } catch (err) {
        if (process.env.ASC_DEBUG === '1') {
          process.stderr.write('[asc-stop] skipping malformed antigravity step: ' + err.message + '\n');
        }
      }
    }

    let startIdx = 0;
    let lastUserPrompt = typeof data.lastUserInput === 'string' ? data.lastUserInput : '';
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i] && steps[i].type === 'USER_INPUT') {
        startIdx = i + 1;
        if (!lastUserPrompt && typeof steps[i].content === 'string') lastUserPrompt = steps[i].content;
        break;
      }
    }

    const artifactDir = typeof data.artifactDirectoryPath === 'string' && data.artifactDirectoryPath
      ? path.resolve(data.artifactDirectoryPath).toLowerCase()
      : '';
    const primaryWorkspace = Array.isArray(data.workspacePaths) && data.workspacePaths[0]
      ? String(data.workspacePaths[0])
      : '';

    let lastSourceEditIdx = -1;
    let lastUiEditIdx = -1;
    let alreadyWarnedScopeDrift = false;
    let alreadyReflected = false;
    let reviewCleanApproved = false;
    let hasPlanApprovalContext = /(?:The user has approved this document|Comments on artifact URI)/i.test(lastUserPrompt);
    const editedFiles = new Set();
    const editedUiFiles = new Set();
    const invokedSkills = new Set();

    for (let i = startIdx; i < steps.length; i++) {
      const step = steps[i];
      if (!step) continue;
      if (step.type === 'SYSTEM_MESSAGE' && typeof step.content === 'string') {
        if (step.content.includes('[ASC Scope Drift]')) alreadyWarnedScopeDrift = true;
        if (step.content.includes('[ASC Reflect]')) alreadyReflected = true;
      }
      if (step.type !== 'PLANNER_RESPONSE') continue;
      const assistantText = [step.content, step.response, step.text].filter((v) => typeof v === 'string').join('\n');
      if (assistantText) reviewCleanApproved = /VERDICT:\s*CLEAN\s*\/\s*APPROVE/i.test(assistantText);
      if (!Array.isArray(step.tool_calls)) continue;

      for (let j = 0; j < step.tool_calls.length; j++) {
        const tc = step.tool_calls[j];
        if (!tc || !tc.name) continue;
        if (tc.name === 'exit_plan_mode') {
          hasPlanApprovalContext = true;
          continue;
        }
        const args = tc.args || {};
        if (tc.name === 'read_file' || tc.name === 'view_file') {
          const readPath = args.Path || args.AbsolutePath || args.path || '';
          const skillName = extractSkillNameFromPath(readPath);
          if (skillName && primaryWorkspace && !invokedSkills.has(skillName)) {
            invokedSkills.add(skillName);
            recordSkillInvocation(primaryWorkspace, { skill: skillName, host: 'antigravity', source: 'read_file' });
          }
          continue;
        }
        if (tc.name === 'run_command' || tc.name === 'Bash' || tc.name === 'run_shell_command') continue;
        if (args.ArtifactMetadata || args.IsArtifact) continue;

        const norm = normalizeEditToolCall(tc.name, args);
        if (!norm || !norm.filePath) continue;

        const resolvedPath = path.isAbsolute(norm.filePath) || !primaryWorkspace
          ? norm.filePath
          : path.resolve(primaryWorkspace, norm.filePath);

        if (artifactDir && path.resolve(resolvedPath).toLowerCase().startsWith(artifactDir)) continue;

        editedFiles.add(resolvedPath);
        const ext = path.extname(resolvedPath).slice(1).toLowerCase();
        if (SOURCE_EXTENSIONS.has(ext) || UI_EXTENSIONS.has(ext)) lastSourceEditIdx = i;
        if (UI_EXTENSIONS.has(ext)) {
          lastUiEditIdx = i;
          if (ext !== 'css') editedUiFiles.add(resolvedPath);
        }
      }
    }

    const postEditCommands = [];
    if (lastSourceEditIdx !== -1) {
      for (let i = lastSourceEditIdx + 1; i < steps.length; i++) {
        const step = steps[i];
        if (!step || step.type !== 'PLANNER_RESPONSE' || !Array.isArray(step.tool_calls)) continue;
        for (let j = 0; j < step.tool_calls.length; j++) {
          const tc = step.tool_calls[j];
          if (!tc || (tc.name !== 'run_command' && tc.name !== 'Bash' && tc.name !== 'run_shell_command')) continue;
          const args = tc.args || {};
          const cmdLine = args.CommandLine || args.command || args.cmd || '';
          let output = '';
          let failed = false;
          let bgTaskId = '';
          for (let k = i + 1; k < steps.length; k++) {
            const resStep = steps[k];
            if (!resStep) continue;
            if (resStep.type === 'PLANNER_RESPONSE') break;
            if (resStep.status === 'ERROR' || resStep.type === 'ERROR_MESSAGE') {
              failed = true;
              output += (resStep.content || '') + '\n';
              break;
            }
            if (typeof resStep.content === 'string') {
              output += resStep.content + '\n';
              const bgMatch = resStep.content.match(/Tool is running as a background task with task id:\s*([^\s\r\n]+)/i);
              if (bgMatch) bgTaskId = bgMatch[1];
            }
          }
          if (!failed && bgTaskId) {
            for (let m = i + 1; m < steps.length; m++) {
              const bgStep = steps[m];
              if (!bgStep || typeof bgStep.content !== 'string') continue;
              if (bgStep.content.includes(bgTaskId) && /finished with result:/i.test(bgStep.content)) {
                output += '\n' + bgStep.content;
                break;
              }
            }
          }
          const exitMatches = Array.from(output.matchAll(/Command exited with code (\d+)/gi));
          if (exitMatches.length > 0 && parseInt(exitMatches[exitMatches.length - 1][1], 10) !== 0) failed = true;
          postEditCommands.push({ stepIdx: i, cmdLine, failed, output });
        }
      }
    }

    if (primaryWorkspace && invokedSkills.has('asc-review') && reviewCleanApproved) {
      recordAuditWatermark(primaryWorkspace, { scope: 'diff', verdict: 'CLEAN / APPROVE', host: 'antigravity', blockingCount: 0 });
    }

    const res = evaluateTurnStop({
      host: 'antigravity',
      workspaceRoot: primaryWorkspace,
      editedFiles,
      editedUiFiles,
      lastSourceEditIdx,
      lastUiEditIdx,
      postEditCommands,
      userPrompt: lastUserPrompt,
      alreadyWarnedScopeDrift,
      alreadyReflected,
      allowWideEdits: hasPlanApprovalContext,
    });

    if (res.block || res.advisory) {
      process.stdout.write(JSON.stringify({
        decision: res.block ? 'continue' : 'allow',
        reason: res.reason,
      }) + '\n');
      process.exit(0);
      return;
    }

    allowStop(primaryWorkspace);
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-stop] antigravity error: ' + err.message + '\n');
    }
    allowStop();
  }
}

if (require.main === module) {
  readStdinJson(2500, run, allowStop);
}

module.exports = {
  run,
  isCopyAuditBlocking,
  detectScopeDrift,
  isInspectionCommand,
};

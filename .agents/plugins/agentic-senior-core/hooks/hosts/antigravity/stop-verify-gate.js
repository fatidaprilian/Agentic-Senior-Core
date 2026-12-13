#!/usr/bin/env node
// Antigravity Stop hook — enforces fresh verification + Page Copy Audit + Scope Drift check.

const fs = require('fs');
const path = require('path');
const { readStdinJson } = require('../../core/io.cjs');
const { SOURCE_EXTENSIONS } = require('../../constants.cjs');
const { normalizeEditToolCall } = require('../../path-util.cjs');
const { auditUiFile } = require('../../page-copy-audit.cjs');
const { resolveProjectProfile } = require('../../project-profile.cjs');
const { flushUnaddressedHits, clearEphemeralEvidence, getLearningMode, recordVerificationOutcome } = require('../../core/evidence-store.cjs');
const { inspectFileActiveRules } = require('../../core/post-edit-eval.cjs');

const UI_EXTENSIONS = new Set(['tsx', 'jsx', 'html', 'css', 'vue', 'svelte', 'razor', 'cshtml', 'php']);
const WIDE_EDIT_FILE_THRESHOLD = 10;
const WIDE_EDIT_PROMPT_ALLOW = /(?:refactor|migrat|rename|across|multiple|bulk|batch|\ball\b|repo|project|codebase|semua|seluruh|implement|execute|proceed|apply|lakukan|jalankan|kerjakan|paket|lengkap|approved)/i;

const SENSITIVE_SCOPE_RULES = [
  {
    label: 'lockfile',
    matchPath: (rel) => /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|poetry\.lock|Cargo\.lock|go\.sum|composer\.lock)$/i.test(rel),
    allowPrompt: /(?:lockfile|package-lock|pnpm-lock|yarn\.lock|bun\.lock|poetry\.lock|cargo\.lock|go\.sum|composer\.lock|\binstall\b|upgrade|update dep|dependency|dependencies|bump|npm\s+i)/i,
  },
  {
    label: 'CI/CD workflow',
    matchPath: (rel) => /(?:^|\/)(?:\.github\/workflows\/[^/]+|\.gitlab-ci\.yml)$/i.test(rel),
    allowPrompt: /(?:workflow|ci\/cd|\bci\b|github action|pipeline|publish|release|\.gitlab-ci)/i,
  },
  {
    label: 'DB migration/schema',
    matchPath: (rel) => /(?:^|\/)(?:migrations?\/|prisma\/schema\.prisma$)/i.test(rel),
    allowPrompt: /(?:migrat|schema|database|\bdb\b|prisma|table|column)/i,
  },
  {
    label: 'environment file',
    matchPath: (rel) => /(?:^|\/)\.env(?:\.[^/]+)?$/i.test(rel) && !/\.(?:example|sample|template)$/i.test(rel),
    allowPrompt: /(?:\.env\b|\benv(?:ironment)?\b)/i,
  },
];

function isCopyAuditBlocking(workspaceRoot) {
  return resolveProjectProfile(workspaceRoot).ui.copyAudit === 'block';
}

function detectScopeDrift(editedFiles, workspaceRoot, userPrompt, options = {}) {
  if (!editedFiles || editedFiles.size === 0) return null;
  const prompt = String(userPrompt || '');
  const allowWideEdits = Boolean(options.allowWideEdits);
  const root = workspaceRoot ? path.resolve(workspaceRoot) : '';
  const flaggedSensitive = [];

  editedFiles.forEach(function (filePath) {
    const rel = root
      ? path.relative(root, filePath).replace(/\\/g, '/')
      : filePath.replace(/\\/g, '/');
    const baseName = path.basename(rel.toLowerCase());

    for (let i = 0; i < SENSITIVE_SCOPE_RULES.length; i++) {
      const rule = SENSITIVE_SCOPE_RULES[i];
      if (!rule.matchPath(rel)) continue;
      if (prompt.toLowerCase().includes(baseName) || rule.allowPrompt.test(prompt)) break;
      flaggedSensitive.push(rel + ' (' + rule.label + ')');
      break;
    }
  });

  const wideEditCount = (!allowWideEdits
    && editedFiles.size >= WIDE_EDIT_FILE_THRESHOLD
    && !WIDE_EDIT_PROMPT_ALLOW.test(prompt))
    ? editedFiles.size
    : 0;

  if (flaggedSensitive.length === 0 && wideEditCount === 0) return null;

  const parts = [];
  if (flaggedSensitive.length > 0) {
    const shown = flaggedSensitive.slice(0, 5).join(', ');
    const extra = flaggedSensitive.length > 5 ? ' (+' + (flaggedSensitive.length - 5) + ' more)' : '';
    parts.push('unrequested sensitive edits: ' + shown + extra);
  }
  if (wideEditCount > 0) {
    parts.push('wide change across ' + wideEditCount + ' files without a multi-file refactor/migration prompt');
  }
  return parts.join('; ');
}

function allowStop(workspaceRoot) {
  if (workspaceRoot) {
    try {
      flushUnaddressedHits(workspaceRoot, {
        host: 'antigravity',
        recheckFile: function (fp) {
          return inspectFileActiveRules(fp, workspaceRoot);
        },
      });
      if (getLearningMode(workspaceRoot) === 'ephemeral') {
        clearEphemeralEvidence(workspaceRoot);
      }
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write('[asc-stop] evidence flush failed: ' + err.message + '\n');
      }
    }
  }
  process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
  process.exit(0);
}

function isInspectionCommand(cmd) {
  const trimmed = (cmd || '').trim().toLowerCase();
  if (/^ascx\s+inspect\b/.test(trimmed)) return true;
  const unascx = trimmed.replace(/^ascx\s+(?:--budget=(?:short|medium|long)\s+)?/, '');
  return /^(?:git\s+status|git\s+diff|dir|ls|pwd|cd|echo|cat|type)\b/i.test(unascx);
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
      try { steps.push(JSON.parse(lines[i])); } catch (_) {}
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
    let hasPlanApprovalContext = /(?:The user has approved this document|Comments on artifact URI)/i.test(lastUserPrompt);
    const editedFiles = new Set();
    const editedUiFiles = new Set();

    for (let i = startIdx; i < steps.length; i++) {
      const step = steps[i];
      if (!step) continue;
      if (step.type === 'SYSTEM_MESSAGE' && typeof step.content === 'string' && step.content.includes('[ASC Scope Drift]')) {
        alreadyWarnedScopeDrift = true;
      }
      if (step.type !== 'PLANNER_RESPONSE' || !Array.isArray(step.tool_calls)) continue;

      for (let j = 0; j < step.tool_calls.length; j++) {
        const tc = step.tool_calls[j];
        if (!tc || !tc.name) continue;
        if (tc.name === 'exit_plan_mode') {
          hasPlanApprovalContext = true;
          continue;
        }
        if (tc.name === 'run_command' || tc.name === 'Bash' || tc.name === 'run_shell_command') continue;

        const args = tc.args || {};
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

    if (lastSourceEditIdx !== -1) {
      const postEditCommands = [];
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

      if (postEditCommands.length === 0) {
        const uiNote = lastUiEditIdx >= lastSourceEditIdx && lastUiEditIdx !== -1
          ? ' For UI modifications, run the UI test suite or `asc preview <url|file> [--mobile]` and confirm exit code 0 before concluding.'
          : ' Execute the relevant test, build, or syntax check command and confirm exit code 0 before concluding.';
        process.stdout.write(JSON.stringify({
          decision: 'continue',
          reason: '[ASC Verification Gate] Source code was modified this turn without running a fresh verification or test command afterward. Iron Law: No completion claims without fresh verification evidence.' + uiNote,
        }) + '\n');
        process.exit(0);
        return;
      }

      const nonInspectionCmds = postEditCommands.filter(function (c) { return !isInspectionCommand(c.cmdLine); });
      if (nonInspectionCmds.length === 0) {
        const uiNote = lastUiEditIdx >= lastSourceEditIdx && lastUiEditIdx !== -1
          ? ' For UI files, run the UI test suite or `asc preview <url|file> [--mobile]` and confirm exit code 0 before concluding.'
          : ' Execute the test suite, build, or syntax check and confirm exit code 0 before concluding.';
        process.stdout.write(JSON.stringify({
          decision: 'continue',
          reason: '[ASC Verification Gate] Source code was modified this turn, but only inspection commands were executed (' + postEditCommands.map(function (c) { return c.cmdLine; }).join(', ') + '). An inspection command is not verification.' + uiNote,
        }) + '\n');
        process.exit(0);
        return;
      }

      const lastExecution = nonInspectionCmds[nonInspectionCmds.length - 1];
      if (primaryWorkspace) {
        try {
          recordVerificationOutcome(primaryWorkspace, {
            tool: 'stop-cmd',
            passed: !lastExecution.failed,
            exitCode: lastExecution.failed ? 1 : 0,
            host: 'antigravity',
          });
        } catch (_) {}
      }
      if (lastExecution.failed) {
        process.stdout.write(JSON.stringify({
          decision: 'continue',
          reason: '[ASC Self-Healing Gate] The last verification command (' + (lastExecution.cmdLine || 'test/build') + ') exited with a non-zero exit code. Iron Law: No completion claims without fresh passing evidence. Follow the 4-phase repair loop: (1) Isolate failure trace from output, (2) Apply minimal implementation fix without weakening test assertions, (3) Re-run verification until exit code 0.',
        }) + '\n');
        process.exit(0);
        return;
      }
    }

    if (editedUiFiles.size > 0 && isCopyAuditBlocking(primaryWorkspace)) {
      const uiFindings = [];
      editedUiFiles.forEach(function (filePath) {
        const res = auditUiFile(filePath, { userPrompt: lastUserPrompt });
        if (res && res.totalViolations > 0) {
          for (let i = 0; i < res.violations.length; i++) {
            const v = res.violations[i];
            uiFindings.push(path.basename(filePath) + ':' + v.line + ' [' + v.type + '] ' + v.detail);
          }
        }
      });
      if (uiFindings.length > 0) {
        process.stdout.write(JSON.stringify({
          decision: 'continue',
          reason: '[ASC Page Copy Audit] Detected ' + uiFindings.length + ' UI copy/redundancy defect(s) in edited page files:\n- ' + uiFindings.slice(0, 6).join('\n- ') + '\nFix mixed languages, remove system-centered narration or leaked calculation instructions, assign each field to one region, and re-run verification.',
        }) + '\n');
        process.exit(0);
        return;
      }
    }

    const scopeDriftMode = resolveProjectProfile(primaryWorkspace).hooks.scopeDrift;
    if (scopeDriftMode !== 'off' && !alreadyWarnedScopeDrift) {
      const driftSummary = detectScopeDrift(editedFiles, primaryWorkspace, lastUserPrompt, {
        allowWideEdits: hasPlanApprovalContext,
      });
      if (driftSummary) {
        const driftReason = '[ASC Scope Drift] Detected ' + driftSummary
          + '. Confirm these edits were intentional and disclose them in your final summary (or revert unintended changes).';
        process.stdout.write(JSON.stringify({
          decision: scopeDriftMode === 'advisory' ? 'allow' : 'continue',
          reason: driftReason,
        }) + '\n');
        process.exit(0);
        return;
      }
    }

    allowStop(primaryWorkspace);
  } catch (_) {
    allowStop();
  }
}

if (require.main === module) {
  readStdinJson(2500, run, allowStop);
}

module.exports = { run };

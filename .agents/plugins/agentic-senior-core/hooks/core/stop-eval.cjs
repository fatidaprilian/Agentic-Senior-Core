// Pure Stop verification, UI copy audit, and scope-drift evaluation engine.
// Shared by Antigravity, Claude Code, and Codex CLI Stop hook adapters.

const fs = require('fs');
const path = require('path');
const { SOURCE_EXTENSIONS } = require('../constants.cjs');
const {
  normalizeEditToolCall,
  resolveWorkspaceRoot,
  getProjectConfigDir,
  shouldPersistProjectStore,
} = require('../path-util.cjs');
const { auditUiFile } = require('../page-copy-audit.cjs');
const { resolveProjectProfile } = require('../project-profile.cjs');
const {
  recordVerificationOutcome,
  recordSkillInvocation,
  detectCorrectionIntent,
  captureChatCorrectionCandidate,
  hasRecentReflectionSignal,
  markReflectionCompleted,
  flushUnaddressedHits,
  clearEphemeralEvidence,
  getLearningMode,
  resetTurnBlastRadius,
  recordAuditWatermark,
} = require('./evidence-store.cjs');
const { inspectFileActiveRules } = require('./post-edit-eval.cjs');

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

function isInspectionCommand(cmd) {
  const trimmed = (cmd || '').trim().toLowerCase();
  if (/^ascx\s+inspect\b/.test(trimmed)) return true;
  const unascx = trimmed.replace(/^ascx\s+(?:--budget=(?:short|medium|long)\s+)?/, '');
  return /^(?:git\s+status|git\s+diff|dir|ls|pwd|cd|echo|cat|type)\b/i.test(unascx);
}

function extractSkillNameFromPath(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  const match = filePath.match(/(?:^|[\\/])skills[\\/]([a-z0-9-]+)[\\/]SKILL\.md$/i);
  return match ? match[1].toLowerCase() : '';
}

function collectSkillFromToolCall(name, args, invokedSkills) {
  if (!invokedSkills) return;
  const safeName = String(name || '');
  const safeArgs = args && typeof args === 'object' ? args : {};
  if (safeName === 'Skill') {
    const rawSkill = String(safeArgs.skill || safeArgs.name || '').trim().replace(/^\/+/, '').toLowerCase();
    if (rawSkill) invokedSkills.add(rawSkill);
    return;
  }
  if (['Read', 'read_file', 'view_file', 'open_file'].includes(safeName)) {
    const readPath = safeArgs.file_path || safeArgs.path || safeArgs.Path || safeArgs.AbsolutePath || '';
    const skillName = extractSkillNameFromPath(readPath);
    if (skillName) invokedSkills.add(skillName);
    return;
  }
  if (['Bash', 'shell_command', 'exec_command', 'shell'].includes(safeName)) {
    const rawCmd = safeArgs.command !== undefined ? safeArgs.command : (safeArgs.cmd || safeArgs.input || '');
    const cmdText = Array.isArray(rawCmd) ? rawCmd.join(' ') : String(rawCmd || '');
    const m = cmdText.match(/(?:^|[\\/\s"'])skills[\\/]([a-z0-9-]+)[\\/]SKILL\.md(?=$|[\s"'])/i);
    if (m && m[1]) invokedSkills.add(m[1].toLowerCase());
  }
}

function isAscCliAvailableInPath(env = process.env) {
  const rawPath = env && (env.PATH || env.Path || '');
  if (!rawPath || typeof rawPath !== 'string') return false;
  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  const candidates = process.platform === 'win32'
    ? ['asc.cmd', 'asc.exe', 'asc.ps1', 'asc']
    : ['asc'];
  for (let i = 0; i < dirs.length; i++) {
    for (let j = 0; j < candidates.length; j++) {
      try {
        if (fs.existsSync(path.join(dirs[i], candidates[j]))) return true;
      } catch (_) {}
    }
  }
  return false;
}

function resolveLearnCliPrefix(env = process.env) {
  if (isAscCliAvailableInPath(env)) return 'asc learn';
  const fallbackScript = path.resolve(__dirname, '..', 'learn-cli.cjs').replace(/\\/g, '/');
  return 'node "' + fallbackScript + '"';
}

function evaluateStopReflection({
  workspaceRoot = '',
  editedFiles = new Set(),
  editedUiFiles = new Set(),
  userPrompt = '',
  alreadyReflected = false,
  env = process.env,
} = {}) {
  if (String(env.ASC_REFLECT_MODE || '').trim().toLowerCase() === 'off') {
    return { trigger: false, reason: '' };
  }
  if (alreadyReflected || !workspaceRoot || getLearningMode(workspaceRoot) === 'off') {
    return { trigger: false, reason: '' };
  }

  const correction = detectCorrectionIntent(userPrompt);
  if (!correction && (!editedFiles || editedFiles.size === 0)) {
    return { trigger: false, reason: '' };
  }

  const recent = hasRecentReflectionSignal(workspaceRoot);
  if (!correction && !recent.triggered) {
    return { trigger: false, reason: '' };
  }

  const signalParts = [];
  if (correction) signalParts.push('user correction');
  if (recent.signals.length > 0) signalParts.push(...recent.signals);
  markReflectionCompleted(workspaceRoot, { eventTs: recent.latestEventTs || new Date().toISOString() });

  const learnCmd = resolveLearnCliPrefix(env);
  const uiSlopLine = editedUiFiles && editedUiFiles.size > 0
    ? '\nAlso inspect edited UI/copy for semantic AI slop (generic layout, stiff copy, data echoing), domain term consistency across components, ambiguous dialog button pairs, and whether each button label matches its actual handler action before concluding.'
    : '';
  const body = correction
    ? '1. User correction detected: "' + correction.slice(0, 120) + '". Save 1 generalized, project-specific provisional rule (unless strictly a one-time task detail, already in core ASC rules, or weakening security) via: ' + learnCmd + ' record --provisional --summary "<rule <= 120 chars>"\n'
      + '2. Disclose the saved rule in 1 line: [ASC Learned] "<rule>" (undo: ' + learnCmd + ' undo <id>)\n'
      + '3. Skip saving only if it is strictly a one-off change or weakens security.'
    : '1. If this turn surfaced 1 concrete, project-specific, non-obvious rule (not already in core ASC rules, never weakening security), run: ' + learnCmd + ' record --provisional --summary "<rule <= 120 chars>"\n'
      + '2. Disclose any saved rule in 1 line: [ASC Learned] "<rule>" (undo: ' + learnCmd + ' undo <id>)\n'
      + '3. If nothing is worth codifying (or it was a one-off), skip saving and conclude normally.';
  return {
    trigger: true,
    reason: '[ASC Reflect] Learning signal detected (' + signalParts.join(', ') + '). Before finishing:\n'
      + body
      + uiSlopLine,
  };
}

function evaluateTurnStop({
  host = 'antigravity',
  workspaceRoot = '',
  editedFiles = new Set(),
  editedUiFiles = new Set(),
  lastSourceEditIdx = -1,
  lastUiEditIdx = -1,
  postEditCommands = [],
  userPrompt = '',
  alreadyWarnedScopeDrift = false,
  alreadyReflected = false,
  allowWideEdits = false,
} = {}) {
  if (lastSourceEditIdx !== -1) {
    if (postEditCommands.length === 0) {
      const uiNote = lastUiEditIdx >= lastSourceEditIdx && lastUiEditIdx !== -1
        ? ' For UI modifications, run the UI test suite or `asc preview <url|file> [--mobile]` and confirm exit code 0 before concluding.'
        : ' Execute the relevant test, build, or syntax check command and confirm exit code 0 before concluding.';
      return {
        block: true,
        reason: '[ASC Verification Gate] Source code was modified this turn without running a fresh verification or test command afterward. Iron Law: No completion claims without fresh verification evidence.' + uiNote,
      };
    }

    const nonInspectionCmds = postEditCommands.filter(function (c) { return !isInspectionCommand(c.cmdLine); });
    if (nonInspectionCmds.length === 0) {
      const uiNote = lastUiEditIdx >= lastSourceEditIdx && lastUiEditIdx !== -1
        ? ' For UI files, run the UI test suite or `asc preview <url|file> [--mobile]` and confirm exit code 0 before concluding.'
        : ' Execute the test suite, build, or syntax check and confirm exit code 0 before concluding.';
      return {
        block: true,
        reason: '[ASC Verification Gate] Source code was modified this turn, but only inspection commands were executed (' + postEditCommands.map(function (c) { return c.cmdLine; }).join(', ') + '). An inspection command is not verification.' + uiNote,
      };
    }

    const lastExecution = nonInspectionCmds[nonInspectionCmds.length - 1];
    if (workspaceRoot) {
      try {
        recordVerificationOutcome(workspaceRoot, {
          tool: 'stop-cmd',
          passed: !lastExecution.failed,
          exitCode: lastExecution.failed ? 1 : 0,
          host,
        });
      } catch (err) {
        if (process.env.ASC_DEBUG === '1') {
          process.stderr.write('[asc-stop] recordVerificationOutcome failed: ' + err.message + '\n');
        }
      }
    }

    if (lastExecution.failed) {
      return {
        block: true,
        reason: '[ASC Self-Healing Gate] The last verification command (' + (lastExecution.cmdLine || 'test/build') + ') exited with a non-zero exit code. Iron Law: No completion claims without fresh passing evidence. Follow the 4-phase repair loop: (1) Isolate failure trace from output, (2) Apply minimal implementation fix without weakening test assertions, (3) Re-run verification until exit code 0.',
      };
    }
  }

  if (editedUiFiles.size > 0 && isCopyAuditBlocking(workspaceRoot)) {
    const uiFindings = [];
    editedUiFiles.forEach(function (filePath) {
      const res = auditUiFile(filePath, { userPrompt });
      if (res && res.totalViolations > 0) {
        for (let i = 0; i < res.violations.length; i++) {
          const v = res.violations[i];
          uiFindings.push(path.basename(filePath) + ':' + v.line + ' [' + v.type + '] ' + v.detail);
        }
      }
    });
    if (uiFindings.length > 0) {
      return {
        block: true,
        reason: '[ASC Page Copy Audit] Detected ' + uiFindings.length + ' UI copy/redundancy defect(s) in edited page files:\n- ' + uiFindings.slice(0, 6).join('\n- ') + '\nFix mixed languages, remove system-centered narration or leaked calculation instructions, assign each field to one region, and re-run verification.',
      };
    }
  }

  const scopeDriftMode = resolveProjectProfile(workspaceRoot).hooks.scopeDrift;
  if (scopeDriftMode !== 'off' && !alreadyWarnedScopeDrift) {
    const driftSummary = detectScopeDrift(editedFiles, workspaceRoot, userPrompt, {
      allowWideEdits,
    });
    if (driftSummary) {
      const driftReason = '[ASC Scope Drift] Detected ' + driftSummary
        + '. Confirm these edits were intentional and disclose them in your final summary (or revert unintended changes).';
      return {
        block: scopeDriftMode !== 'advisory',
        advisory: scopeDriftMode === 'advisory',
        reason: driftReason,
      };
    }
  }

  const reflect = evaluateStopReflection({
    workspaceRoot,
    editedFiles,
    editedUiFiles,
    userPrompt,
    alreadyReflected,
  });
  if (reflect.trigger) {
    return { block: true, reason: reflect.reason };
  }

  return { block: false, reason: '' };
}

function readTranscriptEntries(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return [];
  const raw = fs.readFileSync(transcriptPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const entries = [];
  for (let i = 0; i < lines.length; i++) {
    try {
      entries.push(JSON.parse(lines[i]));
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write('[asc-stop] skipping malformed transcript line: ' + err.message + '\n');
      }
    }
  }
  return entries;
}

function resolveEditedPath(filePath, primaryWorkspace) {
  if (!filePath) return '';
  return path.isAbsolute(filePath) || !primaryWorkspace
    ? filePath
    : path.resolve(primaryWorkspace, filePath);
}

function recordEditedFile(resolvedPath, idx, state) {
  if (!resolvedPath) return;
  state.editedFiles.add(resolvedPath);
  const ext = path.extname(resolvedPath).slice(1).toLowerCase();
  if (SOURCE_EXTENSIONS.has(ext) || UI_EXTENSIONS.has(ext)) state.lastSourceEditIdx = idx;
  if (UI_EXTENSIONS.has(ext)) {
    state.lastUiEditIdx = idx;
    if (ext !== 'css') state.editedUiFiles.add(resolvedPath);
  }
}

function extractTextFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (let i = 0; i < content.length; i++) {
    const item = content[i];
    if (!item) continue;
    if (typeof item === 'string') parts.push(item);
    else if ((item.type === 'text' || item.type === 'input_text' || item.type === 'output_text') && typeof item.text === 'string') {
      parts.push(item.text);
    } else if (typeof item.content === 'string') {
      parts.push(item.content);
    }
  }
  return parts.join('\n').trim();
}

function parseExitFailureFromOutput(outputText, explicitError = false) {
  if (explicitError) return true;
  const text = String(outputText || '');
  if (!text) return false;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') {
      const code = parsed.exit_code !== undefined ? parsed.exit_code : parsed.exitCode;
      if (typeof code === 'number' && code !== 0) return true;
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-stop] non-json output fallback: ' + err.message + '\n');
    }
  }
  const exitMatches = Array.from(text.matchAll(/(?:Command exited with code|Process exited with code|Exit code:?)\s*(\d+)/gi));
  if (exitMatches.length > 0 && parseInt(exitMatches[exitMatches.length - 1][1], 10) !== 0) {
    return true;
  }
  return false;
}

function parseClaudeTranscript(transcriptPath, primaryWorkspace) {
  const entries = readTranscriptEntries(transcriptPath);
  let startIdx = 0;
  let lastUserPrompt = '';

  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (!e) continue;
    const role = e.type === 'user' ? 'user' : (e.message && e.message.role);
    if (role !== 'user') continue;
    const rawContent = e.message ? e.message.content : e.content;
    if (typeof rawContent === 'string' && rawContent.trim()) {
      lastUserPrompt = rawContent;
      startIdx = i + 1;
      break;
    }
    if (Array.isArray(rawContent)) {
      const hasUserText = rawContent.some((b) => b && b.type === 'text' && typeof b.text === 'string' && b.text.trim());
      if (hasUserText) {
        lastUserPrompt = extractTextFromContent(rawContent);
        startIdx = i + 1;
        break;
      }
    }
  }

  const state = {
    editedFiles: new Set(),
    editedUiFiles: new Set(),
    lastSourceEditIdx: -1,
    lastUiEditIdx: -1,
    alreadyWarnedScopeDrift: false,
    alreadyReflected: false,
    hasPlanApprovalContext: /(?:The user has approved this document|Comments on artifact URI)/i.test(lastUserPrompt),
    lastUserPrompt,
    postEditCommands: [],
    invokedSkills: new Set(),
    reviewCleanApproved: false,
  };

  const toolResultsById = new Map();
  const shellCalls = [];
  let callSeq = 0;

  for (let i = startIdx; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const rawLineText = JSON.stringify(entry);
    if (rawLineText.includes('[ASC Scope Drift]')) state.alreadyWarnedScopeDrift = true;
    if (rawLineText.includes('[ASC Reflect]')) state.alreadyReflected = true;

    const msg = entry.message || entry;
    const content = msg && msg.content;
    if (msg && msg.role === 'assistant') {
      const assistantText = extractTextFromContent(content);
      if (assistantText) state.reviewCleanApproved = /VERDICT:\s*CLEAN\s*\/\s*APPROVE/i.test(assistantText);
    }
    if (!Array.isArray(content)) continue;

    for (let j = 0; j < content.length; j++) {
      const block = content[j];
      if (!block) continue;
      if (block.type === 'tool_result' && block.tool_use_id) {
        const resText = extractTextFromContent(block.content);
        toolResultsById.set(block.tool_use_id, {
          output: resText,
          isError: Boolean(block.is_error),
        });
        continue;
      }
      if (block.type !== 'tool_use' || !block.name) continue;

      const idx = callSeq++;
      const args = block.input || {};
      if (block.name === 'ExitPlanMode') {
        state.hasPlanApprovalContext = true;
        continue;
      }
      collectSkillFromToolCall(block.name, args, state.invokedSkills);
      if (block.name === 'Bash' || block.name === 'PowerShell') {
        const cmdLine = args.command || args.cmd || '';
        shellCalls.push({ idx, id: block.id || '', cmdLine });
        continue;
      }

      const norm = normalizeEditToolCall(block.name, args);
      if (!norm || !norm.filePath) continue;
      recordEditedFile(resolveEditedPath(norm.filePath, primaryWorkspace), idx, state);
    }
  }

  for (let i = 0; i < shellCalls.length; i++) {
    const sc = shellCalls[i];
    if (sc.idx <= state.lastSourceEditIdx) continue;
    const res = sc.id ? toolResultsById.get(sc.id) : null;
    const output = res ? res.output : '';
    const failed = parseExitFailureFromOutput(output, res ? res.isError : false);
    state.postEditCommands.push({ stepIdx: sc.idx, cmdLine: sc.cmdLine, failed, output });
  }

  return state;
}

function extractAllApplyPatchFiles(patchText) {
  const files = [];
  const lines = String(patchText || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+(.+)$/);
    if (m && m[1]) files.push(m[1].trim());
  }
  return files;
}

function parseCodexTranscript(transcriptPath, primaryWorkspace) {
  const entries = readTranscriptEntries(transcriptPath);
  let startIdx = 0;
  let lastUserPrompt = '';

  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (!e) continue;
    const payload = e.payload || {};
    if (e.type === 'event_msg' && payload.type === 'user_message' && typeof payload.message === 'string') {
      lastUserPrompt = payload.message;
      startIdx = i + 1;
      break;
    }
    if (e.type === 'response_item' && payload.type === 'message' && payload.role === 'user') {
      const text = extractTextFromContent(payload.content);
      if (text) {
        lastUserPrompt = text;
        startIdx = i + 1;
        break;
      }
    }
    if (e.type === 'user') {
      const text = extractTextFromContent(e.content !== undefined ? e.content : (e.message && e.message.content));
      if (text) {
        lastUserPrompt = text;
        startIdx = i + 1;
        break;
      }
    }
  }

  const state = {
    editedFiles: new Set(),
    editedUiFiles: new Set(),
    lastSourceEditIdx: -1,
    lastUiEditIdx: -1,
    alreadyWarnedScopeDrift: false,
    alreadyReflected: false,
    hasPlanApprovalContext: /(?:The user has approved this document|Comments on artifact URI)/i.test(lastUserPrompt),
    lastUserPrompt,
    postEditCommands: [],
    invokedSkills: new Set(),
    reviewCleanApproved: false,
  };

  const outputsByCallId = new Map();
  const shellCalls = [];
  let callSeq = 0;

  for (let i = startIdx; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const rawCodexText = JSON.stringify(entry);
    if (rawCodexText.includes('[ASC Scope Drift]')) state.alreadyWarnedScopeDrift = true;
    if (rawCodexText.includes('[ASC Reflect]')) state.alreadyReflected = true;

    const payload = entry.payload || entry;
    if (payload.type === 'message' && payload.role === 'assistant') {
      const assistantText = extractTextFromContent(payload.content);
      if (assistantText) state.reviewCleanApproved = /VERDICT:\s*CLEAN\s*\/\s*APPROVE/i.test(assistantText);
    }
    if (payload.type === 'function_call_output' || payload.type === 'custom_tool_call_output') {
      const callId = payload.call_id || payload.id || '';
      if (callId) {
        const outText = typeof payload.output === 'string' ? payload.output : JSON.stringify(payload.output || '');
        outputsByCallId.set(callId, {
          output: outText,
          failed: parseExitFailureFromOutput(outText, Boolean(payload.is_error)),
        });
      }
      continue;
    }

    if (payload.type === 'function_call' || payload.type === 'custom_tool_call') {
      const name = payload.name || '';
      if (!name) continue;
      const idx = callSeq++;
      const rawInput = payload.arguments !== undefined ? payload.arguments : payload.input;
      let parsedArgs = {};
      if (typeof rawInput === 'string') {
        try {
          parsedArgs = JSON.parse(rawInput);
        } catch (err) {
          if (process.env.ASC_DEBUG === '1') {
            process.stderr.write('[asc-stop] raw tool input fallback: ' + err.message + '\n');
          }
          parsedArgs = { input: rawInput };
        }
      } else if (rawInput && typeof rawInput === 'object') {
        parsedArgs = rawInput;
      }

      collectSkillFromToolCall(name, parsedArgs, state.invokedSkills);

      if (name === 'Bash' || name === 'shell_command' || name === 'exec_command' || name === 'shell') {
        const rawCmd = parsedArgs.command !== undefined ? parsedArgs.command : (parsedArgs.cmd || parsedArgs.input || '');
        const cmdLine = Array.isArray(rawCmd) ? rawCmd.join(' ') : String(rawCmd || '');
        shellCalls.push({ idx, callId: payload.call_id || payload.id || '', cmdLine });
        continue;
      }

      if (name === 'apply_patch') {
        const patchText = typeof rawInput === 'string'
          ? rawInput
          : String(parsedArgs.command || parsedArgs.patch || parsedArgs.input || parsedArgs.content || '');
        const patchFiles = extractAllApplyPatchFiles(patchText);
        if (patchFiles.length > 0) {
          for (let p = 0; p < patchFiles.length; p++) {
            recordEditedFile(resolveEditedPath(patchFiles[p], primaryWorkspace), idx, state);
          }
          continue;
        }
      }

      const norm = normalizeEditToolCall(name, parsedArgs);
      if (norm && norm.filePath) {
        recordEditedFile(resolveEditedPath(norm.filePath, primaryWorkspace), idx, state);
      }
    }
  }

  for (let i = 0; i < shellCalls.length; i++) {
    const sc = shellCalls[i];
    if (sc.idx <= state.lastSourceEditIdx) continue;
    const res = sc.callId ? outputsByCallId.get(sc.callId) : null;
    state.postEditCommands.push({
      stepIdx: sc.idx,
      cmdLine: sc.cmdLine,
      failed: res ? res.failed : false,
      output: res ? res.output : '',
    });
  }

  return state;
}

function flushStopEvidence(workspaceRoot, host) {
  if (!workspaceRoot) return;
  try {
    resetTurnBlastRadius(workspaceRoot);
    flushUnaddressedHits(workspaceRoot, {
      host,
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

function runStandardStopHook(data, { host, parseTranscript }) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  try {
    if (!data || typeof data !== 'object' || data.stop_hook_active === true) {
      flushStopEvidence(workspaceRoot, host);
      return null;
    }
    if (Array.isArray(data.background_tasks) && data.background_tasks.length > 0) {
      return null;
    }
    if (!data.transcript_path || !fs.existsSync(data.transcript_path)) {
      flushStopEvidence(workspaceRoot, host);
      return null;
    }

    const parsed = parseTranscript(data.transcript_path, workspaceRoot);
    if (workspaceRoot && parsed.invokedSkills && parsed.invokedSkills.size > 0) {
      parsed.invokedSkills.forEach(function (skill) {
        recordSkillInvocation(workspaceRoot, { skill, host, source: 'transcript' });
      });
    }
    const lastMsgApproved = typeof data.last_assistant_message === 'string'
      && /VERDICT:\s*CLEAN\s*\/\s*APPROVE/i.test(data.last_assistant_message);
    if (workspaceRoot && parsed.invokedSkills && parsed.invokedSkills.has('asc-review') && (parsed.reviewCleanApproved || lastMsgApproved)) {
      recordAuditWatermark(workspaceRoot, { scope: 'diff', verdict: 'CLEAN / APPROVE', host, blockingCount: 0 });
    }
    if (workspaceRoot && parsed.lastUserPrompt) {
      captureChatCorrectionCandidate(workspaceRoot, parsed.lastUserPrompt, { host });
    }
    const res = evaluateTurnStop({
      host,
      workspaceRoot,
      editedFiles: parsed.editedFiles,
      editedUiFiles: parsed.editedUiFiles,
      lastSourceEditIdx: parsed.lastSourceEditIdx,
      lastUiEditIdx: parsed.lastUiEditIdx,
      postEditCommands: parsed.postEditCommands,
      userPrompt: parsed.lastUserPrompt,
      alreadyWarnedScopeDrift: parsed.alreadyWarnedScopeDrift,
      alreadyReflected: parsed.alreadyReflected,
      allowWideEdits: parsed.hasPlanApprovalContext,
    });

    if (res.block) {
      return { decision: 'block', reason: res.reason };
    }
    flushStopEvidence(workspaceRoot, host);
    return null;
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-stop] evaluation error: ' + err.message + '\n');
    }
    flushStopEvidence(workspaceRoot, host);
    return null;
  }
}

const TURN_STATE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TURN_STATE_FILES = 10;

function getTurnStateFile(workspaceRoot, sessionId) {
  if (!workspaceRoot || !sessionId || !shouldPersistProjectStore(workspaceRoot)) return '';
  const cleanId = String(sessionId).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 64) || 'default';
  return path.join(getProjectConfigDir(workspaceRoot), 'turn-state', cleanId + '.json');
}

function pruneOldTurnStateFiles(turnDir) {
  try {
    const names = fs.readdirSync(turnDir).filter((n) => n.endsWith('.json'));
    const now = Date.now();
    const entries = [];
    for (let i = 0; i < names.length; i++) {
      const fullPath = path.join(turnDir, names[i]);
      try {
        const st = fs.statSync(fullPath);
        if (now - st.mtimeMs > TURN_STATE_TTL_MS) {
          fs.unlinkSync(fullPath);
          continue;
        }
        entries.push({ fullPath, mtimeMs: st.mtimeMs });
      } catch (err) {
        if (process.env.ASC_DEBUG === '1') {
          process.stderr.write('[asc-stop] turn-state stat failed: ' + err.message + '\n');
        }
      }
    }
    if (entries.length > MAX_TURN_STATE_FILES) {
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (let i = 0; i < entries.length - MAX_TURN_STATE_FILES; i++) {
        try {
          fs.unlinkSync(entries[i].fullPath);
        } catch (err) {
          if (process.env.ASC_DEBUG === '1') {
            process.stderr.write('[asc-stop] turn-state prune failed: ' + err.message + '\n');
          }
        }
      }
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT' && process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-stop] turn-state readdir failed: ' + err.message + '\n');
    }
  }
}

function readTurnStateRaw(filePath) {
  const base = { seq: 0, editedFiles: [], editedUiFiles: [], lastSourceEditSeq: -1, lastUiEditSeq: -1, commands: [] };
  if (!filePath || !fs.existsSync(filePath)) return base;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return base;
    return {
      seq: Number.isFinite(parsed.seq) ? parsed.seq : 0,
      editedFiles: Array.isArray(parsed.editedFiles) ? parsed.editedFiles : [],
      editedUiFiles: Array.isArray(parsed.editedUiFiles) ? parsed.editedUiFiles : [],
      lastSourceEditSeq: Number.isFinite(parsed.lastSourceEditSeq) ? parsed.lastSourceEditSeq : -1,
      lastUiEditSeq: Number.isFinite(parsed.lastUiEditSeq) ? parsed.lastUiEditSeq : -1,
      commands: Array.isArray(parsed.commands) ? parsed.commands : [],
    };
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-stop] turn-state read failed: ' + err.message + '\n');
    }
    return base;
  }
}

function writeTurnStateRaw(filePath, state) {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(state), 'utf8');
    pruneOldTurnStateFiles(dir);
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-stop] turn-state write failed: ' + err.message + '\n');
    }
  }
}

function recordTurnEdit(workspaceRoot, sessionId, filePath) {
  const stateFile = getTurnStateFile(workspaceRoot, sessionId);
  if (!stateFile || !filePath) return;
  const resolvedPath = resolveEditedPath(filePath, workspaceRoot);
  const state = readTurnStateRaw(stateFile);
  const seq = ++state.seq;
  if (!state.editedFiles.includes(resolvedPath)) state.editedFiles.push(resolvedPath);
  const ext = path.extname(resolvedPath).slice(1).toLowerCase();
  if (SOURCE_EXTENSIONS.has(ext) || UI_EXTENSIONS.has(ext)) state.lastSourceEditSeq = seq;
  if (UI_EXTENSIONS.has(ext)) {
    state.lastUiEditSeq = seq;
    if (ext !== 'css' && !state.editedUiFiles.includes(resolvedPath)) {
      state.editedUiFiles.push(resolvedPath);
    }
  }
  writeTurnStateRaw(stateFile, state);
}

function recordTurnCommand(workspaceRoot, sessionId, cmdLine) {
  const stateFile = getTurnStateFile(workspaceRoot, sessionId);
  const cleanCmd = String(cmdLine || '').trim().slice(0, 200);
  if (!stateFile || !cleanCmd) return;
  const state = readTurnStateRaw(stateFile);
  const seq = ++state.seq;
  state.commands.push({ seq, cmdLine: cleanCmd });
  if (state.commands.length > 20) state.commands = state.commands.slice(-20);
  writeTurnStateRaw(stateFile, state);
}

function consumeTurnState(workspaceRoot, sessionId) {
  const stateFile = getTurnStateFile(workspaceRoot, sessionId);
  if (!stateFile || !fs.existsSync(stateFile)) return null;
  const raw = readTurnStateRaw(stateFile);
  try {
    fs.unlinkSync(stateFile);
  } catch (err) {
    if (err && err.code !== 'ENOENT' && process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-stop] turn-state unlink failed: ' + err.message + '\n');
    }
  }
  const postEditCommands = raw.lastSourceEditSeq === -1
    ? []
    : raw.commands
      .filter((c) => c && c.seq > raw.lastSourceEditSeq)
      .map((c) => ({ stepIdx: c.seq, cmdLine: c.cmdLine, failed: false, output: '' }));
  return {
    editedFiles: new Set(raw.editedFiles),
    editedUiFiles: new Set(raw.editedUiFiles),
    lastSourceEditIdx: raw.lastSourceEditSeq,
    lastUiEditIdx: raw.lastUiEditSeq,
    postEditCommands,
  };
}

module.exports = {
  UI_EXTENSIONS,
  WIDE_EDIT_FILE_THRESHOLD,
  WIDE_EDIT_PROMPT_ALLOW,
  SENSITIVE_SCOPE_RULES,
  isCopyAuditBlocking,
  detectScopeDrift,
  isInspectionCommand,
  extractSkillNameFromPath,
  isAscCliAvailableInPath,
  resolveLearnCliPrefix,
  evaluateStopReflection,
  evaluateTurnStop,
  parseClaudeTranscript,
  parseCodexTranscript,
  flushStopEvidence,
  runStandardStopHook,
  recordTurnEdit,
  recordTurnCommand,
  consumeTurnState,
};

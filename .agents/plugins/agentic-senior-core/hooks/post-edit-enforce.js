#!/usr/bin/env node
// Agentic Senior Core — PostToolUse enforcement hook
// Fires after Edit/Write. Checks for ladder violations and injects a nudge.
// Supports Claude Code, Codex CLI, and GitHub Copilot CLI.

const fs = require('fs');
const path = require('path');

let STDLIB_DUPLICATES = new Set();
let REVIEW_DUPLICATES = new Set();

try {
  const knownPath = path.join(__dirname, 'lib', 'known-duplicates.json');
  if (fs.existsSync(knownPath)) {
    const raw = JSON.parse(fs.readFileSync(knownPath, 'utf8'));
    // Tiered structure (v5): 'block' + 'review'. This hook is advisory, so both
    // tiers land here; the pre-tool gate is what distinguishes them.
    if (Array.isArray(raw.block) || Array.isArray(raw.review)) {
      STDLIB_DUPLICATES = new Set(raw.block || []);
      REVIEW_DUPLICATES = new Set(raw.review || []);
    } else if (Array.isArray(raw.duplicates)) {
      REVIEW_DUPLICATES = new Set(raw.duplicates);
    }
  }
} catch (_) { }

let SECURITY_PATTERNS = { patterns: [], fileSpecific: {} };
try {
  const secPath = path.join(__dirname, 'lib', 'known-security-patterns.json');
  if (fs.existsSync(secPath)) {
    SECURITY_PATTERNS = JSON.parse(fs.readFileSync(secPath, 'utf8'));
  }
} catch (_) { }

let UI_SLOP_PATTERNS = { patterns: [] };
try {
  const slopPath = path.join(__dirname, 'lib', 'known-ui-slop-patterns.json');
  if (fs.existsSync(slopPath)) {
    UI_SLOP_PATTERNS = JSON.parse(fs.readFileSync(slopPath, 'utf8'));
  }
} catch (_) { }

let STUB_PATTERNS = { patterns: [] };
try {
  const stubPath = path.join(__dirname, 'lib', 'known-stub-patterns.json');
  if (fs.existsSync(stubPath)) {
    STUB_PATTERNS = JSON.parse(fs.readFileSync(stubPath, 'utf8'));
  }
} catch (_) { }

const {
  SOURCE_EXTENSIONS,
  LOC_DELTA_THRESHOLD,
  NEW_FILE_LINE_THRESHOLD,
  SESSION_DRIFT_THRESHOLD,
  LADDER_PULSE_INTERVAL,
} = require('./constants.cjs');
const {
  getProjectConfigDir,
  isAntigravityPayload,
  resolveWorkspaceRoot,
  normalizeEditToolCall,
  makeSystemMessageStep,
} = require('./path-util.cjs');
const { findLayoutShells } = require('./component-registry.cjs');
const { auditPageSource } = require('./page-copy-audit.cjs');
const { resolveProjectProfile } = require('./project-profile.cjs');

let sourceEditCount = 0;

// Module-level counter for Claude Code path (resets per process spawn)
function logHook(event, msg) {
  try {
    const os = require('os');
    const logDir = path.join(os.homedir(), '.asc');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    const logFile = path.join(logDir, 'hooks.log');
    try {
      if (fs.existsSync(logFile)) {
        const stats = fs.statSync(logFile);
        if (stats.size > 100 * 1024) {
          const content = fs.readFileSync(logFile, 'utf8');
          const trimmed = content.slice(-50 * 1024);
          const firstNewline = trimmed.indexOf('\n');
          fs.writeFileSync(logFile, firstNewline >= 0 ? trimmed.slice(firstNewline + 1) : trimmed, 'utf8');
        }
      }
    } catch (_) {}
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] [post-edit-enforce] [${event}] ${msg}\n`, 'utf8');
  } catch (_) {}
}

logHook('ScriptStart', `pid=${process.pid} cwd=${process.cwd()}`);

if (process.stdin.isTTY) {
  logHook('StdinTTY', 'Exiting because stdin is a TTY');
  process.exit(0);
}

const stdinTimeout = setTimeout(() => {
  logHook('StdinTimeout', `No input after 3s, exiting bufferLen=${inputBuffer.length}`);
  process.exit(0);
}, 3000);

let handled = false;
let inputBuffer = '';

function dispatchInput(data) {
  if (handled) return;
  handled = true;
  clearTimeout(stdinTimeout);

  if (isAntigravityPayload(data)) {
    if (data.stepIdx !== undefined) {
      // Antigravity PostToolUse strictly expects {} on stdout
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }
    handleAntigravityPostInvocation(data);
    return;
  }

  const workspaceRoot = resolveWorkspaceRoot(data);
  const rawTool = data.tool_name || data.toolName || '';
  const rawInput = data.tool_input || data.toolInput || {};
  const norm = normalizeEditToolCall(rawTool, rawInput);

  if (norm) {
    const mappedInput = norm.canonicalTool === 'Edit'
      ? { file_path: norm.filePath, new_string: norm.newContent, old_string: norm.oldContent }
      : { file_path: norm.filePath, content: norm.newContent };
    processSingleEdit(norm.canonicalTool, mappedInput, function (nudge) {
      emitClaude(nudge);
    }, workspaceRoot, false);
  }
  process.exit(0);
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  inputBuffer += chunk;
  logHook('DataChunk', `len=${chunk.length} preview=${chunk.slice(0, 100).replace(/[\r\n]+/g, ' ')}`);
  try {
    const data = JSON.parse(inputBuffer);
    logHook('StdinData', 'keys=' + Object.keys(data).join(','));
    dispatchInput(data);
  } catch (e) {
    // incomplete json, wait for more chunks
  }
});

process.stdin.on('end', () => {
  if (handled) return;
  clearTimeout(stdinTimeout);
  logHook('StdinEnd', `bufferLen=${inputBuffer.length}`);
  if (inputBuffer.trim()) {
    try {
      const data = JSON.parse(inputBuffer);
      logHook('ParsedInputOnEnd', 'keys=' + Object.keys(data).join(','));
      dispatchInput(data);
    } catch (e) {
      logHook('JsonParseErrorOnEnd', e.message);
      process.exit(0);
    }
  } else {
    process.exit(0);
  }
});

function handleAntigravityPostInvocation(data) {
  try {
    const workspaceRoot = resolveWorkspaceRoot(data);
    if (!data.transcriptPath || !fs.existsSync(data.transcriptPath)) {
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }

    const lines = fs.readFileSync(data.transcriptPath, 'utf8').split('\n').filter(Boolean);
    const findings = [];
    const minStep = typeof data.initialNumSteps === 'number' ? data.initialNumSteps : 0;

    const parsedSteps = [];
    let lastUserInputIdx = 0;
    for (let i = 0; i < lines.length; i++) {
      try {
        const s = JSON.parse(lines[i]);
        parsedSteps.push(s);
        if (s && s.type === 'USER_INPUT') {
          lastUserInputIdx = parsedSteps.length - 1;
        }
      } catch (_) {}
    }

    const isBugPrompt = /\b(bug|error|crash|fail(?:ing|ed|s)?|broken|500|exception|kenapa gagal|kok error|benerin)\b/i
      .test(String(data.lastUserInput || ''));
    const testPathRe = /(?:\.test\.|\.spec\.|_test\.|__tests__[\/\\]|tests?[\/\\])/i;

    let priorTurnReproOrTest = false;
    for (let i = lastUserInputIdx; i < parsedSteps.length; i++) {
      const s = parsedSteps[i];
      if (!s || s.step_index >= minStep || s.type !== 'PLANNER_RESPONSE' || !Array.isArray(s.tool_calls)) continue;
      for (let j = 0; j < s.tool_calls.length; j++) {
        const tc = s.tool_calls[j];
        if (!tc) continue;
        if (tc.name === 'run_command' || tc.name === 'Bash' || tc.name === 'run_shell_command') {
          priorTurnReproOrTest = true;
        }
        const n = normalizeEditToolCall(tc.name, tc.args);
        if (n && n.filePath && testPathRe.test(n.filePath)) {
          priorTurnReproOrTest = true;
        }
      }
    }

    let sourceEditsSinceStart = 0;
    let prodEditsThisInv = 0;
    let reproOrTestThisInv = false;

    for (let i = 0; i < parsedSteps.length; i++) {
      const step = parsedSteps[i];
      if (step && step.step_index >= minStep && step.type === 'PLANNER_RESPONSE' && Array.isArray(step.tool_calls)) {
        for (let j = 0; j < step.tool_calls.length; j++) {
          const tc = step.tool_calls[j];
          if (!tc) continue;
          if (tc.name === 'run_command' || tc.name === 'Bash' || tc.name === 'run_shell_command') {
            reproOrTestThisInv = true;
            continue;
          }
          if (tc.args && (tc.args.ArtifactMetadata || tc.args.IsArtifact)) continue;

          const norm = normalizeEditToolCall(tc.name, tc.args);
          if (!norm || !norm.filePath) continue;

          if (testPathRe.test(norm.filePath)) {
            reproOrTestThisInv = true;
          }

          const ext = path.extname(norm.filePath).slice(1);
          if (SOURCE_EXTENSIONS.has(ext)) {
            sourceEditsSinceStart++;
            if (!testPathRe.test(norm.filePath)) {
              prodEditsThisInv++;
            }
          }

          const mappedInput = norm.canonicalTool === 'Edit'
            ? { file_path: norm.filePath, new_string: norm.newContent, old_string: norm.oldContent }
            : { file_path: norm.filePath, content: norm.newContent };

          processSingleEdit(norm.canonicalTool, mappedInput, function (nudge) {
            findings.push(nudge);
          }, workspaceRoot, true);
        }
      }
    }

    if (isBugPrompt && prodEditsThisInv > 0 && !priorTurnReproOrTest && !reproOrTestThisInv) {
      findings.push('[ASC Systematic Debugging] Production code was edited for a bug/error report before running a reproduction command or writing a failing regression test. Follow skills/asc-test/references/systematic-debugging.md (investigate root cause and reproduce first).');
    }

    if (sourceEditsSinceStart >= SESSION_DRIFT_THRESHOLD) {
      findings.push('[ASC Session Drift] ' + sourceEditsSinceStart + ' source file edits this invocation. '
        + 'Re-read the decision ladder before continuing: (1) Does this need to be built? '
        + '(2) Does the codebase already have this? (3) Stdlib/native? (4) Existing dependency?');
    }

    logHook('AntigravityResult', `sourceEdits=${sourceEditsSinceStart}, findings=${findings.length}`);

    if (findings.length > 0) {
      const injectSteps = findings.map(function (f) { return makeSystemMessageStep(f, 'asc-post-edit'); });
      const criticalSecurityRe = /\[ASC Security\].*(?:SQL injection|command injection|XSS risk|arbitrary code execution|arbitrary code injection|Hardcoded AWS access key|Private key material)/i;
      const hasBlockingFinding = findings.some(function (f) {
        return f.indexOf('[ASC Card Soup Alert]') !== -1
          || f.indexOf('[ASC Shell Collision Alert]') !== -1
          || f.indexOf('[ASC Test Integrity Alert]') !== -1
          || criticalSecurityRe.test(f);
      });
      const invNum = typeof data.invocationNum === 'number' ? data.invocationNum : 0;
      const out = { injectSteps: injectSteps };
      if (hasBlockingFinding && invNum < 5) {
        out.terminationBehavior = 'force_continue';
      }
      process.stdout.write(JSON.stringify(out) + '\n');
    } else {
      process.stdout.write('{}\n');
    }
  } catch (e) {
    logHook('AntigravityError', e.message);
    process.stdout.write('{}\n');
  }
  process.exit(0);
}

function processSingleEdit(toolName, toolInput, emitFn, workspaceRoot, skipSessionCounter) {
  const rawFilePath = toolInput.file_path || toolInput.TargetFile || toolInput.Path || toolInput.filePath || '';
  if (!rawFilePath) return;
  const root = workspaceRoot || process.cwd();
  const filePath = path.isAbsolute(rawFilePath) ? rawFilePath : path.resolve(root, rawFilePath);
  const findings = [];

  const isEdit = toolName === 'Edit' || toolName === 'edit_file' || toolName === 'replace_file_content' || toolName === 'multi_replace_file_content';
  const isWrite = toolName === 'Write' || toolName === 'write_file' || toolName === 'write_to_file';

  const ext = path.extname(filePath).slice(1);
  if (!skipSessionCounter && SOURCE_EXTENSIONS.has(ext)) {
    sourceEditCount++;
    if (sourceEditCount === SESSION_DRIFT_THRESHOLD) {
      findings.push('[ASC Session Drift] ' + SESSION_DRIFT_THRESHOLD + '+ source file edits this session. '
        + 'Re-read the decision ladder before continuing: (1) Does this need to be built? '
        + '(2) Does the codebase already have this? (3) Stdlib/native? (4) Existing dependency?');
    } else if (sourceEditCount > 0 && sourceEditCount % LADDER_PULSE_INTERVAL === 0) {
      findings.push('[ASC] Ladder check: (1) needed? (2) exists already \u2014 reuse? '
        + '(3) stdlib/native? (4) existing dep? (5) one function? Then minimal code.');
    }
  }

  if (filePath.endsWith('package.json')) {
    checkDependencyAddition(toolName, toolInput, findings);
  }

  if (SOURCE_EXTENSIONS.has(ext)) {
    if (isEdit) {
      checkLocDelta(toolInput, filePath, findings);
    } else if (isWrite) {
      checkNewFileSize(toolInput, filePath, findings);
    }
  }

  checkSecurityPatterns(toolName, toolInput, filePath, findings);
  checkStubPatterns(toolName, toolInput, filePath, findings);

  if (isUiMarkupFile(filePath, ext)) {
    checkUiSlopPatterns(toolName, toolInput, filePath, ext, findings, root);
  } else if (isCodeOrDocFile(filePath, ext)) {
    checkProseAndCommentPatterns(toolName, toolInput, filePath, ext, findings);
  }

  checkUniversalLinter(filePath, ext, findings, root);

  checkTestTampering(toolName, toolInput, filePath, findings);

  logHook('ProcessSingleEdit', 'tool=' + toolName + ', file=' + filePath + ', findings=' + findings.length);

  if (findings.length === 0) return;

  const nudge = '[ASC enforcement] ' + findings.join(' ') + ' Review the decision ladder before continuing.';
  emitFn(nudge);
}

function emitClaude(nudge) {
  try {
    const isCopilot = Boolean(process.env.COPILOT_PLUGIN_DATA);
    let output = {
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: nudge,
      },
    };
    if (isCopilot) {
      output = { additionalContext: nudge };
    }
    process.stdout.write(JSON.stringify(output) + '\n');
  } catch (_) { }
}

var NON_DEP_METADATA_KEYS = new Set(['version', 'node', 'npm', 'pnpm', 'yarn', 'bun', 'engines']);

function extractDepsFromManifestJson(raw) {
  try {
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    var sections = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
    var hasDepSection = sections.some(function (s) { return parsed[s] && typeof parsed[s] === 'object'; });
    if (!hasDepSection) {
      return (parsed.name || parsed.version || parsed.scripts) ? [] : null;
    }
    var out = [];
    sections.forEach(function (s) {
      if (parsed[s] && typeof parsed[s] === 'object') {
        Object.keys(parsed[s]).forEach(function (k) { out.push(k); });
      }
    });
    return out;
  } catch (_) {
    return null;
  }
}

function checkDependencyAddition(toolName, toolInput, findings) {
  var target = toolName === 'Edit' ? (toolInput.new_string || '') : (toolInput.content || '');
  var baseline = toolName === 'Edit' ? (toolInput.old_string || '') : '';

  var depPattern = /"([^"]+)"\s*:\s*"[~^>=<*]?\d/g;
  var newDeps = extractDepsFromManifestJson(target);
  if (newDeps === null) newDeps = extractDeps(target, depPattern);
  var oldDeps = baseline ? extractDepsFromManifestJson(baseline) : [];
  if (oldDeps === null) oldDeps = extractDeps(baseline, depPattern);

  var added = newDeps.filter(function (d) { return oldDeps.indexOf(d) === -1; });
  if (added.length === 0) return;

  var stdlibDupes = added.filter(function (d) { return STDLIB_DUPLICATES.has(d); });
  var reviewDupes = added.filter(function (d) { return REVIEW_DUPLICATES.has(d); });
  if (stdlibDupes.length > 0) {
    findings.push(
      'Dependency ' + stdlibDupes.join(', ') + ' duplicates stdlib/platform features. '
      + 'Ladder step 3: use the standard library instead.'
    );
  }
  if (reviewDupes.length > 0) {
    findings.push(
      'Dependency ' + reviewDupes.join(', ') + ' may duplicate stdlib/native features (context-dependent). '
      + 'Ladder step 3: confirm the package-specific need, or use the native equivalent.'
    );
  }
  if (stdlibDupes.length === 0 && reviewDupes.length === 0) {
    findings.push(
      'New dependency added: ' + added.join(', ') + '. '
      + 'Ladder step 3-4: stdlib or already-installed alternative?'
    );
  }
}

function extractDeps(text, pattern) {
  var matches = [];
  var match;
  while ((match = pattern.exec(text)) !== null) {
    if (!NON_DEP_METADATA_KEYS.has(match[1])) {
      matches.push(match[1]);
    }
  }
  return matches;
}

function checkLocDelta(toolInput, filePath, findings) {
  var newLines = (toolInput.new_string || toolInput.ReplacementContent || '').split('\n').length;
  var oldLines = (toolInput.old_string || toolInput.TargetContent || '').split('\n').length;
  var delta = newLines - oldLines;
  if (delta > LOC_DELTA_THRESHOLD) {
    findings.push(
      'Edit added ' + delta + ' net lines to ' + path.basename(filePath) + '. '
      + 'Ladder step 5: can this be one straightforward function?'
    );
  }
}

function checkNewFileSize(toolInput, filePath, findings) {
  var lines = (toolInput.content || toolInput.CodeContent || '').split('\n').length;
  if (lines > NEW_FILE_LINE_THRESHOLD) {
    // Step 1-2 coverage ("does this already exist?") moved to dedup-gate.js
    // which provides concrete file-name + overlap-percentage feedback.
    findings.push(
      'New file ' + path.basename(filePath) + ' created with ' + lines + ' lines. '
      + 'Ladder step 5: can this be one straightforward function?'
    );
  }
}

function logPatternCheck(checkType, patternId, isMatch) {
  try {
    var result = isMatch ? 'match' : 'no-match';
    process.stderr.write('[pattern-check] ' + patternId + ': ' + result + '\n');
  } catch (_) { }
}

function checkSecurityPatterns(toolName, toolInput, filePath, findings) {
  if (isTestOrCatalogFixture(filePath)) return;
  var target = toolName === 'Edit' ? (toolInput.new_string || toolInput.ReplacementContent || '') : (toolInput.content || toolInput.CodeContent || '');
  if (!target) return;

  var ext = path.extname(filePath).slice(1);

  if (SECURITY_PATTERNS.patterns) {
    SECURITY_PATTERNS.patterns.forEach(function (p) {
      try {
        // Language-aware filtering: skip patterns that don't apply to this file type
        var langs = p.languages || [];
        var isUniversal = langs.length === 0 || langs.indexOf('universal') !== -1;
        if (!isUniversal && langs.indexOf(ext) === -1) return;

        var regex = new RegExp(p.regex, 'ig');
        var isMatch = regex.test(target);
        logPatternCheck('security', p.id || 'sec-pattern', isMatch);
        if (isMatch) {
          findings.push('[ASC Security] ' + p.message);
        }
      } catch (_) { }
    });
  }

  var basename = path.basename(filePath);
  if (SECURITY_PATTERNS.fileSpecific && SECURITY_PATTERNS.fileSpecific[basename]) {
    var spec = SECURITY_PATTERNS.fileSpecific[basename];
    try {
      var regex = new RegExp(spec.require, 'g');
      if (target.trim().length > 0) {
        var isMatch = !regex.test(target);
        logPatternCheck('security', spec.id || 'sec-file-specific', isMatch);
        if (isMatch) {
          findings.push('[ASC Security] ' + spec.message);
        }
      }
    } catch (_) { }
  }
}

function isUiMarkupFile(filePath, ext) {
  return ext === 'html' || ext === 'css' || ext === 'jsx' || ext === 'tsx' || ext === 'vue' || ext === 'svelte' || ext === 'razor' || ext === 'cshtml' || filePath.toLowerCase().endsWith('.blade.php');
}

function isTestOrCatalogFixture(filePath) {
  return /(?:\.test\.|\.spec\.|_test\.|__tests__[\/\\]|tests?[\/\\])/i.test(filePath) ||
    /(?:^|[\/\\])(?:known-.*-patterns\.json|skills[\/\\]|rules[\/\\]|eval[\/\\]|benchmarks[\/\\]harness[\/\\])/i.test(filePath);
}

function isHistoricalDocFile(filePath) {
  const base = path.basename(filePath).toUpperCase();
  return base === 'CHANGELOG.MD' || base === 'HISTORY.MD' || base === 'RELEASES.MD';
}

function isCodeOrDocFile(filePath, ext) {
  return !isTestOrCatalogFixture(filePath) && !isHistoricalDocFile(filePath) && (SOURCE_EXTENSIONS.has(ext) || ext === 'md');
}

function shouldApplyPatternToFile(patternId, ext) {
  if (!patternId) return true;
  if (patternId.startsWith('code-ts-')) {
    return ext === 'ts' || ext === 'tsx';
  }
  if (patternId === 'code-silent-catch' || patternId === 'code-leftover-debugger') {
    return SOURCE_EXTENSIONS.has(ext) || ext === 'vue' || ext === 'svelte';
  }
  return true;
}

function readInspectTarget(filePath, fallbackSnippet) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      var st = fs.statSync(filePath);
      if (st.isFile() && st.size <= 262144) {
        return fs.readFileSync(filePath, 'utf8');
      }
    }
  } catch (_) {}
  return fallbackSnippet || '';
}

function checkProseAndCommentPatterns(toolName, toolInput, filePath, ext, findings) {
  var snippet = toolName === 'Edit' ? (toolInput.new_string || toolInput.ReplacementContent || '') : (toolInput.content || toolInput.CodeContent || '');
  // On Edit, scan only the newly written snippet so legacy prose lines never trigger false positives.
  var target = (toolName === 'Edit' && snippet) ? snippet : readInspectTarget(filePath, snippet);
  if (!target || !UI_SLOP_PATTERNS.patterns) return;

  UI_SLOP_PATTERNS.patterns.forEach(function (p) {
    if (!p.id || (!p.id.startsWith('code-') && !p.id.startsWith('copy-'))) return;
    if (!shouldApplyPatternToFile(p.id, ext)) return;
    try {
      var regex = new RegExp(p.regex, 'ig');
      var isMatch = regex.test(target);
      logPatternCheck('prose-comment', p.id, isMatch);
      if (isMatch) {
        findings.push('[ASC Language/Comment Note] ' + p.message);
      }
    } catch (_) { }
  });
}

function checkLayoutShellCollision(filePath, target, findings, workspaceRoot) {
  var base = path.basename(filePath);
  if (/^(?:_?layout|applayout|mainlayout|rootlayout|\+layout)\./i.test(base)) return;
  if (!workspaceRoot) return;

  var shells = findLayoutShells(workspaceRoot);
  if (shells.length === 0) return;

  var navRe = /<nav\b([^>]*)>/gi;
  var semanticNavRe = /(?:aria-label|aria-labelledby)\s*=\s*["'][^"']*(?:breadcrumb|pagination|pager|tabs?|steps?|halaman|paginasi|jejak)[^"']*["']|data-slot\s*=\s*["'](?:breadcrumb|pagination|tabs)["']/i;
  var hasOuterNav = false;
  var navMatch;
  while ((navMatch = navRe.exec(target)) !== null) {
    if (!semanticNavRe.test(navMatch[1] || '')) {
      hasOuterNav = true;
      break;
    }
  }

  if (hasOuterNav || /<header\b[^>]*role=["']banner/i.test(target)) {
    findings.push(
      '[ASC Shell Collision Alert] ' + base + ' renders outer <nav> or banner <header> even though layout shell ('
      + shells[0] + ') already exists. Remove outer chrome from page components (skills/asc-ui/references/data-to-structure.md).'
    );
  }
}

function checkUiSlopPatterns(toolName, toolInput, filePath, ext, findings, workspaceRoot) {
  var snippet = toolName === 'Edit' ? (toolInput.new_string || toolInput.ReplacementContent || '') : (toolInput.content || toolInput.CodeContent || '');
  var fullTarget = readInspectTarget(filePath, snippet);
  if (!fullTarget) return;
  var regexTarget = (toolName === 'Edit' && snippet) ? snippet : fullTarget;
  var fileExt = (ext || path.extname(filePath).slice(1)).toLowerCase();

  var uiConfig = resolveProjectProfile(workspaceRoot).ui || {};

  if (UI_SLOP_PATTERNS.patterns) {
    UI_SLOP_PATTERNS.patterns.forEach(function (p) {
      if (uiConfig.aestheticSlopChecks === false && p.category === 'aesthetic') return;
      if (!shouldApplyPatternToFile(p.id, fileExt)) return;
      try {
        var regex = new RegExp(p.regex, 'ig');
        var isMatch = regex.test(regexTarget);
        logPatternCheck('ui-slop', p.id || 'ui-pattern', isMatch);
        if (isMatch) {
          findings.push('[ASC UI Note] ' + p.message);
        }
      } catch (_) { }
    });
  }

  checkLayoutShellCollision(filePath, fullTarget, findings, workspaceRoot);

  var cardGridsCount = 0;
  // Token-aware JSX/HTML tag scanner
  var tagRegex = /<(?:section|div|article)\b([^>]*?)>/gis;
  var tagMatch;
  while ((tagMatch = tagRegex.exec(fullTarget)) !== null) {
    var attrBlock = tagMatch[1] || '';
    var classMatch = attrBlock.match(/(?:className|class)\s*=\s*(?:["']([^"']*)["']|{`([^`]*)`}|{cn\(([^)]*)\)}|{clsx\(([^)]*)\)})/is);
    if (!classMatch) continue;

    var classStr = (classMatch[1] || classMatch[2] || classMatch[3] || classMatch[4] || '').toLowerCase();
    var hasGrid = /\b(?:grid|grid-cols-\d+)\b/.test(classStr);
    var hasCard = /\brounded-(?:xl|2xl|3xl|lg)\b/.test(classStr) && /\bborder\b/.test(classStr);

    if (hasGrid && hasCard) {
      cardGridsCount++;
    } else if (hasGrid) {
      var childSlice = fullTarget.slice(tagMatch.index, tagMatch.index + 500);
      if (/\brounded-(?:xl|2xl|3xl|lg)\b[\s\S]{0,120}?\bborder\b/i.test(childSlice)) {
        cardGridsCount++;
      }
    }
  }

  // Fallback to legacy regex if tag regex didn't catch
  if (cardGridsCount === 0) {
    var cardGridRe = /<(?:section|div)[^>]*\bgrid\b[\s\S]{0,260}?rounded-(?:xl|2xl)[^>]*\bborder\b/ig;
    var legacyMatches = fullTarget.match(cardGridRe) || [];
    cardGridsCount = legacyMatches.length;
  }

  var hasSemanticTableOrList = /<(?:table|ol|thead|tbody)[\s>]|\bdivide-y\b/i.test(fullTarget);
  if (cardGridsCount >= 2 && !hasSemanticTableOrList) {
    findings.push(
      '[ASC Card Soup Alert] ' + cardGridsCount + ' bordered card-grid sections detected in ' + path.basename(filePath)
      + ' with zero semantic <table> or <ol> containers. Convert sequential steps to <ol> steppers, criteria/records to <table>, and rosters to divide-y lists (skills/asc-ui/references/data-to-structure.md).'
    );
  }

  var base = path.basename(filePath);
  if (fileExt !== 'css') {
    var neutralMatches = fullTarget.match(/\b(?:bg|text|border)-(slate|gray|zinc|neutral|stone)-\d{2,3}\b/g) || [];
    var neutralFamilies = new Set(neutralMatches.map(function (tok) {
      return tok.split('-')[1];
    }));
    if (neutralFamilies.size >= 2) {
      findings.push(
        '[ASC UI Note] warning: mixed neutral Tailwind families (' + Array.from(neutralFamilies).join(', ')
        + ') detected in ' + base + '. Standardize on one neutral family or semantic tokens.'
      );
    }

    if (/<table\b/i.test(fullTarget) && !/overflow-x-(?:auto|scroll)|overflow-auto/i.test(fullTarget)) {
      findings.push(
        '[ASC UI Note] note: <table> in ' + base + ' lacks an overflow-x-auto wrapper for narrow mobile viewports.'
      );
    }
  }

  var isLayout = /^(?:_?layout|applayout|mainlayout|rootlayout|\+layout)\./i.test(base);
  if (fileExt !== 'css' && !isLayout && typeof auditPageSource === 'function') {
    try {
      var copyAudit = auditPageSource(fullTarget);
      if (copyAudit && copyAudit.totalViolations > 0) {
        var sample = copyAudit.violations.slice(0, 3).map(function (v) {
          return '[' + v.type + '] ' + v.detail;
        }).join(' ');
        findings.push('[ASC Page Copy Audit] ' + sample);
      }
    } catch (_) {}
  }
}

function checkStubPatterns(toolName, toolInput, filePath, findings) {
  if (isTestOrCatalogFixture(filePath)) return;
  var target = toolName === 'Edit' ? (toolInput.new_string || toolInput.ReplacementContent || '') : (toolInput.content || toolInput.CodeContent || '');
  if (!target) return;

  var ext = path.extname(filePath).slice(1);
  if (STUB_PATTERNS.patterns) {
    STUB_PATTERNS.patterns.forEach(function (p) {
      try {
        var langs = p.languages || [];
        var isUniversal = langs.length === 0 || langs.indexOf('universal') !== -1;
        if (!isUniversal && langs.indexOf(ext) === -1) return;

        var regex = new RegExp(p.regex, 'im');
        var isMatch = regex.test(target);
        logPatternCheck('stub', p.id || 'stub-pattern', isMatch);
        if (isMatch) {
          findings.push('[ASC Stub/Fake-Done Alert] ' + p.message);
        }
      } catch (_) { }
    });
  }
}

function checkUniversalLinter(filePath, ext, findings, workspaceRoot) {
  var execFileSync = require('child_process').execFileSync;
  var cwd = workspaceRoot || process.cwd();

  if (ext === 'js' || ext === 'ts' || ext === 'jsx' || ext === 'tsx' || ext === 'mjs' || ext === 'cjs') {
    try {
      var hasBiome = fs.existsSync(path.join(cwd, 'biome.json')) || fs.existsSync(path.join(cwd, 'biome.jsonc'));
      if (hasBiome) {
        var biomeBin = path.join(cwd, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');
        if (fs.existsSync(biomeBin)) {
          execFileSync(process.execPath, [biomeBin, 'lint', filePath], { cwd: cwd, stdio: 'pipe', timeout: 3000 });
        }
        return;
      }
      var hasEslint = fs.existsSync(path.join(cwd, '.eslintrc.json')) ||
        fs.existsSync(path.join(cwd, '.eslintrc.js')) ||
        fs.existsSync(path.join(cwd, 'eslint.config.js')) ||
        fs.existsSync(path.join(cwd, 'eslint.config.mjs')) ||
        (fs.existsSync(path.join(cwd, 'package.json')) && fs.readFileSync(path.join(cwd, 'package.json'), 'utf8').includes('eslintConfig'));

      if (hasEslint) {
        var eslintBin = path.join(cwd, 'node_modules', 'eslint', 'bin', 'eslint.js');
        if (fs.existsSync(eslintBin)) {
          execFileSync(process.execPath, [eslintBin, filePath, '--format', 'json'], { cwd: cwd, stdio: 'pipe', timeout: 4000 });
        }
      }
    } catch (error) {
      if (error.stdout) {
        try {
          var out = JSON.parse(error.stdout.toString());
          if (Array.isArray(out) && out.length > 0 && out[0].messages && out[0].messages.length > 0) {
            var firstErr = out[0].messages[0];
            findings.push('[ASC Linter] ' + firstErr.message + ' at line ' + firstErr.line + '.');
          }
        } catch (_) {
          var msg = error.stdout.toString().split('\n')[0];
          if (msg) findings.push('[ASC Linter] ' + msg);
        }
      }
    }
  } else if (ext === 'py') {
    try {
      if (fs.existsSync(path.join(cwd, 'pyproject.toml')) || fs.existsSync(path.join(cwd, 'ruff.toml'))) {
        execFileSync('ruff', ['check', '--quiet', filePath], { cwd: cwd, stdio: 'pipe', timeout: 3000 });
      }
    } catch (error) {
      if (error.stdout) {
        var first = error.stdout.toString().split('\n')[0];
        if (first) findings.push('[ASC Python Linter] ' + first);
      }
    }
  } else if (ext === 'go') {
    try {
      if (fs.existsSync(path.join(cwd, 'go.mod'))) {
        execFileSync('go', ['vet', filePath], { cwd: cwd, stdio: 'pipe', timeout: 4000 });
      }
    } catch (error) {
      if (error.stderr) {
        var first = error.stderr.toString().split('\n')[0];
        if (first) findings.push('[ASC Go Vet] ' + first);
      }
    }
  } else if (ext === 'rs') {
    try {
      if (fs.existsSync(path.join(cwd, 'Cargo.toml'))) {
        execFileSync('cargo', ['clippy', '--quiet', '--message-format=short'], { cwd: cwd, stdio: 'pipe', timeout: 5000 });
      }
    } catch (error) {
      if (error.stderr) {
        var first = error.stderr.toString().split('\n')[0];
        if (first) findings.push('[ASC Clippy] ' + first);
      }
    }
  }
}

function countMatches(str, re) {
  var m = str.match(re);
  return m ? m.length : 0;
}

function checkTestTampering(toolName, toolInput, filePath, findings) {
  var isTest = /(?:\.test\.|\.spec\.|_test\.|__tests__[\/\\]|tests?[\/\\]).*\.(?:js|ts|jsx|tsx|mjs|cjs|py|go|rs|rb|cs|java)$/i.test(filePath);
  if (!isTest) return;
  var isEdit = toolName === 'Edit' || toolName === 'edit_file' || toolName === 'replace_file_content' || toolName === 'multi_replace_file_content';
  if (!isEdit) return;

  var oldStr = toolInput.old_string || toolInput.TargetContent || '';
  var newStr = toolInput.new_string || toolInput.ReplacementContent || '';
  if (!oldStr || !newStr) return;

  var skipRe = /(?:it|test|describe|context)\.skip\s*\(|\bx(?:it|test|describe)\s*\(|@pytest\.mark\.skip|\bt\.Skip\s*\(/g;
  var assertRe = /\b(?:assert(?:\.\w+)?|expect|pytest\.raises|t\.(?:Error|Fatal)\w*)\s*\(/g;
  var testBlockRe = /\b(?:it|test|def test_|func Test)\b/g;
  var strictAssertRe = /\b(?:strictEqual|deepStrictEqual|equal|toBe|toEqual|toStrictEqual)\s*\(/g;
  var looseAssertRe = /\b(?:toBeDefined|toBeTruthy|assert\.ok)\s*\(/g;

  var skipAdded = countMatches(newStr, skipRe) > countMatches(oldStr, skipRe);
  var assertsDropped = countMatches(newStr, assertRe) < countMatches(oldStr, assertRe)
    && countMatches(newStr, testBlockRe) >= countMatches(oldStr, testBlockRe);
  var weakenedAssertions = countMatches(newStr, strictAssertRe) < countMatches(oldStr, strictAssertRe)
    && countMatches(newStr, looseAssertRe) > countMatches(oldStr, looseAssertRe);

  if (skipAdded || assertsDropped || weakenedAssertions) {
    findings.push(
      '[ASC Test Integrity Alert] Test file modified (' + path.basename(filePath)
      + ') with added skips or weakened/removed assertions. Fix the underlying logic instead of weakening test assertions.'
    );
  }
}



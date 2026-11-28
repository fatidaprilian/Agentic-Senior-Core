#!/usr/bin/env node
// Agentic Senior Core — PostToolUse duplicate-code detection hook
// Fires after Edit/Write on qualifying source files. Runs a scoped jscpd scan
// to detect near-duplicate code blocks. Advisory by default; configurable to block.
// Supports Claude Code, Codex CLI, GitHub Copilot CLI, and Antigravity IDE.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const {
  SOURCE_EXTENSIONS,
  LOC_DELTA_THRESHOLD,
  NEW_FILE_LINE_THRESHOLD,
} = require('./constants.cjs');
const {
  getProjectConfigDir,
  isAntigravityPayload,
  isClaudeCodeContext,
  resolveWorkspaceRoot,
  normalizeEditToolCall,
  makeSystemMessageStep,
} = require('./path-util.cjs');
const { resolveProjectProfile } = require('./project-profile.cjs');

const JSCPD_TIMEOUT_MS = 10000;
const UI_EXTENSIONS = new Set(['tsx', 'jsx', 'vue', 'svelte', 'html', 'css', 'razor', 'cshtml', 'php']);

// Recognized source root directories — scan scope walks up to the first match
const SOURCE_ROOTS = ['src', 'lib', 'app'];

// Framework-conventional filenames that MUST be identical across directories by design.
// Matches where both files share one of these basenames in different dirs are not duplication.
const FRAMEWORK_CONVENTIONAL_BASENAMES = new Set([
  // Next.js App Router
  'page.tsx', 'page.jsx', 'page.ts', 'page.js',
  'layout.tsx', 'layout.jsx', 'layout.ts', 'layout.js',
  'loading.tsx', 'loading.jsx', 'loading.ts', 'loading.js',
  'error.tsx', 'error.jsx', 'error.ts', 'error.js',
  'not-found.tsx', 'not-found.jsx', 'not-found.ts', 'not-found.js',
  'template.tsx', 'template.jsx', 'template.ts', 'template.js',
  'route.tsx', 'route.ts', 'route.js',
  'default.tsx', 'default.jsx', 'default.ts', 'default.js',
  // Remix
  'root.tsx', 'root.jsx', 'root.ts', 'root.js',
  'entry.server.tsx', 'entry.server.ts', 'entry.client.tsx', 'entry.client.ts',
  // Expo Router
  '_layout.tsx', '_layout.jsx', '_layout.ts', '_layout.js',
  // Nuxt
  'index.vue', 'app.vue',
  // SvelteKit
  '+page.svelte', '+layout.svelte', '+page.server.ts', '+page.server.js',
  '+error.svelte', '+layout.server.ts', '+layout.server.js',
  // Common convention / barrel files
  'index.ts', 'index.js', 'index.tsx', 'index.jsx',
  'types.ts', 'types.d.ts',
  // Config files (declarative, structurally similar across projects)
  'tailwind.config.ts', 'tailwind.config.js', 'tailwind.config.mjs',
  'postcss.config.js', 'postcss.config.mjs', 'postcss.config.cjs',
  'next.config.ts', 'next.config.js', 'next.config.mjs',
  'vite.config.ts', 'vite.config.js', 'vite.config.mjs',
  'tsconfig.json', 'jest.config.ts', 'jest.config.js', 'vitest.config.ts',
]);

// Suffix patterns for frameworks that mandate a naming convention (e.g. Angular).
// Files matching the same suffix in different dirs are structural, not copy-paste.
const FRAMEWORK_CONVENTIONAL_SUFFIXES = [
  // Angular (*.component.ts, *.module.ts, *.service.ts, *.pipe.ts, *.directive.ts)
  '.component.ts', '.component.js', '.module.ts', '.service.ts',
  '.pipe.ts', '.directive.ts', '.guard.ts', '.resolver.ts',
  // Storybook
  '.stories.tsx', '.stories.jsx', '.stories.ts', '.stories.js',
  // Test / spec (structurally similar boilerplate across suites)
  '.spec.ts', '.spec.tsx', '.spec.js', '.spec.jsx',
  '.test.ts', '.test.tsx', '.test.js', '.test.jsx',
];

function hasConventionalSuffix(basename) {
  for (var i = 0; i < FRAMEWORK_CONVENTIONAL_SUFFIXES.length; i++) {
    if (basename.endsWith(FRAMEWORK_CONVENTIONAL_SUFFIXES[i])) return true;
  }
  return false;
}

function isFrameworkConventional(basename) {
  return FRAMEWORK_CONVENTIONAL_BASENAMES.has(basename) || hasConventionalSuffix(basename);
}

let handled = false;
let inputBuffer = '';

function handleDedupPayload(data) {
  if (handled) return;
  handled = true;

  const isAntigravity = isAntigravityPayload(data);
  if (isAntigravity && data && data.stepIdx !== undefined) {
    // Antigravity PostToolUse strictly expects {} on stdout
    process.stdout.write('{}\n');
    process.exit(0);
    return;
  }

  if (isAntigravity && data && data.transcriptPath) {
    handleAntigravityPostInvocationDedup(data);
    return;
  }

  const workspaceRoot = resolveWorkspaceRoot(data);
  let rawTool = '';
  let rawArgs = {};

  if (data && data.toolCall) {
    rawTool = data.toolCall.name || '';
    rawArgs = data.toolCall.args || {};
  } else if (data) {
    rawTool = data.tool_name || data.toolName || '';
    rawArgs = data.tool_input || data.toolInput || {};
  }

  const norm = normalizeEditToolCall(rawTool, rawArgs);
  if (!norm || !norm.filePath) {
    if (isAntigravity) process.stdout.write('{}\n');
    process.exit(0);
    return;
  }

  const resolvedFile = path.isAbsolute(norm.filePath)
    ? norm.filePath
    : path.resolve(workspaceRoot, norm.filePath);
  const ext = path.extname(resolvedFile).slice(1);
  if (!SOURCE_EXTENSIONS.has(ext)) {
    if (isAntigravity) process.stdout.write('{}\n');
    process.exit(0);
    return;
  }

  const config = loadDedupConfig(workspaceRoot);
  const mappedInput = norm.canonicalTool === 'Edit'
    ? { new_string: norm.newContent, old_string: norm.oldContent }
    : { content: norm.newContent };

  if (!isQualifyingEdit(norm.canonicalTool, mappedInput, config)) {
    if (isAntigravity) process.stdout.write('{}\n');
    process.exit(0);
    return;
  }

  if (hasValidInlineIgnore(resolvedFile)) {
    if (isAntigravity) process.stdout.write('{}\n');
    process.exit(0);
    return;
  }

  const scanDir = resolveScanDir(resolvedFile, config, workspaceRoot);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-dedup-'));
  const minTokens = config.minTokens || 30;
  const report = runJscpdScan(scanDir, minTokens, config.ignoreDirs, tmpDir, workspaceRoot);
  if (!report) {
    cleanup(tmpDir);
    if (isAntigravity) process.stdout.write('{}\n');
    process.exit(0);
    return;
  }

  const finding = checkForDuplicates(report, resolvedFile, config, scanDir, workspaceRoot);
  if (!finding) {
    cleanup(tmpDir);
    if (isAntigravity) process.stdout.write('{}\n');
    process.exit(0);
    return;
  }

  const nudge = '[ASC Dedup] ' + path.basename(resolvedFile) + ' looks similar to '
    + finding.matchedFile + ' (' + finding.percent + '% overlap, '
    + finding.lines + ' lines). Ladder step 2: does the codebase already have this? '
    + 'Reuse it, or confirm this is intentional.';

  const isClaude = isClaudeCodeContext(data);

  cleanup(tmpDir);
  if (config.mode === 'block') {
    emitDeny(nudge, isAntigravity, isClaude);
  } else {
    emitAdvisory(nudge, isAntigravity);
  }
  process.exit(0);
}

if (process.stdin.isTTY) {
  process.exit(0);
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  inputBuffer += chunk;
  try {
    const data = JSON.parse(inputBuffer);
    handleDedupPayload(data);
  } catch (_) {
    // incomplete json, wait for more chunks
  }
});

process.stdin.on('end', () => {
  if (handled) return;
  if (!inputBuffer.trim()) {
    process.exit(0);
    return;
  }
  try {
    handleDedupPayload(JSON.parse(inputBuffer));
  } catch (_) {
    process.exit(0);
  }
});

function isQualifyingEdit(toolName, toolInput, config, ext) {
  var isWrite = ['Write', 'write_to_file', 'write_file'].indexOf(toolName) !== -1;
  var isEdit = ['Edit', 'edit_file', 'replace_file_content', 'multi_replace_file_content'].indexOf(toolName) !== -1;
  var isUi = ext ? UI_EXTENSIONS.has(ext) : false;

  var newFileThreshold = (config && typeof config.NEW_FILE_LINE_THRESHOLD === 'number')
    ? config.NEW_FILE_LINE_THRESHOLD
    : (isUi ? 15 : NEW_FILE_LINE_THRESHOLD);
  var locDeltaThreshold = (config && typeof config.LOC_DELTA_THRESHOLD === 'number')
    ? config.LOC_DELTA_THRESHOLD
    : (isUi ? 12 : LOC_DELTA_THRESHOLD);

  if (isWrite) {
    var content = toolInput.content || toolInput.CodeContent || '';
    return content.split('\n').length > newFileThreshold;
  }
  if (isEdit) {
    var newStr = toolInput.new_string || toolInput.ReplacementContent || toolInput.content || '';
    var oldStr = toolInput.old_string || toolInput.TargetContent || '';
    var delta = newStr.split('\n').length - oldStr.split('\n').length;
    return delta > locDeltaThreshold || (isUi && newStr.split('\n').length >= 15);
  }
  return false;
}

function handleAntigravityPostInvocationDedup(data) {
  try {
    var workspaceRoot = resolveWorkspaceRoot(data);
    if (!data.transcriptPath || !fs.existsSync(data.transcriptPath)) {
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }

    var config = loadDedupConfig(workspaceRoot);
    var minStep = typeof data.initialNumSteps === 'number' ? data.initialNumSteps : 0;
    var lines = fs.readFileSync(data.transcriptPath, 'utf8').split('\n').filter(Boolean);
    var candidatesByFile = Object.create(null);

    for (var i = 0; i < lines.length; i++) {
      var step;
      try { step = JSON.parse(lines[i]); } catch (_) { continue; }
      if (!step || step.step_index < minStep || step.type !== 'PLANNER_RESPONSE' || !Array.isArray(step.tool_calls)) continue;

      for (var j = 0; j < step.tool_calls.length; j++) {
        var tc = step.tool_calls[j];
        if (!tc || (tc.args && (tc.args.ArtifactMetadata || tc.args.IsArtifact))) continue;
        var norm = normalizeEditToolCall(tc.name, tc.args);
        if (!norm || !norm.filePath) continue;

        var resolvedFile = path.isAbsolute(norm.filePath)
          ? norm.filePath
          : path.resolve(workspaceRoot, norm.filePath);
        var ext = path.extname(resolvedFile).slice(1).toLowerCase();
        if (!SOURCE_EXTENSIONS.has(ext) && !UI_EXTENSIONS.has(ext)) continue;

        var mappedInput = norm.canonicalTool === 'Edit'
          ? { new_string: norm.newContent, old_string: norm.oldContent }
          : { content: norm.newContent };
        if (!isQualifyingEdit(norm.canonicalTool, mappedInput, config, ext)) continue;
        if (hasValidInlineIgnore(resolvedFile)) continue;

        candidatesByFile[resolvedFile] = { resolvedFile: resolvedFile, ext: ext };
      }
    }

    var files = Object.keys(candidatesByFile);
    if (files.length === 0) {
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }

    var reportsByScanDir = Object.create(null);
    var findings = [];
    var shouldBlock = false;
    var minTokens = config.minTokens || 30;
    var isTeamGuest = resolveProjectProfile(workspaceRoot).profile === 'team-guest';

    for (var k = 0; k < files.length; k++) {
      var entry = candidatesByFile[files[k]];
      var scanDir = resolveScanDir(entry.resolvedFile, config, workspaceRoot);
      if (!(scanDir in reportsByScanDir)) {
        var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-dedup-'));
        reportsByScanDir[scanDir] = runJscpdScan(scanDir, minTokens, config.ignoreDirs, tmpDir, workspaceRoot);
        cleanup(tmpDir);
      }
      var report = reportsByScanDir[scanDir];
      if (!report) continue;

      var dup = checkForDuplicates(report, entry.resolvedFile, config, scanDir, workspaceRoot);
      if (!dup) continue;

      findings.push(
        '[ASC Dedup] ' + path.basename(entry.resolvedFile) + ' looks similar to '
        + dup.matchedFile + ' (' + dup.percent + '% overlap, ' + dup.lines + ' lines). '
        + 'Ladder step 2: reuse existing modules/components or consolidate instead of duplicating.'
      );
      if (config.mode === 'block' || config.uiMode === 'block' || (!isTeamGuest && config.uiMode !== 'advisory' && UI_EXTENSIONS.has(entry.ext))) {
        shouldBlock = true;
      }
    }

    if (findings.length === 0) {
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }

    var invNum = typeof data.invocationNum === 'number' ? data.invocationNum : 0;
    var out = { injectSteps: findings.map(function (msg) { return makeSystemMessageStep(msg, 'asc-dedup'); }) };
    if (shouldBlock && invNum < 5) {
      out.terminationBehavior = 'force_continue';
    }
    process.stdout.write(JSON.stringify(out) + '\n');
  } catch (_) {
    process.stdout.write('{}\n');
  }
  process.exit(0);
}

function resolveScanDir(filePath, config, workspaceRoot) {
  var cwd = workspaceRoot || process.cwd();

  // User override takes priority
  if (config.scanRoot) {
    var override = path.resolve(cwd, config.scanRoot);
    if (fs.existsSync(override)) return override;
  }

  // Walk up from the file's directory to find a recognized source root
  var dir = path.dirname(path.resolve(filePath));
  while (dir.length >= cwd.length) {
    var basename = path.basename(dir);
    if (SOURCE_ROOTS.indexOf(basename) !== -1) return dir;
    var parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  // Fallback: project root
  return cwd;
}

function loadDedupConfig(workspaceRoot) {
  var root = workspaceRoot || process.cwd();
  var candidates = [
    path.join(getProjectConfigDir(root), 'dedup-config.json'),
    path.join(root, '.asc', 'dedup-config.json'),
    path.join(root, '.agents', 'dedup-config.json'),
  ];
  for (var i = 0; i < candidates.length; i++) {
    try {
      if (fs.existsSync(candidates[i])) {
        return JSON.parse(fs.readFileSync(candidates[i], 'utf8'));
      }
    } catch (_) {}
  }
  return {
    mode: 'advisory',
    minTokens: 30,
    ignoreDirs: [
      'tests', 'test', '__tests__', 'migrations', 'generated', 'node_modules',
      'dist', 'build', '.next', '.nuxt', '.expo', 'coverage', '.storybook',
      'prisma/migrations', 'android', 'ios',
    ],
  };
}

function resolveJscpdBinFromPkg(pkgDir) {
  try {
    var pkgJsonPath = path.join(pkgDir, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      var pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      var binRel = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin && pkg.bin.jscpd);
      if (binRel) {
        var binAbs = path.resolve(pkgDir, binRel);
        if (fs.existsSync(binAbs)) return binAbs;
      }
    }
    var legacyBin = path.join(pkgDir, 'bin', 'jscpd');
    if (fs.existsSync(legacyBin)) return legacyBin;
  } catch (_) { /* unreadable package manifest falls back */ }
  return null;
}

function findFastJscpdEntry(workspaceRoot) {
  var dir = path.resolve(workspaceRoot || process.cwd());
  while (true) {
    var localBin = resolveJscpdBinFromPkg(path.join(dir, 'node_modules', 'jscpd'));
    if (localBin) return localBin;
    var parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  var cacheRoots = [
    process.env.npm_config_cache || '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'npm-cache') : '',
    path.join(os.homedir(), '.npm'),
  ];
  var bestEntry = null;
  var bestMtime = -1;
  for (var i = 0; i < cacheRoots.length; i++) {
    if (!cacheRoots[i]) continue;
    var npxDir = path.join(cacheRoots[i], '_npx');
    try {
      if (!fs.existsSync(npxDir)) continue;
      var subdirs = fs.readdirSync(npxDir);
      for (var j = 0; j < subdirs.length; j++) {
        var pkgDir = path.join(npxDir, subdirs[j], 'node_modules', 'jscpd');
        var binPath = resolveJscpdBinFromPkg(pkgDir);
        if (!binPath) continue;
        var mtime = fs.statSync(binPath).mtimeMs || 0;
        if (mtime > bestMtime) {
          bestMtime = mtime;
          bestEntry = binPath;
        }
      }
    } catch (_) { /* unreadable cache entry skipped */ }
  }
  return bestEntry;
}

function findNpxCliScript() {
  var candidates = [
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js'),
    path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js'),
  ];
  for (var i = 0; i < candidates.length; i++) {
    if (fs.existsSync(candidates[i])) return candidates[i];
  }
  return null;
}

// Parameterized execution without shell string interpolation.
function runJscpdScan(scanDir, minTokens, ignoreDirs, tmpDir, workspaceRoot) {
  var cwd = workspaceRoot || process.cwd();
  var args = [scanDir, '--min-tokens', String(minTokens || 30), '--reporters', 'json', '--silent', '--output', tmpDir];
  var dirs = Array.isArray(ignoreDirs) ? ignoreDirs : [];
  for (var d = 0; d < dirs.length; d++) {
    args.push('--ignore', dirs[d]);
  }

  var runners = [];
  var fastJscpd = findFastJscpdEntry(cwd);
  if (fastJscpd) {
    runners.push({ cmd: process.execPath, argv: [fastJscpd].concat(args) });
  }
  var npxCli = findNpxCliScript();
  if (npxCli) {
    runners.push({ cmd: process.execPath, argv: [npxCli, '--yes', 'jscpd@5'].concat(args) });
  }
  runners.push({ cmd: 'bunx', argv: ['jscpd'].concat(args) });
  if (process.platform !== 'win32') {
    runners.push({ cmd: 'npx', argv: ['--yes', 'jscpd@5'].concat(args) });
  }

  for (var i = 0; i < runners.length; i++) {
    try {
      execFileSync(runners[i].cmd, runners[i].argv, {
        timeout: JSCPD_TIMEOUT_MS,
        stdio: 'pipe',
        cwd: cwd,
      });
      return loadReport(tmpDir);
    } catch (_) {
      var partial = loadReport(tmpDir);
      if (partial) return partial;
    }
  }
  return null;
}

function loadReport(tmpDir) {
  var reportPath = path.join(tmpDir, 'jscpd-report.json');
  if (!fs.existsSync(reportPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  } catch (_) {
    return null;
  }
}

function hasValidInlineIgnore(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    var content = fs.readFileSync(filePath, 'utf8');
    if (content.indexOf('jscpd:ignore-start') !== -1) return true;
    var match = content.match(/asc-dedup:ignore\s*--\s*(.+)/i);
    return Boolean(match && match[1] && match[1].trim().length > 0);
  } catch (_) {
    return false;
  }
}

function isAllowedDuplicate(fileA, fileB, allowedDuplicates) {
  if (!Array.isArray(allowedDuplicates) || allowedDuplicates.length === 0) return false;
  var normA = path.resolve(fileA).replace(/\\/g, '/').toLowerCase();
  var normB = path.resolve(fileB).replace(/\\/g, '/').toLowerCase();
  var baseA = path.basename(fileA).toLowerCase();
  var baseB = path.basename(fileB).toLowerCase();

  for (var i = 0; i < allowedDuplicates.length; i++) {
    var pair = allowedDuplicates[i];
    if (!Array.isArray(pair) || pair.length < 2) continue;
    var p0Norm = path.resolve(pair[0]).replace(/\\/g, '/').toLowerCase();
    var p1Norm = path.resolve(pair[1]).replace(/\\/g, '/').toLowerCase();
    var p0Base = path.basename(pair[0]).toLowerCase();
    var p1Base = path.basename(pair[1]).toLowerCase();

    if ((normA === p0Norm && normB === p1Norm) || (normA === p1Norm && normB === p0Norm)) return true;
    if ((baseA === p0Base && baseB === p1Base) || (baseA === p1Base && baseB === p0Base)) return true;
  }
  return false;
}

function resolveCloneFile(rawName, scanDir, cwd) {
  if (path.isAbsolute(rawName)) return path.resolve(rawName);
  if (scanDir) {
    var fromScan = path.resolve(scanDir, rawName);
    if (fs.existsSync(fromScan)) return fromScan;
  }
  return path.resolve(cwd, rawName);
}

function checkForDuplicates(report, filePath, config, scanDir, workspaceRoot) {
  var duplicates = report.duplicates || [];
  if (duplicates.length === 0) return null;

  var cwd = workspaceRoot || process.cwd();
  var allowedDuplicates = config && config.allowedDuplicates;
  var normalizedTarget = path.resolve(cwd, filePath).replace(/\\/g, '/').toLowerCase();
  var targetBasename = path.basename(filePath);

  for (var i = 0; i < duplicates.length; i++) {
    var dup = duplicates[i];
    var firstResolved = resolveCloneFile(dup.firstFile.name, scanDir, cwd);
    var secondResolved = resolveCloneFile(dup.secondFile.name, scanDir, cwd);
    var firstName = firstResolved.replace(/\\/g, '/').toLowerCase();
    var secondName = secondResolved.replace(/\\/g, '/').toLowerCase();

    if (firstName === normalizedTarget || secondName === normalizedTarget) {
      var otherResolved = firstName === normalizedTarget ? secondResolved : firstResolved;
      if (otherResolved.replace(/\\/g, '/').toLowerCase() === normalizedTarget) {
        continue;
      }
      var otherBasename = path.basename(otherResolved);

      if (isAllowedDuplicate(filePath, otherResolved, allowedDuplicates)) {
        continue;
      }

      if (isFrameworkConventional(targetBasename)
          && isFrameworkConventional(otherBasename)
          && path.dirname(path.resolve(cwd, filePath)) !== path.dirname(otherResolved)) {
        continue;
      }

      var matchedFile = path.relative(cwd, otherResolved).replace(/\\/g, '/');
      var lines = dup.lines || 0;
      var totalFileLines = 1;
      try {
        totalFileLines = fs.readFileSync(path.resolve(cwd, filePath), 'utf8').split('\n').length || 1;
      } catch (_) {
        totalFileLines = dup.firstFile.lines || dup.secondFile.lines || lines || 1;
      }
      var percent = Math.round((lines / totalFileLines) * 100);

      if (lines < 10 && percent < 10) {
        continue;
      }

      return { matchedFile: matchedFile, lines: lines, percent: percent };
    }
  }
  return null;
}

function emitAdvisory(nudge, isAntigravity) {
  if (isAntigravity) {
    process.stdout.write(JSON.stringify({
      injectSteps: [makeSystemMessageStep(nudge, 'asc-dedup')],
    }) + '\n');
  } else {
    var isCopilot = Boolean(process.env.COPILOT_PLUGIN_DATA);
    if (isCopilot) {
      process.stdout.write(JSON.stringify({ additionalContext: nudge }) + '\n');
    } else {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PostToolUse',
          additionalContext: nudge,
        },
      }) + '\n');
    }
  }
}

function emitDeny(reason, isAntigravity, isClaude) {
  if (isAntigravity) {
    process.stdout.write(JSON.stringify({
      injectSteps: [makeSystemMessageStep(reason, 'asc-dedup')],
      terminationBehavior: 'force_continue',
    }) + '\n');
    process.exit(0);
    return;
  }
  if (isClaude) {
    process.stdout.write(JSON.stringify({
      decision: 'block',
      reason: reason,
    }) + '\n');
    process.exit(0);
    return;
  }
  process.stdout.write(JSON.stringify({
    allow_tool: false,
    deny_reason: reason,
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }) + '\n');
  process.exit(2);
}

function cleanup(tmpDir) {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
}

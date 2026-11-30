// Pure PostToolUse / PostInvocation duplicate-code evaluation engine (jscpd).

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const {
  SOURCE_EXTENSIONS,
  FRAMEWORK_CONVENTIONAL_BASENAMES,
  FRAMEWORK_CONVENTIONAL_SUFFIXES,
  LOC_DELTA_THRESHOLD,
  NEW_FILE_LINE_THRESHOLD,
} = require('../constants.cjs');
const { getProjectConfigDir, resolveWorkspaceRoot, normalizeEditToolCall } = require('../path-util.cjs');
const { resolveProjectProfile } = require('../project-profile.cjs');
const { recordEvidence, getEffectiveRuleMode, trackRecentHit, reconcileFileOutcomes } = require('./evidence-store.cjs');

const JSCPD_TIMEOUT_MS = 10000;
const UI_EXTENSIONS = new Set(['tsx', 'jsx', 'vue', 'svelte', 'html', 'css', 'razor', 'cshtml', 'php']);
const SOURCE_ROOTS = ['src', 'lib', 'app'];

function hasConventionalSuffix(basename) {
  for (let i = 0; i < FRAMEWORK_CONVENTIONAL_SUFFIXES.length; i++) {
    if (basename.endsWith(FRAMEWORK_CONVENTIONAL_SUFFIXES[i])) return true;
  }
  return false;
}

function isFrameworkConventional(basename) {
  return FRAMEWORK_CONVENTIONAL_BASENAMES.has(basename) || hasConventionalSuffix(basename);
}

function isQualifyingEdit(toolName, toolInput, config, ext) {
  const isWrite = ['Write', 'write_to_file', 'write_file'].indexOf(toolName) !== -1;
  const isEdit = ['Edit', 'edit_file', 'replace_file_content', 'multi_replace_file_content'].indexOf(toolName) !== -1;
  const isUi = ext ? UI_EXTENSIONS.has(ext) : false;

  const newFileThreshold = (config && typeof config.NEW_FILE_LINE_THRESHOLD === 'number')
    ? config.NEW_FILE_LINE_THRESHOLD
    : (isUi ? 15 : NEW_FILE_LINE_THRESHOLD);
  const locDeltaThreshold = (config && typeof config.LOC_DELTA_THRESHOLD === 'number')
    ? config.LOC_DELTA_THRESHOLD
    : (isUi ? 12 : LOC_DELTA_THRESHOLD);

  if (isWrite) {
    const content = toolInput.content || toolInput.CodeContent || '';
    return content.split('\n').length > newFileThreshold;
  }
  if (isEdit) {
    const newStr = toolInput.new_string || toolInput.ReplacementContent || toolInput.content || '';
    const oldStr = toolInput.old_string || toolInput.TargetContent || '';
    const delta = newStr.split('\n').length - oldStr.split('\n').length;
    return delta > locDeltaThreshold || (isUi && newStr.split('\n').length >= 15);
  }
  return false;
}

function resolveScanDir(filePath, config, workspaceRoot) {
  const cwd = workspaceRoot || process.cwd();
  if (config.scanRoot) {
    const override = path.resolve(cwd, config.scanRoot);
    if (fs.existsSync(override)) return override;
  }
  let dir = path.dirname(path.resolve(filePath));
  while (dir.length >= cwd.length) {
    if (SOURCE_ROOTS.indexOf(path.basename(dir)) !== -1) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return cwd;
}

function loadDedupConfig(workspaceRoot) {
  const root = workspaceRoot || process.cwd();
  const candidates = [
    path.join(getProjectConfigDir(root), 'dedup-config.json'),
    path.join(root, '.asc', 'dedup-config.json'),
    path.join(root, '.agents', 'dedup-config.json'),
  ];
  for (let i = 0; i < candidates.length; i++) {
    try {
      if (fs.existsSync(candidates[i])) return JSON.parse(fs.readFileSync(candidates[i], 'utf8'));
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
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      const binRel = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin && pkg.bin.jscpd);
      if (binRel) {
        const binAbs = path.resolve(pkgDir, binRel);
        if (fs.existsSync(binAbs)) return binAbs;
      }
    }
    const legacyBin = path.join(pkgDir, 'bin', 'jscpd');
    if (fs.existsSync(legacyBin)) return legacyBin;
  } catch (_) {}
  return null;
}

function findFastJscpdEntry(workspaceRoot) {
  let dir = path.resolve(workspaceRoot || process.cwd());
  while (true) {
    const localBin = resolveJscpdBinFromPkg(path.join(dir, 'node_modules', 'jscpd'));
    if (localBin) return localBin;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const cacheRoots = [
    process.env.npm_config_cache || '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'npm-cache') : '',
    path.join(os.homedir(), '.npm'),
  ];
  let bestEntry = null;
  let bestMtime = -1;
  for (let i = 0; i < cacheRoots.length; i++) {
    if (!cacheRoots[i]) continue;
    const npxDir = path.join(cacheRoots[i], '_npx');
    try {
      if (!fs.existsSync(npxDir)) continue;
      const subdirs = fs.readdirSync(npxDir);
      for (let j = 0; j < subdirs.length; j++) {
        const pkgDir = path.join(npxDir, subdirs[j], 'node_modules', 'jscpd');
        const binPath = resolveJscpdBinFromPkg(pkgDir);
        if (!binPath) continue;
        const mtime = fs.statSync(binPath).mtimeMs || 0;
        if (mtime > bestMtime) {
          bestMtime = mtime;
          bestEntry = binPath;
        }
      }
    } catch (_) {}
  }
  return bestEntry;
}

function findNpxCliScript() {
  const candidates = [
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js'),
    path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js'),
  ];
  for (let i = 0; i < candidates.length; i++) {
    if (fs.existsSync(candidates[i])) return candidates[i];
  }
  return null;
}

function loadReport(tmpDir) {
  const reportPath = path.join(tmpDir, 'jscpd-report.json');
  if (!fs.existsSync(reportPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  } catch (_) {
    return null;
  }
}

function runJscpdScan(scanDir, minTokens, ignoreDirs, tmpDir, workspaceRoot) {
  const cwd = workspaceRoot || process.cwd();
  const args = [scanDir, '--min-tokens', String(minTokens || 30), '--reporters', 'json', '--silent', '--output', tmpDir];
  const dirs = Array.isArray(ignoreDirs) ? ignoreDirs : [];
  for (let d = 0; d < dirs.length; d++) args.push('--ignore', dirs[d]);

  const runners = [];
  const fastJscpd = findFastJscpdEntry(cwd);
  if (fastJscpd) runners.push({ cmd: process.execPath, argv: [fastJscpd].concat(args) });
  const npxCli = findNpxCliScript();
  if (npxCli) runners.push({ cmd: process.execPath, argv: [npxCli, '--yes', 'jscpd@5'].concat(args) });
  runners.push({ cmd: 'bunx', argv: ['jscpd'].concat(args) });
  if (process.platform !== 'win32') runners.push({ cmd: 'npx', argv: ['--yes', 'jscpd@5'].concat(args) });

  for (let i = 0; i < runners.length; i++) {
    try {
      execFileSync(runners[i].cmd, runners[i].argv, { timeout: JSCPD_TIMEOUT_MS, stdio: 'pipe', cwd });
      return loadReport(tmpDir);
    } catch (_) {
      const partial = loadReport(tmpDir);
      if (partial) return partial;
    }
  }
  return null;
}

function hasValidInlineIgnore(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const content = fs.readFileSync(filePath, 'utf8');
    if (content.indexOf('jscpd:ignore-start') !== -1) return true;
    const match = content.match(/asc-dedup:ignore\s*--\s*(.+)/i);
    return Boolean(match && match[1] && match[1].trim().length > 0);
  } catch (_) {
    return false;
  }
}

function isAllowedDuplicate(fileA, fileB, allowedDuplicates) {
  if (!Array.isArray(allowedDuplicates) || allowedDuplicates.length === 0) return false;
  const normA = path.resolve(fileA).replace(/\\/g, '/').toLowerCase();
  const normB = path.resolve(fileB).replace(/\\/g, '/').toLowerCase();
  const baseA = path.basename(fileA).toLowerCase();
  const baseB = path.basename(fileB).toLowerCase();

  for (let i = 0; i < allowedDuplicates.length; i++) {
    const pair = allowedDuplicates[i];
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const p0Norm = path.resolve(pair[0]).replace(/\\/g, '/').toLowerCase();
    const p1Norm = path.resolve(pair[1]).replace(/\\/g, '/').toLowerCase();
    const p0Base = path.basename(pair[0]).toLowerCase();
    const p1Base = path.basename(pair[1]).toLowerCase();

    if ((normA === p0Norm && normB === p1Norm) || (normA === p1Norm && normB === p0Norm)) return true;
    if ((baseA === p0Base && baseB === p1Base) || (baseA === p1Base && baseB === p0Base)) return true;
  }
  return false;
}

function resolveCloneFile(rawName, scanDir, cwd) {
  if (path.isAbsolute(rawName)) return path.resolve(rawName);
  if (scanDir) {
    const fromScan = path.resolve(scanDir, rawName);
    if (fs.existsSync(fromScan)) return fromScan;
  }
  return path.resolve(cwd, rawName);
}

function checkForDuplicates(report, filePath, config, scanDir, workspaceRoot) {
  const duplicates = report.duplicates || [];
  if (duplicates.length === 0) return null;
  const cwd = workspaceRoot || process.cwd();
  const allowedDuplicates = config && config.allowedDuplicates;
  const normalizedTarget = path.resolve(cwd, filePath).replace(/\\/g, '/').toLowerCase();
  const targetBasename = path.basename(filePath);

  for (let i = 0; i < duplicates.length; i++) {
    const dup = duplicates[i];
    const firstResolved = resolveCloneFile(dup.firstFile.name, scanDir, cwd);
    const secondResolved = resolveCloneFile(dup.secondFile.name, scanDir, cwd);
    const firstName = firstResolved.replace(/\\/g, '/').toLowerCase();
    const secondName = secondResolved.replace(/\\/g, '/').toLowerCase();

    if (firstName === normalizedTarget || secondName === normalizedTarget) {
      const otherResolved = firstName === normalizedTarget ? secondResolved : firstResolved;
      if (otherResolved.replace(/\\/g, '/').toLowerCase() === normalizedTarget) continue;
      if (isAllowedDuplicate(filePath, otherResolved, allowedDuplicates)) continue;

      const otherBasename = path.basename(otherResolved);
      if (isFrameworkConventional(targetBasename)
        && isFrameworkConventional(otherBasename)
        && path.dirname(path.resolve(cwd, filePath)) !== path.dirname(otherResolved)) {
        continue;
      }

      const matchedFile = path.relative(cwd, otherResolved).replace(/\\/g, '/');
      const lines = dup.lines || 0;
      let totalFileLines = 1;
      try {
        totalFileLines = fs.readFileSync(path.resolve(cwd, filePath), 'utf8').split('\n').length || 1;
      } catch (_) {
        totalFileLines = dup.firstFile.lines || dup.secondFile.lines || lines || 1;
      }
      const percent = Math.round((lines / totalFileLines) * 100);
      if (lines < 10 && percent < 10) continue;
      return { matchedFile, lines, percent };
    }
  }
  return null;
}

function cleanup(tmpDir) {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
}

function evaluateSingleDedup(rawTool, rawArgs, workspaceRoot, options = {}) {
  const norm = normalizeEditToolCall(rawTool, rawArgs);
  if (!norm || !norm.filePath) return null;
  const resolvedFile = path.isAbsolute(norm.filePath) ? norm.filePath : path.resolve(workspaceRoot, norm.filePath);
  const ext = path.extname(resolvedFile).slice(1);
  if (!SOURCE_EXTENSIONS.has(ext)) return null;
  const host = (options && options.host) || '';

  const config = loadDedupConfig(workspaceRoot);
  const mappedInput = norm.canonicalTool === 'Edit'
    ? { new_string: norm.newContent, old_string: norm.oldContent }
    : { content: norm.newContent };
  if (!isQualifyingEdit(norm.canonicalTool, mappedInput, config)) return null;
  if (hasValidInlineIgnore(resolvedFile)) {
    recordEvidence(workspaceRoot, {
      kind: 'hook_outcome',
      rule: 'dedup-clone',
      outcome: 'explicit_override',
      ext,
      target: path.basename(resolvedFile),
      host,
    });
    return null;
  }

  const scanDir = resolveScanDir(resolvedFile, config, workspaceRoot);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-dedup-'));
  let finding = null;
  try {
    const report = runJscpdScan(scanDir, config.minTokens || 30, config.ignoreDirs, tmpDir, workspaceRoot);
    if (report) finding = checkForDuplicates(report, resolvedFile, config, scanDir, workspaceRoot);
  } finally {
    cleanup(tmpDir);
  }
  if (!finding) {
    reconcileFileOutcomes(workspaceRoot, resolvedFile, [], { host, onlyRules: ['dedup-clone'] });
    return null;
  }

  const defaultMode = config.mode || 'advisory';
  const defaultSeverity = defaultMode === 'block' ? 'block' : 'advisory';
  const effective = getEffectiveRuleMode(workspaceRoot, 'dedup-clone', defaultSeverity);
  recordEvidence(workspaceRoot, {
    kind: 'hook_hit',
    rule: 'dedup-clone',
    severity: effective === 'shadow' ? 'shadow' : defaultSeverity,
    action: effective === 'shadow' ? 'shadow' : defaultMode,
    ext,
    target: path.basename(resolvedFile),
    host,
  });
  trackRecentHit(workspaceRoot, resolvedFile, 'dedup-clone', effective === 'shadow' ? 'shadow' : defaultSeverity);
  if (effective === 'shadow' || effective === 'disabled') return null;

  const nudge = '[ASC Dedup] ' + path.basename(resolvedFile) + ' looks similar to '
    + finding.matchedFile + ' (' + finding.percent + '% overlap, '
    + finding.lines + ' lines). Ladder step 2: does the codebase already have this? '
    + 'Reuse it, or confirm this is intentional.';
  return { nudge, mode: defaultSeverity === 'block' && effective === 'advisory' ? 'advisory' : defaultMode };
}

function evaluateAntigravityTranscriptDedup(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const invNum = typeof data.invocationNum === 'number' ? data.invocationNum : 0;
  if (!data.transcriptPath || !fs.existsSync(data.transcriptPath)) {
    return { findings: [], shouldBlock: false, invNum };
  }

  const config = loadDedupConfig(workspaceRoot);
  const minStep = typeof data.initialNumSteps === 'number' ? data.initialNumSteps : 0;
  const lines = fs.readFileSync(data.transcriptPath, 'utf8').split('\n').filter(Boolean);
  const candidatesByFile = Object.create(null);

  for (let i = 0; i < lines.length; i++) {
    let step;
    try { step = JSON.parse(lines[i]); } catch (_) { continue; }
    if (!step || step.step_index < minStep || step.type !== 'PLANNER_RESPONSE' || !Array.isArray(step.tool_calls)) continue;
    for (let j = 0; j < step.tool_calls.length; j++) {
      const tc = step.tool_calls[j];
      if (!tc || (tc.args && (tc.args.ArtifactMetadata || tc.args.IsArtifact))) continue;
      const norm = normalizeEditToolCall(tc.name, tc.args);
      if (!norm || !norm.filePath) continue;

      const resolvedFile = path.isAbsolute(norm.filePath) ? norm.filePath : path.resolve(workspaceRoot, norm.filePath);
      const ext = path.extname(resolvedFile).slice(1).toLowerCase();
      if (!SOURCE_EXTENSIONS.has(ext) && !UI_EXTENSIONS.has(ext)) continue;

      const mappedInput = norm.canonicalTool === 'Edit'
        ? { new_string: norm.newContent, old_string: norm.oldContent }
        : { content: norm.newContent };
      if (!isQualifyingEdit(norm.canonicalTool, mappedInput, config, ext)) continue;
      if (hasValidInlineIgnore(resolvedFile)) {
        recordEvidence(workspaceRoot, {
          kind: 'hook_outcome',
          rule: 'dedup-clone',
          outcome: 'explicit_override',
          ext,
          target: path.basename(resolvedFile),
          host: 'antigravity',
        });
        continue;
      }
      candidatesByFile[resolvedFile] = { resolvedFile, ext };
    }
  }

  const files = Object.keys(candidatesByFile);
  if (files.length === 0) return { findings: [], shouldBlock: false, invNum };

  const reportsByScanDir = Object.create(null);
  const findings = [];
  let shouldBlock = false;
  const minTokens = config.minTokens || 30;
  const isTeamGuest = resolveProjectProfile(workspaceRoot).profile === 'team-guest';

  for (let k = 0; k < files.length; k++) {
    const entry = candidatesByFile[files[k]];
    const scanDir = resolveScanDir(entry.resolvedFile, config, workspaceRoot);
    if (!(scanDir in reportsByScanDir)) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-dedup-'));
      try {
        reportsByScanDir[scanDir] = runJscpdScan(scanDir, minTokens, config.ignoreDirs, tmpDir, workspaceRoot);
      } finally {
        cleanup(tmpDir);
      }
    }
    const report = reportsByScanDir[scanDir];
    if (!report) continue;
    const dup = checkForDuplicates(report, entry.resolvedFile, config, scanDir, workspaceRoot);
    if (!dup) {
      reconcileFileOutcomes(workspaceRoot, entry.resolvedFile, [], { host: 'antigravity', onlyRules: ['dedup-clone'] });
      continue;
    }

    const wantsBlock = config.mode === 'block' || config.uiMode === 'block'
      || (!isTeamGuest && config.uiMode !== 'advisory' && UI_EXTENSIONS.has(entry.ext));
    const defaultSeverity = wantsBlock ? 'block' : 'advisory';
    const effective = getEffectiveRuleMode(workspaceRoot, 'dedup-clone', defaultSeverity);
    recordEvidence(workspaceRoot, {
      kind: 'hook_hit',
      rule: 'dedup-clone',
      severity: effective === 'shadow' ? 'shadow' : defaultSeverity,
      action: effective === 'shadow' ? 'shadow' : (wantsBlock ? 'block' : 'warn'),
      ext: entry.ext,
      target: path.basename(entry.resolvedFile),
      host: 'antigravity',
    });
    trackRecentHit(workspaceRoot, entry.resolvedFile, 'dedup-clone', effective === 'shadow' ? 'shadow' : defaultSeverity);
    if (effective === 'shadow' || effective === 'disabled') continue;

    findings.push(
      '[ASC Dedup] ' + path.basename(entry.resolvedFile) + ' looks similar to '
      + dup.matchedFile + ' (' + dup.percent + '% overlap, ' + dup.lines + ' lines). '
      + 'Ladder step 2: reuse existing modules/components or consolidate instead of duplicating.'
    );
    if (wantsBlock && effective === 'block') {
      shouldBlock = true;
    }
  }

  return { findings, shouldBlock, invNum };
}

module.exports = {
  evaluateSingleDedup,
  evaluateAntigravityTranscriptDedup,
};

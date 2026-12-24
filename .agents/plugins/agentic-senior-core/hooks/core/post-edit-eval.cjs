// Pure PostToolUse / PostInvocation edit enforcement engine.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  SOURCE_EXTENSIONS,
  LOC_DELTA_THRESHOLD,
  NEW_FILE_LINE_THRESHOLD,
  SESSION_DRIFT_THRESHOLD,
  LADDER_PULSE_INTERVAL,
  BLAST_RADIUS_FILE_THRESHOLD,
  BLAST_RADIUS_LOC_THRESHOLD,
} = require('../constants.cjs');
const { resolveWorkspaceRoot, normalizeEditToolCall } = require('../path-util.cjs');
const { findLayoutShells } = require('../component-registry.cjs');
const { auditPageSource } = require('../page-copy-audit.cjs');
const { resolveProjectProfile } = require('../project-profile.cjs');
const {
  recordEvidence,
  recordExplicitOverride,
  isProtectedSecurityRule,
  getEffectiveRuleMode,
  trackRecentHit,
  trackFileEditChurn,
  trackTurnBlastRadius,
  reconcileFileOutcomes,
} = require('./evidence-store.cjs');

let STDLIB_DUPLICATES = new Set();
let REVIEW_DUPLICATES = new Set();
try {
  const knownPath = path.join(__dirname, '..', 'lib', 'known-duplicates.json');
  if (fs.existsSync(knownPath)) {
    const raw = JSON.parse(fs.readFileSync(knownPath, 'utf8'));
    if (Array.isArray(raw.block) || Array.isArray(raw.review)) {
      STDLIB_DUPLICATES = new Set(raw.block || []);
      REVIEW_DUPLICATES = new Set(raw.review || []);
    } else if (Array.isArray(raw.duplicates)) {
      REVIEW_DUPLICATES = new Set(raw.duplicates);
    }
  }
} catch (_) {}

let SECURITY_PATTERNS = { patterns: [], fileSpecific: {} };
try {
  const secPath = path.join(__dirname, '..', 'lib', 'known-security-patterns.json');
  if (fs.existsSync(secPath)) SECURITY_PATTERNS = JSON.parse(fs.readFileSync(secPath, 'utf8'));
} catch (_) {}

let UI_SLOP_PATTERNS = { patterns: [] };
try {
  const slopPath = path.join(__dirname, '..', 'lib', 'known-ui-slop-patterns.json');
  if (fs.existsSync(slopPath)) UI_SLOP_PATTERNS = JSON.parse(fs.readFileSync(slopPath, 'utf8'));
} catch (_) {}

let STUB_PATTERNS = { patterns: [] };
try {
  const stubPath = path.join(__dirname, '..', 'lib', 'known-stub-patterns.json');
  if (fs.existsSync(stubPath)) STUB_PATTERNS = JSON.parse(fs.readFileSync(stubPath, 'utf8'));
} catch (_) {}

let sourceEditCount = 0;

function logPatternCheck(patternId, isMatch) {
  try {
    process.stderr.write('[pattern-check] ' + patternId + ': ' + (isMatch ? 'match' : 'no-match') + '\n');
  } catch (_) {}
}

const NON_DEP_METADATA_KEYS = new Set(['version', 'node', 'npm', 'pnpm', 'yarn', 'bun', 'engines']);

function extractDepsFromManifestJson(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const sections = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
    const hasDepSection = sections.some(function (s) { return parsed[s] && typeof parsed[s] === 'object'; });
    if (!hasDepSection) return (parsed.name || parsed.version || parsed.scripts) ? [] : null;
    const out = [];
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

function extractDeps(text, pattern) {
  const matches = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (!NON_DEP_METADATA_KEYS.has(match[1])) matches.push(match[1]);
  }
  return matches;
}

function pushTaggedFinding(findings, ruleId, message, severity = 'advisory') {
  findings.push({ ruleId, severity, message });
}

function checkDependencyAddition(toolName, toolInput, findings) {
  const target = toolName === 'Edit' ? (toolInput.new_string || '') : (toolInput.content || '');
  const baseline = toolName === 'Edit' ? (toolInput.old_string || '') : '';
  const depPattern = /"([^"]+)"\s*:\s*"[~^>=<*]?\d/g;
  let newDeps = extractDepsFromManifestJson(target);
  if (newDeps === null) newDeps = extractDeps(target, depPattern);
  let oldDeps = baseline ? extractDepsFromManifestJson(baseline) : [];
  if (oldDeps === null) oldDeps = extractDeps(baseline, depPattern);

  const added = newDeps.filter(function (d) { return oldDeps.indexOf(d) === -1; });
  if (added.length === 0) return;

  const stdlibDupes = added.filter(function (d) { return STDLIB_DUPLICATES.has(d); });
  const reviewDupes = added.filter(function (d) { return REVIEW_DUPLICATES.has(d); });
  if (stdlibDupes.length > 0) {
    pushTaggedFinding(
      findings,
      'dep-stdlib-dupe',
      'Dependency ' + stdlibDupes.join(', ') + ' duplicates stdlib/platform features. '
      + 'Ladder step 3: use the standard library instead.'
    );
  }
  if (reviewDupes.length > 0) {
    pushTaggedFinding(
      findings,
      'dep-review-dupe',
      'Dependency ' + reviewDupes.join(', ') + ' may duplicate stdlib/native features (context-dependent). '
      + 'Ladder step 3: confirm the package-specific need, or use the native equivalent.'
    );
  }
  if (stdlibDupes.length === 0 && reviewDupes.length === 0) {
    pushTaggedFinding(
      findings,
      'dep-new',
      'New dependency added: ' + added.join(', ') + '. '
      + 'Ladder step 3-4: stdlib or already-installed alternative?'
    );
  }
}

function checkLocDelta(toolInput, filePath, findings) {
  const newLines = (toolInput.new_string || toolInput.ReplacementContent || '').split('\n').length;
  const oldLines = (toolInput.old_string || toolInput.TargetContent || '').split('\n').length;
  const delta = newLines - oldLines;
  if (delta > LOC_DELTA_THRESHOLD) {
    pushTaggedFinding(
      findings,
      'loc-delta',
      'Edit added ' + delta + ' net lines to ' + path.basename(filePath) + '. '
      + 'Ladder step 5: can this be one straightforward function?'
    );
  }
}

function checkNewFileSize(toolInput, filePath, findings) {
  const lines = (toolInput.content || toolInput.CodeContent || '').split('\n').length;
  if (lines > NEW_FILE_LINE_THRESHOLD) {
    pushTaggedFinding(
      findings,
      'new-file-size',
      'New file ' + path.basename(filePath) + ' created with ' + lines + ' lines. '
      + 'Ladder step 5: can this be one straightforward function?'
    );
  }
}

function isUiMarkupFile(filePath, ext) {
  return ext === 'html' || ext === 'css' || ext === 'jsx' || ext === 'tsx' || ext === 'vue' || ext === 'svelte' || ext === 'razor' || ext === 'cshtml' || filePath.toLowerCase().endsWith('.blade.php');
}

function isTestOrCatalogFixture(filePath) {
  return /(?:\.test\.|\.spec\.|_test\.|__tests__[\/\\]|tests?[\/\\])/i.test(filePath)
    || /(?:^|[\/\\])(?:known-.*-patterns\.json|skills[\/\\]|rules[\/\\]|eval[\/\\]|benchmarks[\/\\]harness[\/\\])/i.test(filePath);
}

function isHistoricalDocFile(filePath) {
  const base = path.basename(filePath).toUpperCase();
  return base === 'CHANGELOG.MD' || base === 'HISTORY.MD' || base === 'RELEASES.MD';
}

function isCodeOrDocFile(filePath, ext) {
  return !isTestOrCatalogFixture(filePath) && !isHistoricalDocFile(filePath) && (SOURCE_EXTENSIONS.has(ext) || ext === 'md');
}

const CODE_SYNTAX_PATTERN_IDS = new Set([
  'code-silent-catch',
  'code-ts-any-escape',
  'code-leftover-debugger',
  'code-decorative-banner',
  'code-step-narration',
]);

const REGEX_LITERAL_EXTS = new Set(['js', 'ts', 'jsx', 'tsx', 'mjs', 'cjs']);
const REGEX_PREFIX_CHARS = new Set(['(', '[', '{', '=', ',', ':', ';', '!', '&', '|', '?', '+', '-', '*', '%', '^', '~']);
const REGEX_PREFIX_KEYWORDS = new Set(['return', 'case', 'throw', 'of', 'in', 'typeof', 'void', 'delete', 'yield', 'await', 'else']);

function canStartRegexLiteral(maskedOut) {
  let j = maskedOut.length - 1;
  while (j >= 0 && /\s/.test(maskedOut[j])) j--;
  if (j < 0) return true;
  const prev = maskedOut[j];
  if (prev === '<') return false;
  if (REGEX_PREFIX_CHARS.has(prev)) return true;
  if (/[A-Za-z_$0-9]/.test(prev)) {
    let k = j;
    while (k >= 0 && /[A-Za-z_$0-9]/.test(maskedOut[k])) k--;
    return REGEX_PREFIX_KEYWORDS.has(maskedOut.slice(k + 1, j + 1));
  }
  return false;
}

function maskRegexLiterals(source, ext) {
  if (!source || typeof source !== 'string' || !REGEX_LITERAL_EXTS.has(String(ext || '').toLowerCase())) {
    return source || '';
  }
  // Mask string/template pattern argument passed directly to new RegExp(...)
  const withoutNewRegExp = source.replace(
    /\bnew\s+RegExp\s*\(\s*(['"`])((?:\\.|(?!\1)[\s\S])*)\1/g,
    (match, quote, body) => match.slice(0, match.length - body.length - 1) + body.replace(/[^\n]/g, ' ') + quote
  );
  let out = '';
  let i = 0;
  const n = withoutNewRegExp.length;
  while (i < n) {
    const ch = withoutNewRegExp[i];
    if (ch === '/' && withoutNewRegExp[i + 1] === '/') {
      const end = withoutNewRegExp.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += withoutNewRegExp.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === '/' && withoutNewRegExp[i + 1] === '*') {
      const end = withoutNewRegExp.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      out += withoutNewRegExp.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += quote;
      i++;
      while (i < n) {
        const qch = withoutNewRegExp[i];
        out += qch;
        if (qch === '\\' && i + 1 < n) {
          out += withoutNewRegExp[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (qch === quote) break;
      }
      continue;
    }
    if (ch === '/' && canStartRegexLiteral(out)) {
      let scan = i + 1;
      let inClass = false;
      let closed = false;
      while (scan < n && withoutNewRegExp[scan] !== '\n') {
        const rch = withoutNewRegExp[scan];
        if (rch === '\\' && scan + 1 < n) {
          scan += 2;
          continue;
        }
        if (rch === '[') inClass = true;
        else if (rch === ']') inClass = false;
        else if (rch === '/' && !inClass) {
          closed = true;
          scan++;
          while (scan < n && /[dgimsuvy]/.test(withoutNewRegExp[scan])) scan++;
          break;
        }
        scan++;
      }
      if (closed) {
        out += ' '.repeat(scan - i);
        i = scan;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function maskQuotedOnLine(source, startIdx, quote) {
  let out = quote;
  let i = startIdx + 1;
  while (i < source.length && source[i] !== '\n') {
    if (source[i] === '\\' && i + 1 < source.length) {
      out += source[i + 1] === '\n' ? '\\\n' : '  ';
      i += 2;
      continue;
    }
    if (source[i] === quote) {
      out += quote;
      i++;
      break;
    }
    out += ' ';
    i++;
  }
  return { chunk: out, nextIndex: i };
}

function maskTemplateLiteral(source, startIdx) {
  let out = '`';
  let i = startIdx + 1;
  let exprDepth = 0;
  while (i < source.length) {
    const ch = source[i];
    if (exprDepth > 0) {
      if (ch === '{') exprDepth++;
      else if (ch === '}') exprDepth--;
      out += ch;
      i++;
      continue;
    }
    if (ch === '\\' && i + 1 < source.length) {
      out += source[i + 1] === '\n' ? '\n' : '  ';
      i += 2;
      continue;
    }
    if (ch === '$' && source[i + 1] === '{') {
      out += '${';
      exprDepth = 1;
      i += 2;
      continue;
    }
    if (ch === '`') {
      out += '`';
      i++;
      break;
    }
    out += ch === '\n' ? '\n' : ' ';
    i++;
  }
  return { chunk: out, nextIndex: i };
}

function maskStringLiterals(source, ext) {
  if (!source || typeof source !== 'string') return '';
  let out = '';
  let i = 0;
  const n = source.length;
  const allowHashComment = ext === 'py' || ext === 'rb' || ext === 'sh';
  while (i < n) {
    const ch = source[i];
    if (ch === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += source.slice(i, stop);
      i = stop;
    } else if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      out += source.slice(i, stop);
      i = stop;
    } else if (allowHashComment && ch === '#') {
      const end = source.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += source.slice(i, stop);
      i = stop;
    } else if (ch === '"' || ch === "'") {
      const res = maskQuotedOnLine(source, i, ch);
      out += res.chunk;
      i = res.nextIndex;
    } else if (ch === '`') {
      const res = maskTemplateLiteral(source, i);
      out += res.chunk;
      i = res.nextIndex;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

function hasTableOverflowWrapper(source) {
  return /\boverflow-x-(?:auto|scroll)\b|\boverflow-auto\b/i.test(source)
    || /\boverflow-x\s*:\s*(?:auto|scroll)\b|\boverflow\s*:\s*auto\b/i.test(source)
    || /\boverflowX\s*:\s*['"](?:auto|scroll)['"]|\boverflow\s*:\s*['"]auto['"]/i.test(source)
    || /\btable-responsive\b|<TableContainer\b|<ScrollArea\b/i.test(source);
}

function shouldApplyPatternToFile(patternId, ext) {
  if (!patternId) return true;
  if ((patternId === 'code-decorative-banner' || patternId === 'code-step-narration') && ext === 'md') return false;
  if (patternId.startsWith('copy-') && /^(?:css|scss|sass|less|styl)$/i.test(ext)) return false;
  if (patternId.startsWith('code-ts-')) return ext === 'ts' || ext === 'tsx';
  if (patternId === 'code-silent-catch' || patternId === 'code-leftover-debugger') {
    return SOURCE_EXTENSIONS.has(ext) || ext === 'vue' || ext === 'svelte';
  }
  return true;
}

function readInspectTarget(filePath, fallbackSnippet) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      const st = fs.statSync(filePath);
      if (st.isFile() && st.size <= 262144) return fs.readFileSync(filePath, 'utf8');
    }
  } catch (_) {}
  return fallbackSnippet || '';
}

function checkSecurityPatterns(toolName, toolInput, filePath, findings) {
  if (isTestOrCatalogFixture(filePath)) return;
  const target = toolName === 'Edit' ? (toolInput.new_string || toolInput.ReplacementContent || '') : (toolInput.content || toolInput.CodeContent || '');
  if (!target) return;
  const ext = path.extname(filePath).slice(1);

  if (SECURITY_PATTERNS.patterns) {
    SECURITY_PATTERNS.patterns.forEach(function (p) {
      try {
        const langs = p.languages || [];
        const isUniversal = langs.length === 0 || langs.indexOf('universal') !== -1;
        if (!isUniversal && langs.indexOf(ext) === -1) return;
        const regex = new RegExp(p.regex, 'ig');
        const isMatch = regex.test(target);
        logPatternCheck(p.id || 'sec-pattern', isMatch);
        if (isMatch) pushTaggedFinding(findings, p.id || 'sec-pattern', '[ASC Security] ' + p.message, 'block');
      } catch (_) {}
    });
  }

  const basename = path.basename(filePath);
  if (SECURITY_PATTERNS.fileSpecific && SECURITY_PATTERNS.fileSpecific[basename]) {
    const spec = SECURITY_PATTERNS.fileSpecific[basename];
    try {
      const regex = new RegExp(spec.require, 'g');
      if (target.trim().length > 0) {
        const isMatch = !regex.test(target);
        logPatternCheck(spec.id || 'sec-file-specific', isMatch);
        if (isMatch) pushTaggedFinding(findings, spec.id || 'sec-file-specific', '[ASC Security] ' + spec.message, 'block');
      }
    } catch (_) {}
  }
}

function checkProseAndCommentPatterns(toolName, toolInput, filePath, ext, findings) {
  const snippet = toolName === 'Edit' ? (toolInput.new_string || toolInput.ReplacementContent || '') : (toolInput.content || toolInput.CodeContent || '');
  const target = (toolName === 'Edit' && snippet) ? snippet : readInspectTarget(filePath, snippet);
  if (!target || !UI_SLOP_PATTERNS.patterns) return;
  let maskedTarget = null;
  let regexMaskedTarget = null;

  UI_SLOP_PATTERNS.patterns.forEach(function (p) {
    if (!p.id || (!p.id.startsWith('code-') && !p.id.startsWith('copy-'))) return;
    if (!shouldApplyPatternToFile(p.id, ext)) return;
    try {
      let scanTarget = target;
      if (CODE_SYNTAX_PATTERN_IDS.has(p.id)) {
        if (maskedTarget === null) maskedTarget = maskStringLiterals(target, ext);
        scanTarget = maskedTarget;
      } else if (p.id.startsWith('copy-')) {
        if (regexMaskedTarget === null) regexMaskedTarget = maskRegexLiterals(target, ext);
        scanTarget = regexMaskedTarget;
      }
      const regex = new RegExp(p.regex, 'ig');
      const isMatch = regex.test(scanTarget);
      logPatternCheck(p.id, isMatch);
      if (isMatch) pushTaggedFinding(findings, p.id, '[ASC Language/Comment Note] ' + p.message);
    } catch (_) {}
  });
}

function checkLayoutShellCollision(filePath, target, findings, workspaceRoot) {
  const base = path.basename(filePath);
  if (/^(?:_?layout|applayout|mainlayout|rootlayout|\+layout)\./i.test(base) || !workspaceRoot) return;
  const shells = findLayoutShells(workspaceRoot);
  if (shells.length === 0) return;

  const navRe = /<nav\b([^>]*)>/gi;
  const semanticNavRe = /(?:aria-label|aria-labelledby)\s*=\s*["'][^"']*(?:breadcrumb|pagination|pager|tabs?|steps?|halaman|paginasi|jejak)[^"']*["']|data-slot\s*=\s*["'](?:breadcrumb|pagination|tabs)["']/i;
  let hasOuterNav = false;
  let navMatch;
  while ((navMatch = navRe.exec(target)) !== null) {
    if (!semanticNavRe.test(navMatch[1] || '')) {
      hasOuterNav = true;
      break;
    }
  }

  if (hasOuterNav || /<header\b[^>]*role=["']banner/i.test(target)) {
    pushTaggedFinding(
      findings,
      'ui-shell-collision',
      '[ASC Shell Collision Alert] ' + base + ' renders outer <nav> or banner <header> even though layout shell ('
      + shells[0] + ') already exists. Remove outer chrome from page components (skills/asc-ui/references/data-to-structure.md).',
      'block'
    );
  }
}

function checkUiSlopPatterns(toolName, toolInput, filePath, ext, findings, workspaceRoot) {
  const snippet = toolName === 'Edit' ? (toolInput.new_string || toolInput.ReplacementContent || '') : (toolInput.content || toolInput.CodeContent || '');
  const fullTarget = readInspectTarget(filePath, snippet);
  if (!fullTarget) return;
  const regexTarget = (toolName === 'Edit' && snippet) ? snippet : fullTarget;
  const fileExt = (ext || path.extname(filePath).slice(1)).toLowerCase();
  const uiConfig = resolveProjectProfile(workspaceRoot).ui || {};

  if (UI_SLOP_PATTERNS.patterns) {
    let maskedTarget = null;
    let regexMaskedTarget = null;
    UI_SLOP_PATTERNS.patterns.forEach(function (p) {
      if (uiConfig.aestheticSlopChecks === false && p.category === 'aesthetic') return;
      if (!shouldApplyPatternToFile(p.id, fileExt)) return;
      try {
        if (p.id === 'ui-missing-reduced-motion') {
          const isMatch = /@keyframes\s+[a-zA-Z0-9_-]+/i.test(regexTarget)
            && !/prefers-reduced-motion/i.test(fullTarget);
          logPatternCheck(p.id, isMatch);
          if (isMatch) pushTaggedFinding(findings, p.id, '[ASC UI Note] ' + p.message);
          return;
        }
        let scanTarget = regexTarget;
        if (CODE_SYNTAX_PATTERN_IDS.has(p.id)) {
          if (maskedTarget === null) maskedTarget = maskStringLiterals(regexTarget, fileExt);
          scanTarget = maskedTarget;
        } else if (p.id && p.id.startsWith('copy-')) {
          if (regexMaskedTarget === null) regexMaskedTarget = maskRegexLiterals(regexTarget, fileExt);
          scanTarget = regexMaskedTarget;
        }
        const regex = new RegExp(p.regex, 'ig');
        const isMatch = regex.test(scanTarget);
        logPatternCheck(p.id || 'ui-pattern', isMatch);
        if (isMatch) pushTaggedFinding(findings, p.id || 'ui-pattern', '[ASC UI Note] ' + p.message);
      } catch (_) {}
    });
  }

  checkLayoutShellCollision(filePath, fullTarget, findings, workspaceRoot);

  let cardGridsCount = 0;
  const tagRegex = /<(?:section|div|article)\b([^>]*?)>/gis;
  let tagMatch;
  while ((tagMatch = tagRegex.exec(fullTarget)) !== null) {
    const attrBlock = tagMatch[1] || '';
    const classMatch = attrBlock.match(/(?:className|class)\s*=\s*(?:["']([^"']*)["']|{`([^`]*)`}|{cn\(([^)]*)\)}|{clsx\(([^)]*)\)})/is);
    if (!classMatch) continue;
    const classStr = (classMatch[1] || classMatch[2] || classMatch[3] || classMatch[4] || '').toLowerCase();
    const hasGrid = /\b(?:grid|grid-cols-\d+)\b/.test(classStr);
    const hasCard = /\brounded-(?:xl|2xl|3xl|lg)\b/.test(classStr) && /\bborder\b/.test(classStr);
    if (hasGrid && hasCard) {
      cardGridsCount++;
    } else if (hasGrid) {
      const childSlice = fullTarget.slice(tagMatch.index, tagMatch.index + 500);
      if (/\brounded-(?:xl|2xl|3xl|lg)\b[\s\S]{0,120}?\bborder\b/i.test(childSlice)) cardGridsCount++;
    }
  }
  if (cardGridsCount === 0) {
    const cardGridRe = /<(?:section|div)[^>]*\bgrid\b[\s\S]{0,260}?rounded-(?:xl|2xl)[^>]*\bborder\b/ig;
    cardGridsCount = (fullTarget.match(cardGridRe) || []).length;
  }

  const hasSemanticTableOrList = /<(?:table|ol|thead|tbody)[\s>]|\bdivide-y\b/i.test(fullTarget);
  if (cardGridsCount >= 2 && !hasSemanticTableOrList) {
    pushTaggedFinding(
      findings,
      'ui-card-soup',
      '[ASC Card Soup Alert] ' + cardGridsCount + ' bordered card-grid sections detected in ' + path.basename(filePath)
      + ' with zero semantic <table> or <ol> containers. Convert sequential steps to <ol> steppers, criteria/records to <table>, and rosters to divide-y lists (skills/asc-ui/references/data-to-structure.md).',
      'block'
    );
  }

  const base = path.basename(filePath);
  if (fileExt !== 'css') {
    const neutralMatches = fullTarget.match(/\b(?:bg|text|border)-(slate|gray|zinc|neutral|stone)-\d{2,3}\b/g) || [];
    const neutralFamilies = new Set(neutralMatches.map(function (tok) { return tok.split('-')[1]; }));
    if (neutralFamilies.size >= 2) {
      pushTaggedFinding(
        findings,
        'ui-mixed-neutral',
        '[ASC UI Note] warning: mixed neutral Tailwind families (' + Array.from(neutralFamilies).join(', ')
        + ') detected in ' + base + '. Standardize on one neutral family or semantic tokens.'
      );
    }
    if (/<table\b/i.test(fullTarget) && !hasTableOverflowWrapper(fullTarget)) {
      pushTaggedFinding(findings, 'ui-table-overflow', '[ASC UI Note] note: <table> in ' + base + ' lacks an overflow-x-auto wrapper (or CSS/JSX overflowX: auto) for narrow mobile viewports.');
    }
  }

  const isChromeOrLayout = /^(?:_?layout|applayout|mainlayout|rootlayout|\+layout|navbar|header|footer|sidebar|topbar|commandpalette)\./i.test(base);
  if (fileExt !== 'css' && !isChromeOrLayout && typeof auditPageSource === 'function') {
    try {
      const copyAudit = auditPageSource(fullTarget);
      if (copyAudit && copyAudit.totalViolations > 0) {
        const sample = copyAudit.violations.slice(0, 3).map(function (v) { return '[' + v.type + '] ' + v.detail; }).join(' ');
        pushTaggedFinding(findings, 'page-copy-audit', '[ASC Page Copy Audit] ' + sample);
      }
      if (copyAudit && copyAudit.totalAdvisoryViolations > 0) {
        const advSample = copyAudit.microcopyAdvisoryViolations.slice(0, 3).map(function (v) { return '[' + v.type + '] ' + v.detail; }).join(' ');
        pushTaggedFinding(findings, 'page-copy-microcopy', '[ASC Microcopy Note] ' + advSample, 'advisory');
      }
    } catch (_) {}
  }
}

function checkStubPatterns(toolName, toolInput, filePath, findings) {
  if (isTestOrCatalogFixture(filePath)) return;
  const target = toolName === 'Edit' ? (toolInput.new_string || toolInput.ReplacementContent || '') : (toolInput.content || toolInput.CodeContent || '');
  if (!target) return;
  const ext = path.extname(filePath).slice(1);
  if (STUB_PATTERNS.patterns) {
    STUB_PATTERNS.patterns.forEach(function (p) {
      try {
        const langs = p.languages || [];
        const isUniversal = langs.length === 0 || langs.indexOf('universal') !== -1;
        if (!isUniversal && langs.indexOf(ext) === -1) return;
        const regex = new RegExp(p.regex, p.caseSensitive ? 'm' : 'im');
        const isMatch = regex.test(target);
        logPatternCheck(p.id || 'stub-pattern', isMatch);
        if (isMatch) pushTaggedFinding(findings, p.id || 'stub-pattern', '[ASC Stub/Fake-Done Alert] ' + p.message);
      } catch (_) {}
    });
  }
}

function checkBackendResiliencePatterns(toolName, toolInput, filePath, ext, findings) {
  if (isTestOrCatalogFixture(filePath) || isUiMarkupFile(filePath, ext) || !SOURCE_EXTENSIONS.has(ext)) return;
  const snippet = toolName === 'Edit'
    ? (toolInput.new_string || toolInput.ReplacementContent || '')
    : (toolInput.content || toolInput.CodeContent || '');
  if (!snippet) return;

  const fileExt = (ext || path.extname(filePath).slice(1)).toLowerCase();
  const fullTarget = readInspectTarget(filePath, snippet);
  const maskedSnippet = maskStringLiterals(snippet, fileExt);
  let missingTimeout = false;

  if (fileExt === 'js' || fileExt === 'ts' || fileExt === 'mjs' || fileExt === 'cjs') {
    const hasFetch = /(?:^|[^.\w$]|\b(?:globalThis|window)\.)fetch\s*\(/.test(maskedSnippet);
    const hasHttpUrl = /\bfetch\s*\(\s*['"`]https?:\/\//i.test(snippet);
    const inBackendDir = /(?:^|[\/\\])(?:api|server|backend|routes|controllers|services|handlers|workers|jobs|clients)[\/\\]/i.test(filePath);
    if (hasFetch && (hasHttpUrl || inBackendDir)
      && !/\b(?:AbortSignal\.timeout|AbortController|timeout)\b|\bsignal\s*:/i.test(fullTarget)) {
      missingTimeout = true;
    }
  } else if (fileExt === 'py') {
    if (/\brequests\.(?:get|post|put|patch|delete|request)\s*\(/.test(maskedSnippet)
      && !/\btimeout\s*=/.test(maskedSnippet)) {
      missingTimeout = true;
    }
  } else if (fileExt === 'go') {
    if (/&http\.Client\s*\{\s*\}|\bhttp\.(?:Get|Post|PostForm|Head)\s*\(/.test(maskedSnippet)) {
      missingTimeout = true;
    }
  }

  logPatternCheck('backend-outbound-no-timeout', missingTimeout);
  if (missingTimeout) {
    pushTaggedFinding(
      findings,
      'backend-outbound-no-timeout',
      '[ASC Backend Resilience] Outbound HTTP call without explicit timeout detected in '
      + path.basename(filePath) + '. Add AbortSignal.timeout/signal, requests timeout=, or http.Client{Timeout: ...}.',
      'advisory'
    );
  }
}

function checkUniversalLinter(filePath, ext, findings, workspaceRoot) {
  const cwd = workspaceRoot || process.cwd();
  if (ext === 'js' || ext === 'ts' || ext === 'jsx' || ext === 'tsx' || ext === 'mjs' || ext === 'cjs') {
    try {
      const hasBiome = fs.existsSync(path.join(cwd, 'biome.json')) || fs.existsSync(path.join(cwd, 'biome.jsonc'));
      if (hasBiome) {
        const biomeBin = path.join(cwd, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');
        if (fs.existsSync(biomeBin)) execFileSync(process.execPath, [biomeBin, 'lint', filePath], { cwd, stdio: 'pipe', timeout: 3000 });
        return;
      }
      const hasEslint = fs.existsSync(path.join(cwd, '.eslintrc.json'))
        || fs.existsSync(path.join(cwd, '.eslintrc.js'))
        || fs.existsSync(path.join(cwd, 'eslint.config.js'))
        || fs.existsSync(path.join(cwd, 'eslint.config.mjs'))
        || (fs.existsSync(path.join(cwd, 'package.json')) && fs.readFileSync(path.join(cwd, 'package.json'), 'utf8').includes('eslintConfig'));
      if (hasEslint) {
        const eslintBin = path.join(cwd, 'node_modules', 'eslint', 'bin', 'eslint.js');
        if (fs.existsSync(eslintBin)) execFileSync(process.execPath, [eslintBin, filePath, '--format', 'json'], { cwd, stdio: 'pipe', timeout: 4000 });
      }
    } catch (error) {
      if (error.stdout) {
        try {
          const out = JSON.parse(error.stdout.toString());
            if (Array.isArray(out) && out.length > 0 && out[0].messages && out[0].messages.length > 0) {
            pushTaggedFinding(findings, 'linter', '[ASC Linter] ' + out[0].messages[0].message + ' at line ' + out[0].messages[0].line + '.');
          }
        } catch (_) {
          const msg = error.stdout.toString().split('\n')[0];
          if (msg) pushTaggedFinding(findings, 'linter', '[ASC Linter] ' + msg);
        }
      }
    }
  } else if (ext === 'py') {
    try {
      if (fs.existsSync(path.join(cwd, 'pyproject.toml')) || fs.existsSync(path.join(cwd, 'ruff.toml'))) {
        execFileSync('ruff', ['check', '--quiet', filePath], { cwd, stdio: 'pipe', timeout: 3000 });
      }
    } catch (error) {
      if (error.stdout) {
        const first = error.stdout.toString().split('\n')[0];
        if (first) pushTaggedFinding(findings, 'linter', '[ASC Python Linter] ' + first);
      }
    }
  } else if (ext === 'go') {
    try {
      if (fs.existsSync(path.join(cwd, 'go.mod'))) execFileSync('go', ['vet', filePath], { cwd, stdio: 'pipe', timeout: 4000 });
    } catch (error) {
      if (error.stderr) {
        const first = error.stderr.toString().split('\n')[0];
        if (first) pushTaggedFinding(findings, 'linter', '[ASC Go Vet] ' + first);
      }
    }
  } else if (ext === 'rs') {
    try {
      if (fs.existsSync(path.join(cwd, 'Cargo.toml'))) execFileSync('cargo', ['clippy', '--quiet', '--message-format=short'], { cwd, stdio: 'pipe', timeout: 5000 });
    } catch (error) {
      if (error.stderr) {
        const first = error.stderr.toString().split('\n')[0];
        if (first) pushTaggedFinding(findings, 'linter', '[ASC Clippy] ' + first);
      }
    }
  }
}

function countMatches(str, re) {
  const m = str.match(re);
  return m ? m.length : 0;
}

function checkTestTampering(toolName, toolInput, filePath, findings) {
  const isTest = /(?:\.test\.|\.spec\.|_test\.|__tests__[\/\\]|tests?[\/\\]).*\.(?:js|ts|jsx|tsx|mjs|cjs|py|go|rs|rb|cs|java)$/i.test(filePath);
  if (!isTest) return;
  const isEdit = toolName === 'Edit' || toolName === 'edit_file' || toolName === 'replace_file_content' || toolName === 'multi_replace_file_content';
  if (!isEdit) return;

  const oldStr = toolInput.old_string || toolInput.TargetContent || '';
  const newStr = toolInput.new_string || toolInput.ReplacementContent || '';
  if (!oldStr || !newStr) return;

  const skipRe = /(?:it|test|describe|context)\.skip\s*\(|\bx(?:it|test|describe)\s*\(|@pytest\.mark\.skip|\bt\.Skip\s*\(/g;
  const assertRe = /\b(?:assert(?:\.\w+)?|expect|pytest\.raises|t\.(?:Error|Fatal)\w*)\s*\(/g;
  const testBlockRe = /\b(?:it|test|def test_|func Test)\b/g;
  const strictAssertRe = /\b(?:strictEqual|deepStrictEqual|equal|toBe|toEqual|toStrictEqual)\s*\(/g;
  const looseAssertRe = /\b(?:toBeDefined|toBeTruthy|assert\.ok)\s*\(/g;

  const skipAdded = countMatches(newStr, skipRe) > countMatches(oldStr, skipRe);
  const assertsDropped = countMatches(newStr, assertRe) < countMatches(oldStr, assertRe)
    && countMatches(newStr, testBlockRe) >= countMatches(oldStr, testBlockRe);
  const weakenedAssertions = countMatches(newStr, strictAssertRe) < countMatches(oldStr, strictAssertRe)
    && countMatches(newStr, looseAssertRe) > countMatches(oldStr, looseAssertRe);

  if (skipAdded || assertsDropped || weakenedAssertions) {
    pushTaggedFinding(
      findings,
      'test-integrity',
      '[ASC Test Integrity Alert] Test file modified (' + path.basename(filePath)
      + ') with added skips or weakened/removed assertions. Fix the underlying logic instead of weakening test assertions.',
      'block'
    );
  }
}

const DELTA_ONLY_RULES = new Set([
  'loc-delta',
  'new-file-size',
  'session-drift',
  'ladder-pulse',
  'blast-radius-checkpoint',
  'linter',
  'test-integrity',
  'dep-stdlib-dupe',
  'dep-review-dupe',
  'dep-new',
]);

function extractInlineRuleIgnores(content) {
  const ignored = new Set();
  if (!content || typeof content !== 'string') return ignored;
  const re = /(?:\/\/|\/\*|#)\s*asc-ignore:([a-z0-9_,-]+)\s*--\s*([^\r\n*]+)/gi;
  let m;
  while ((m = re.exec(content)) !== null) {
    if (!m[2] || !m[2].trim()) continue;
    m[1].split(',').forEach(function (id) {
      const clean = id.trim().toLowerCase();
      if (clean) ignored.add(clean);
    });
  }
  return ignored;
}

function inspectFileActiveRules(filePath, workspaceRoot) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size > 262144) return null;
    const content = fs.readFileSync(filePath, 'utf8');
    const root = workspaceRoot || process.cwd();
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const rawFindings = [];
    const mappedInput = { file_path: filePath, content };

    checkSecurityPatterns('Write', mappedInput, filePath, rawFindings);
    checkStubPatterns('Write', mappedInput, filePath, rawFindings);
    checkBackendResiliencePatterns('Write', mappedInput, filePath, ext, rawFindings);
    if (isUiMarkupFile(filePath, ext)) {
      checkUiSlopPatterns('Write', mappedInput, filePath, ext, rawFindings, root);
    } else if (isCodeOrDocFile(filePath, ext)) {
      checkProseAndCommentPatterns('Write', mappedInput, filePath, ext, rawFindings);
    }
    return rawFindings.map(function (item) {
      return typeof item === 'string' ? 'post-edit' : item.ruleId;
    });
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-inspect] ' + err.message + '\n');
    }
    return null;
  }
}

function evaluateSingleEdit(toolName, toolInput, workspaceRoot, options = {}) {
  const skipSessionCounter = Boolean(options.skipSessionCounter);
  const rawFilePath = toolInput.file_path || toolInput.TargetFile || toolInput.Path || toolInput.filePath || '';
  if (!rawFilePath) return { findings: [], nudge: '' };
  const root = workspaceRoot || process.cwd();
  const filePath = path.isAbsolute(rawFilePath) ? rawFilePath : path.resolve(root, rawFilePath);
  const rawFindings = [];

  const isEdit = toolName === 'Edit' || toolName === 'edit_file' || toolName === 'replace_file_content' || toolName === 'multi_replace_file_content';
  const isWrite = toolName === 'Write' || toolName === 'write_file' || toolName === 'write_to_file';
  const ext = path.extname(filePath).slice(1);

  if (!skipSessionCounter && SOURCE_EXTENSIONS.has(ext)) {
    sourceEditCount++;
    if (sourceEditCount === SESSION_DRIFT_THRESHOLD) {
      pushTaggedFinding(
        rawFindings,
        'session-drift',
        '[ASC Session Drift] ' + SESSION_DRIFT_THRESHOLD + '+ source file edits this session. '
        + 'Re-read the decision ladder before continuing: (1) Does this need to be built? '
        + '(2) Does the codebase already have this? (3) Stdlib/native? (4) Existing dependency?'
      );
    } else if (sourceEditCount > 0 && sourceEditCount % LADDER_PULSE_INTERVAL === 0) {
      pushTaggedFinding(
        rawFindings,
        'ladder-pulse',
        '[ASC] Ladder check: (1) needed? (2) exists already \u2014 reuse? '
        + '(3) stdlib/native? (4) existing dep? (5) one function? Then minimal code.'
      );
    }
  }

  if (filePath.endsWith('package.json')) checkDependencyAddition(toolName, toolInput, rawFindings);
  if (SOURCE_EXTENSIONS.has(ext)) {
    if (isEdit) {
      checkLocDelta(toolInput, filePath, rawFindings);
      if (!isTestOrCatalogFixture(filePath)) {
        trackFileEditChurn(root, filePath, { host: options.host || '' });
      }
    } else if (isWrite) {
      checkNewFileSize(toolInput, filePath, rawFindings);
    }
  }
  if (!skipSessionCounter && !isTestOrCatalogFixture(filePath) && (SOURCE_EXTENSIONS.has(ext) || isUiMarkupFile(filePath, ext))) {
    const addedLines = isEdit
      ? Math.max(0, (toolInput.new_string || toolInput.ReplacementContent || '').split('\n').length - (toolInput.old_string || toolInput.TargetContent || '').split('\n').length)
      : (isWrite ? (toolInput.content || toolInput.CodeContent || '').split('\n').length : 0);
    const br = trackTurnBlastRadius(root, filePath, addedLines, {
      fileThreshold: BLAST_RADIUS_FILE_THRESHOLD,
      locThreshold: BLAST_RADIUS_LOC_THRESHOLD,
    });
    if (br.triggered) {
      pushTaggedFinding(
        rawFindings,
        'blast-radius-checkpoint',
        '[ASC Blast Radius] Turn edited ' + br.fileCount + ' production files (+' + br.netLoc + ' net LOC). Pause at the next natural slice boundary to summarize progress and confirm direction before expanding further (unless the user explicitly approved full-run execution).',
        'advisory'
      );
    }
  }

  checkSecurityPatterns(toolName, toolInput, filePath, rawFindings);
  checkStubPatterns(toolName, toolInput, filePath, rawFindings);
  checkBackendResiliencePatterns(toolName, toolInput, filePath, ext, rawFindings);
  if (isUiMarkupFile(filePath, ext)) checkUiSlopPatterns(toolName, toolInput, filePath, ext, rawFindings, root);
  else if (isCodeOrDocFile(filePath, ext)) checkProseAndCommentPatterns(toolName, toolInput, filePath, ext, rawFindings);
  checkUniversalLinter(filePath, ext, rawFindings, root);
  checkTestTampering(toolName, toolInput, filePath, rawFindings);

  const findings = [];
  const activeRules = [];
  const targetName = path.basename(filePath);
  const host = options.host || '';
  const snippet = toolInput.new_string || toolInput.ReplacementContent || toolInput.content || toolInput.CodeContent || '';
  const inlineIgnores = extractInlineRuleIgnores(readInspectTarget(filePath, snippet));

  for (let i = 0; i < rawFindings.length; i++) {
    const item = typeof rawFindings[i] === 'string'
      ? { ruleId: 'post-edit', severity: 'advisory', message: rawFindings[i] }
      : rawFindings[i];
    if (!isProtectedSecurityRule(item.ruleId) && inlineIgnores.has(String(item.ruleId).toLowerCase())) {
      recordExplicitOverride(root, { rule: item.ruleId, target: targetName, ext, host });
      continue;
    }
    const effective = getEffectiveRuleMode(root, item.ruleId, item.severity);
    recordEvidence(root, {
      kind: 'hook_hit',
      rule: item.ruleId,
      severity: effective === 'shadow' ? 'shadow' : item.severity,
      action: effective === 'shadow' ? 'shadow' : (effective === 'block' ? 'block' : 'warn'),
      ext,
      target: targetName,
      host,
    });
    if (effective === 'shadow') {
      if (!DELTA_ONLY_RULES.has(item.ruleId)) {
        trackRecentHit(root, filePath, item.ruleId, 'shadow');
      }
      continue;
    }
    if (effective === 'disabled') continue;
    findings.push(item.message);
    activeRules.push({ ruleId: item.ruleId, severity: effective });
  }

  reconcileFileOutcomes(root, filePath, activeRules.map(function (r) { return r.ruleId; }), {
    host,
    ignoredRules: inlineIgnores,
    recheckFile: isEdit ? function (fp) { return inspectFileActiveRules(fp, root); } : null,
  });
  for (let i = 0; i < activeRules.length; i++) {
    if (!DELTA_ONLY_RULES.has(activeRules[i].ruleId)) {
      trackRecentHit(root, filePath, activeRules[i].ruleId, activeRules[i].severity);
    }
  }

  if (findings.length === 0) return { findings: [], nudge: '' };
  const nudge = '[ASC enforcement] ' + findings.join(' ') + ' Review the decision ladder before continuing.';
  return { findings, nudge };
}

function evaluateAntigravityTranscriptEdits(data) {
  const workspaceRoot = resolveWorkspaceRoot(data);
  const invNum = typeof data.invocationNum === 'number' ? data.invocationNum : 0;
  if (!data.transcriptPath || !fs.existsSync(data.transcriptPath)) {
    return { findings: [], hasBlockingFinding: false, invNum };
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
      if (s && s.type === 'USER_INPUT') lastUserInputIdx = parsedSteps.length - 1;
    } catch (_) {}
  }

  const isBugPrompt = /\b(bug|error|crash|fail(?:ing|ed|s)?|broken|500|exception|kenapa gagal|kok error|benerin)\b/i
    .test(String(data.lastUserInput || '').slice(0, 500));
  const testPathRe = /(?:\.test\.|\.spec\.|_test\.|__tests__[\/\\]|tests?[\/\\])/i;

  let priorTurnReproOrTest = false;
  for (let i = lastUserInputIdx; i < parsedSteps.length; i++) {
    const s = parsedSteps[i];
    if (!s || s.step_index >= minStep || s.type !== 'PLANNER_RESPONSE' || !Array.isArray(s.tool_calls)) continue;
    for (let j = 0; j < s.tool_calls.length; j++) {
      const tc = s.tool_calls[j];
      if (!tc) continue;
      if (tc.name === 'run_command' || tc.name === 'Bash' || tc.name === 'run_shell_command') priorTurnReproOrTest = true;
      const n = normalizeEditToolCall(tc.name, tc.args);
      if (n && n.filePath && testPathRe.test(n.filePath)) priorTurnReproOrTest = true;
    }
  }

  let sourceEditsSinceStart = 0;
  let prodEditsThisInv = 0;
  let reproOrTestThisInv = false;
  const prodFilesThisInv = new Set();
  let prodNetLocThisInv = 0;

  for (let i = 0; i < parsedSteps.length; i++) {
    const step = parsedSteps[i];
    if (!step || step.step_index < minStep || step.type !== 'PLANNER_RESPONSE' || !Array.isArray(step.tool_calls)) continue;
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
      if (testPathRe.test(norm.filePath)) reproOrTestThisInv = true;

      const ext = path.extname(norm.filePath).slice(1);
      if (SOURCE_EXTENSIONS.has(ext)) {
        sourceEditsSinceStart++;
        if (!testPathRe.test(norm.filePath)) prodEditsThisInv++;
      }
      if (!isTestOrCatalogFixture(norm.filePath) && (SOURCE_EXTENSIONS.has(ext) || isUiMarkupFile(norm.filePath, ext))) {
        prodFilesThisInv.add(norm.filePath);
        const deltaLoc = norm.canonicalTool === 'Edit'
          ? Math.max(0, String(norm.newContent || '').split('\n').length - String(norm.oldContent || '').split('\n').length)
          : String(norm.newContent || '').split('\n').length;
        prodNetLocThisInv += deltaLoc;
      }

      const mappedInput = norm.canonicalTool === 'Edit'
        ? { file_path: norm.filePath, new_string: norm.newContent, old_string: norm.oldContent }
        : { file_path: norm.filePath, content: norm.newContent };
      const res = evaluateSingleEdit(norm.canonicalTool, mappedInput, workspaceRoot, { skipSessionCounter: true, host: 'antigravity' });
      if (res.nudge) findings.push(res.nudge);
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
  if (prodFilesThisInv.size >= BLAST_RADIUS_FILE_THRESHOLD || prodNetLocThisInv >= BLAST_RADIUS_LOC_THRESHOLD) {
    findings.push('[ASC Blast Radius] Turn edited ' + prodFilesThisInv.size + ' production files (+' + prodNetLocThisInv + ' net LOC). Pause at the next natural slice boundary to summarize progress and confirm direction before expanding further (unless the user explicitly approved full-run execution).');
  }

  const criticalSecurityRe = /\[ASC Security\].*(?:SQL injection|command injection|XSS risk|arbitrary code execution|arbitrary code injection|Hardcoded AWS access key|Private key material)/i;
  const hasBlockingFinding = findings.some(function (f) {
    return f.indexOf('[ASC Card Soup Alert]') !== -1
      || f.indexOf('[ASC Shell Collision Alert]') !== -1
      || f.indexOf('[ASC Test Integrity Alert]') !== -1
      || criticalSecurityRe.test(f);
  });

  return { findings, hasBlockingFinding, invNum };
}

module.exports = {
  evaluateSingleEdit,
  evaluateAntigravityTranscriptEdits,
  inspectFileActiveRules,
};

// Zero-dependency deterministic codebase profiler with out-of-repo caching.
// Extracts architecture, naming, test placement, import edges, and dependencies read-only.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getProjectConfigDir, shouldPersistProjectStore, findGitDirs } = require('./path-util.cjs');
const { SOURCE_EXTENSIONS, FRAMEWORK_CONVENTIONAL_BASENAMES } = require('./constants.cjs');

const PROFILER_VERSION = '1.0.0';
const MAX_WALK_DEPTH = 5;
const MAX_WALK_FILES = 400;
const MAX_IMPORT_SCAN_FILES = 120;
const MAX_HEADER_LINES = 40;
const MIN_SOURCE_FILES_TO_EMIT = 3;

const IGNORE_DIRS = new Set([
  'node_modules', '.git', '.next', '.nuxt', 'dist', 'build', 'out',
  'coverage', 'vendor', 'target', '__pycache__', '.venv', 'venv',
  '.asc', '.agents', '.worktrees', 'obj', 'bin',
]);

const KNOWN_MANIFESTS = [
  'package.json', 'pyproject.toml', 'requirements.txt',
  'go.mod', 'Cargo.toml', 'composer.json',
];

const TEST_ROOT_NAMES = new Set(['tests', 'test', '__tests__', 'spec', 'specs']);
const TEST_FILE_SUFFIX_RE = /(?:\.test\.|\.spec\.|_test\.py$|_test\.go$|Test\.php$|Tests\.cs$)/i;

function isIgnoredDir(name) {
  return IGNORE_DIRS.has(name) || name.startsWith('.');
}

function walkWorkspace(root, depth, state) {
  if (depth > MAX_WALK_DEPTH || state.files.length >= MAX_WALK_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (_) {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (let i = 0; i < entries.length && state.files.length < MAX_WALK_FILES; i++) {
    const entry = entries[i];
    if (entry.isDirectory()) {
      if (isIgnoredDir(entry.name)) continue;
      walkWorkspace(path.join(root, entry.name), depth + 1, state);
    } else if (entry.isFile()) {
      state.files.push(path.join(root, entry.name));
    }
  }
}

function collectCsprojFiles(workspaceRoot) {
  const found = [];
  try {
    const entries = fs.readdirSync(workspaceRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (let i = 0; i < entries.length && found.length < 10; i++) {
      const e = entries[i];
      if (e.isFile() && e.name.endsWith('.csproj')) {
        found.push(e.name);
      } else if (e.isDirectory() && !isIgnoredDir(e.name)) {
        try {
          const sub = fs.readdirSync(path.join(workspaceRoot, e.name), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
          for (let j = 0; j < sub.length && found.length < 10; j++) {
            if (sub[j].isFile() && sub[j].name.endsWith('.csproj')) {
              found.push(e.name + '/' + sub[j].name);
            }
          }
        } catch (err) {
          if (process.env.ASC_DEBUG === '1') process.stderr.write('[asc-profiler] csproj subdir read failed: ' + err.message + '\n');
        }
      }
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') process.stderr.write('[asc-profiler] csproj scan failed: ' + err.message + '\n');
  }
  return found;
}

function computeFingerprint(workspaceRoot) {
  const parts = [];
  const { gitDir } = findGitDirs(workspaceRoot);
  const headPath = gitDir ? path.join(gitDir, 'HEAD') : path.join(workspaceRoot, '.git', 'HEAD');
  try {
    if (fs.existsSync(headPath)) {
      parts.push('HEAD:' + fs.readFileSync(headPath, 'utf8').trim());
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') process.stderr.write('[asc-profiler] HEAD read failed: ' + err.message + '\n');
  }

  try {
    const topEntries = fs.readdirSync(workspaceRoot).filter((n) => !n.startsWith('.')).sort().slice(0, 40);
    parts.push('TOP:' + topEntries.join(','));
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') process.stderr.write('[asc-profiler] top entries failed: ' + err.message + '\n');
  }

  const manifestCandidates = [...KNOWN_MANIFESTS, ...collectCsprojFiles(workspaceRoot)];
  for (let i = 0; i < manifestCandidates.length; i++) {
    const mp = path.join(workspaceRoot, manifestCandidates[i]);
    try {
      if (fs.existsSync(mp)) {
        const st = fs.statSync(mp);
        parts.push(manifestCandidates[i] + ':' + st.size + ':' + Math.round(st.mtimeMs));
      }
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') process.stderr.write('[asc-profiler] manifest stat failed: ' + err.message + '\n');
    }
  }

  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16);
}

function detectNamingCase(stem) {
  if (!stem || stem.length < 2) return null;
  if (stem.includes('-')) return 'kebab-case';
  if (stem.includes('_')) return 'snake_case';
  if (/^[A-Z][a-zA-Z0-9]+$/.test(stem)) return 'PascalCase';
  if (/^[a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*$/.test(stem)) return 'camelCase';
  return null;
}

function classifyLayer(relPath) {
  const parts = relPath.split('/');
  if (parts.length <= 1) return 'root';
  if ((parts[0] === 'src' || parts[0] === 'lib' || parts[0] === 'app') && parts.length >= 3) {
    return parts[0] + '/' + parts[1];
  }
  return parts[0];
}

function isTestFile(relPath) {
  const lower = relPath.toLowerCase();
  const base = path.basename(relPath);
  const firstSeg = lower.split('/')[0];
  return TEST_ROOT_NAMES.has(firstSeg) || TEST_FILE_SUFFIX_RE.test(base);
}

function extractTestSuffix(basename) {
  const m = basename.match(/(\.(?:test|spec)\.[a-z0-9]+|_test\.(?:py|go)|Test\.php|Tests\.cs)$/i);
  return m ? m[1] : null;
}

function resolveImportLayer(fromFile, spec, workspaceRoot) {
  if (!spec) return null;
  if (spec.startsWith('./') || spec.startsWith('../')) {
    const absTarget = path.resolve(path.dirname(fromFile), spec);
    const relTarget = path.relative(workspaceRoot, absTarget).replace(/\\/g, '/');
    if (!relTarget || relTarget.startsWith('..')) return null;
    return classifyLayer(relTarget);
  }
  if (spec.startsWith('@/') || spec.startsWith('~/')) {
    const trimmed = spec.slice(2);
    const candidate = fs.existsSync(path.join(workspaceRoot, 'src', trimmed))
      ? 'src/' + trimmed
      : trimmed;
    return classifyLayer(candidate);
  }
  if (spec.startsWith('crate::')) {
    const seg = spec.slice(7).split('::')[0];
    return seg ? 'src/' + seg : null;
  }
  return null;
}

function scanRelativeImports(sourceFiles, workspaceRoot) {
  const edgeCounts = Object.create(null);
  const importRes = [
    /(?:^|\n)\s*import\s+[\s\S]{1,120}?\s+from\s+['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /(?:^|\n)\s*from\s+(\.[A-Za-z0-9_.]+)\s+import\b/g,
    /(?:^|\n)\s*use\s+(crate::[A-Za-z0-9_:]+)/g,
  ];

  const limit = Math.min(sourceFiles.length, MAX_IMPORT_SCAN_FILES);
  for (let i = 0; i < limit; i++) {
    const item = sourceFiles[i];
    if (isTestFile(item.relPath)) continue;
    let head = '';
    try {
      head = fs.readFileSync(item.absPath, 'utf8').split(/\r?\n/, MAX_HEADER_LINES).join('\n');
    } catch (_) {
      continue;
    }
    const fromLayer = classifyLayer(item.relPath);
    for (let r = 0; r < importRes.length; r++) {
      const re = importRes[r];
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(head)) !== null) {
        let rawSpec = m[1];
        if (rawSpec.startsWith('.') && !rawSpec.startsWith('./') && !rawSpec.startsWith('../')) {
          rawSpec = './' + rawSpec.replace(/^\.+/, '').replace(/\./g, '/');
        }
        const toLayer = resolveImportLayer(item.absPath, rawSpec, workspaceRoot);
        if (!toLayer || toLayer === fromLayer || toLayer === 'root') continue;
        const key = fromLayer + ' -> ' + toLayer;
        edgeCounts[key] = (edgeCounts[key] || 0) + 1;
      }
    }
  }

  return Object.entries(edgeCounts)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([edge, count]) => ({ edge, count }));
}

function collectManifestDependencies(workspaceRoot, manifests) {
  const deps = new Set();
  if (manifests.includes('package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'package.json'), 'utf8'));
      Object.keys(pkg.dependencies || {}).sort().forEach((d) => deps.add(d));
    } catch (_) {}
  }
  if (manifests.includes('requirements.txt')) {
    try {
      const lines = fs.readFileSync(path.join(workspaceRoot, 'requirements.txt'), 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const clean = lines[i].trim();
        if (!clean || clean.startsWith('#') || clean.startsWith('-')) continue;
        const m = clean.match(/^([A-Za-z0-9_.-]+)/);
        if (m) deps.add(m[1]);
      }
    } catch (_) {}
  }
  if (manifests.includes('go.mod')) {
    try {
      const lines = fs.readFileSync(path.join(workspaceRoot, 'go.mod'), 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^\s*(?:require\s+)?([^\s/]+\/[^\s]+)\s+v\d/);
        if (m) deps.add(path.basename(m[1]));
      }
    } catch (_) {}
  }
  if (manifests.includes('Cargo.toml')) {
    try {
      const raw = fs.readFileSync(path.join(workspaceRoot, 'Cargo.toml'), 'utf8');
      const sec = raw.match(/\[dependencies\]([\s\S]*?)(?:\n\[|$)/);
      if (sec) {
        const depRe = /^\s*([A-Za-z0-9_-]+)\s*=/gm;
        let m;
        while ((m = depRe.exec(sec[1])) !== null) deps.add(m[1]);
      }
    } catch (_) {}
  }
  return Array.from(deps).sort().slice(0, 12);
}

function formatCodebaseProfileSummary(profile) {
  if (!profile || !Array.isArray(profile.languages) || profile.languages.length === 0) {
    return '';
  }
  const lines = ['[ASC Codebase Profile — match repository conventions]'];
  lines.push(
    'Stack: ' + profile.languages.join(', ')
    + (profile.manifests.length > 0 ? ' | Manifests: ' + profile.manifests.join(', ') : '')
  );
  if (profile.directories.length > 0) {
    lines.push('Layers: ' + profile.directories.join(', '));
  }
  if (profile.importEdges.length > 0) {
    lines.push('Import flow: ' + profile.importEdges.map((e) => e.edge + ' (' + e.count + ')').join(', '));
  }
  const testDesc = profile.testConvention.placement === 'none'
    ? 'none detected'
    : profile.testConvention.placement
      + (profile.testConvention.dominantSuffix ? ' (' + profile.testConvention.dominantSuffix + ')' : '');
  lines.push('Naming: ' + profile.namingStyle + ' | Tests: ' + testDesc);
  if (profile.dependencies.length > 0) {
    lines.push('Runtime deps: ' + profile.dependencies.join(', '));
  }

  let out = lines.join('\n');
  if (out.length > 700) {
    out = out.slice(0, 697) + '...';
  }
  return out;
}

function buildDominantTestInfo(testFiles) {
  if (testFiles.length === 0) {
    return { placement: 'none', roots: [], dominantSuffix: null };
  }
  let inTestRoot = 0;
  let colocated = 0;
  const rootSet = new Set();
  const suffixCounts = Object.create(null);

  for (let i = 0; i < testFiles.length; i++) {
    const rel = testFiles[i];
    const firstSeg = rel.split('/')[0];
    if (TEST_ROOT_NAMES.has(firstSeg.toLowerCase())) {
      inTestRoot += 1;
      rootSet.add(firstSeg);
    } else {
      colocated += 1;
    }
    const suffix = extractTestSuffix(path.basename(rel));
    if (suffix) suffixCounts[suffix] = (suffixCounts[suffix] || 0) + 1;
  }

  let placement = 'mixed';
  if (inTestRoot > 0 && colocated === 0) placement = 'separate';
  else if (colocated > 0 && inTestRoot === 0) placement = 'colocated';

  const topSuffix = Object.entries(suffixCounts)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))[0];

  return {
    placement,
    roots: Array.from(rootSet).sort(),
    dominantSuffix: topSuffix ? topSuffix[0] : null,
  };
}

/**
 * Scans repository conventions deterministically with out-of-repo fingerprint caching.
 * @param {string} workspaceRoot Target workspace root path.
 * @param {Object} [options]
 * @param {boolean} [options.force] Bypass fingerprint cache when true.
 * @param {boolean} [options.writeCache] Persist codebase-profile.json out-of-repo (default true).
 */
function scanCodebaseProfile(workspaceRoot, options = {}) {
  if (!workspaceRoot || !fs.existsSync(workspaceRoot)) {
    return { version: PROFILER_VERSION, formatted: '', fromCache: false, sourceFileCount: 0 };
  }

  const root = path.resolve(workspaceRoot);
  const fingerprint = computeFingerprint(root);
  const cachePath = path.join(getProjectConfigDir(root), 'codebase-profile.json');

  if (!options.force && fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (cached && cached.version === PROFILER_VERSION && cached.fingerprint === fingerprint) {
        return Object.assign({}, cached, { fromCache: true, cachePath });
      }
    } catch (_) {}
  }

  const state = { files: [] };
  walkWorkspace(root, 0, state);

  const manifests = [];
  const sourceFiles = [];
  const testFiles = [];
  const langCounts = Object.create(null);
  const layerCounts = Object.create(null);
  const caseCounts = Object.create(null);

  for (let i = 0; i < state.files.length; i++) {
    const absPath = state.files[i];
    const relPath = path.relative(root, absPath).replace(/\\/g, '/');
    const base = path.basename(relPath);
    if (KNOWN_MANIFESTS.includes(base) || base.endsWith('.csproj')) {
      if (!manifests.includes(base)) manifests.push(base);
    }

    const ext = path.extname(base).slice(1).toLowerCase();
    if (!SOURCE_EXTENSIONS.has(ext)) continue;

    sourceFiles.push({ absPath, relPath, base, ext });
    langCounts[ext] = (langCounts[ext] || 0) + 1;

    if (isTestFile(relPath)) {
      testFiles.push(relPath);
    } else {
      const layer = classifyLayer(relPath);
      if (layer !== 'root') layerCounts[layer] = (layerCounts[layer] || 0) + 1;
      if (!FRAMEWORK_CONVENTIONAL_BASENAMES.has(base)) {
        const stem = path.basename(base, '.' + ext);
        const style = detectNamingCase(stem);
        if (style) caseCounts[style] = (caseCounts[style] || 0) + 1;
      }
    }
  }

  if (sourceFiles.length < MIN_SOURCE_FILES_TO_EMIT) {
    return {
      version: PROFILER_VERSION,
      fingerprint,
      sourceFileCount: sourceFiles.length,
      languages: [],
      manifests: manifests.sort(),
      directories: [],
      importEdges: [],
      namingStyle: 'unknown',
      testConvention: { placement: 'none', roots: [], dominantSuffix: null },
      dependencies: [],
      formatted: '',
      fromCache: false,
      cachePath,
    };
  }

  const languages = Object.entries(langCounts)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([ext]) => ext);

  const directories = Object.entries(layerCounts)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([dir]) => dir);

  const sortedCases = Object.entries(caseCounts)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
  let namingStyle = 'mixed';
  if (sortedCases.length === 1) {
    namingStyle = sortedCases[0][0];
  } else if (sortedCases.length > 1) {
    const total = sortedCases.reduce((sum, [, c]) => sum + c, 0);
    if (sortedCases[0][1] / total >= 0.6) namingStyle = sortedCases[0][0];
  }

  const profile = {
    version: PROFILER_VERSION,
    fingerprint,
    sourceFileCount: sourceFiles.length,
    languages,
    manifests: manifests.sort(),
    directories,
    importEdges: scanRelativeImports(sourceFiles, root),
    namingStyle,
    testConvention: buildDominantTestInfo(testFiles),
    dependencies: collectManifestDependencies(root, manifests),
    formatted: '',
    fromCache: false,
    cachePath,
  };
  profile.formatted = formatCodebaseProfileSummary(profile);

  if (options.writeCache !== false && shouldPersistProjectStore(root)) {
    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      const serializable = Object.assign({}, profile);
      delete serializable.fromCache;
      delete serializable.cachePath;
      fs.writeFileSync(cachePath, JSON.stringify(serializable, null, 2), 'utf8');
    } catch (_) {}
  }

  return profile;
}

module.exports = {
  scanCodebaseProfile,
  formatCodebaseProfileSummary,
};

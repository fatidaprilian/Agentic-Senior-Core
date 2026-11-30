// Zero-dependency project profile detector and out-of-repo config store.
// Reads repository context read-only without mutating shared/team workspaces.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { getProjectConfigDir, findGitDirs, findGitCommonDir } = require('./path-util.cjs');

const DESIGN_SYSTEM_PACKAGES = [
  '@mui/material',
  'antd',
  '@chakra-ui/react',
  '@mantine/core',
  'primevue',
];

function existsAny(root, candidates) {
  for (let i = 0; i < candidates.length; i++) {
    if (fs.existsSync(path.join(root, candidates[i]))) return true;
  }
  return false;
}

function hasDesignSystemSignal(root) {
  if (fs.existsSync(path.join(root, 'components.json'))) return true;
  try {
    const pkgPath = path.join(root, 'package.json');
    if (!fs.existsSync(pkgPath)) return false;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const deps = Object.assign({}, pkg.dependencies || {}, pkg.devDependencies || {});
    return DESIGN_SYSTEM_PACKAGES.some((name) => Boolean(deps[name]));
  } catch (_) {
    return false;
  }
}

const BOT_AUTHOR_RE = /(?:\[bot\]|dependabot|renovate|github-actions|semantic-release-bot|noreply@anthropic\.com|noreply@openai\.com|^bot@|\bkiro[- ]?agent\b|\bclaude(?:\s+code)?\b|copilot-swe-agent|cursoragent|devin-ai|coderabbit|sweep-ai|\bopenhands\b)/i;
const GENERIC_AUTHOR_NAMES = new Set(['dev', 'developer', 'user', 'admin', 'root', 'git', 'author', 'unknown', 'me', 'owner']);
const repoContextCache = new Map();

const STRONG_TEAM_SIGNALS = new Set(['multi-author-git', 'codeowners', 'pr-template']);
const WEAK_TEAM_SIGNALS = new Set(['team-git-hooks', 'repo-agent-rules', 'design-system']);

const CODEOWNERS_MARKERS = ['.github/CODEOWNERS', 'CODEOWNERS', '.gitlab/CODEOWNERS'];
const PR_TEMPLATE_MARKERS = [
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/pull_request_template.md',
  '.github/PULL_REQUEST_TEMPLATE',
  '.gitlab/merge_request_templates',
];
const TEAM_HOOK_MARKERS = ['.husky', 'lefthook.yml', '.lefthook.yml', '.pre-commit-config.yaml'];
const AGENT_RULE_MARKERS = ['AGENTS.md', 'CLAUDE.md', '.cursor/rules', '.github/copilot-instructions.md'];

function statSignature(targetPath) {
  try {
    const st = fs.statSync(targetPath);
    return st.mtimeMs + ':' + st.size;
  } catch (err) {
    if (process.env.ASC_DEBUG === '1' && err && err.code !== 'ENOENT') {
      process.stderr.write('[asc-profile] stat failed: ' + err.message + '\n');
    }
    return '0';
  }
}

function buildRepoFingerprint(root) {
  const markers = [
    'package.json',
    'components.json',
    '.mailmap',
    ...CODEOWNERS_MARKERS,
    ...PR_TEMPLATE_MARKERS,
    ...TEAM_HOOK_MARKERS,
    ...AGENT_RULE_MARKERS,
  ];
  const parts = markers.map((rel) => rel + ':' + statSignature(path.join(root, rel)));

  const { gitDir, commonDir } = findGitDirs(root);
  if (gitDir) {
    parts.push('git:HEAD:' + statSignature(path.join(gitDir, 'HEAD')));
    parts.push('git:logs/HEAD:' + statSignature(path.join(gitDir, 'logs', 'HEAD')));
    parts.push('git:index:' + statSignature(path.join(gitDir, 'index')));
    try {
      const headRaw = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
      if (headRaw.startsWith('ref:')) {
        const refRel = headRaw.slice(4).trim();
        parts.push('git:' + refRel + ':' + statSignature(path.join(gitDir, refRel)));
        if (commonDir && commonDir !== gitDir) {
          parts.push('common:' + refRel + ':' + statSignature(path.join(commonDir, refRel)));
        }
      }
    } catch (err) {
      if (process.env.ASC_DEBUG === '1' && err && err.code !== 'ENOENT') {
        process.stderr.write('[asc-profile] git HEAD read failed: ' + err.message + '\n');
      }
    }
  }
  if (commonDir) {
    parts.push('common:packed-refs:' + statSignature(path.join(commonDir, 'packed-refs')));
    parts.push('common:config:' + statSignature(path.join(commonDir, 'config')));
  }
  return parts.join('|');
}

function inspectGitAuthorHistory(root) {
  const empty = { hasGitHistory: false, humanCommitCount: 0, distinctHumanAuthors: 0, isMultiAuthor: false };
  if (!findGitCommonDir(root)) return empty;
  try {
    const out = execFileSync('git', ['log', '-n', '100', '--format=%aN|%aE'], {
      cwd: root,
      stdio: 'pipe',
      timeout: 500,
    }).toString('utf8');
    const lines = out.split(/\r?\n/).filter(Boolean);
    const nonNoreplyByName = new Set();
    const parsedAuthors = [];

    for (let i = 0; i < lines.length; i++) {
      const sep = lines[i].lastIndexOf('|');
      const name = (sep >= 0 ? lines[i].slice(0, sep) : lines[i]).trim().toLowerCase();
      const email = (sep >= 0 ? lines[i].slice(sep + 1) : '').trim().toLowerCase();
      if (!email && !name) continue;
      if (BOT_AUTHOR_RE.test(name) || BOT_AUTHOR_RE.test(email)) continue;
      parsedAuthors.push({ name, email });
      if (email && !email.endsWith('@users.noreply.github.com') && name) {
        nonNoreplyByName.add(name);
      }
    }

    const identities = new Set();
    for (let i = 0; i < parsedAuthors.length; i++) {
      const { name, email } = parsedAuthors[i];
      if (name && !GENERIC_AUTHOR_NAMES.has(name)) {
        identities.add('name:' + name);
      } else if (email && !email.endsWith('@users.noreply.github.com')) {
        identities.add(email);
      } else if (email.endsWith('@users.noreply.github.com')) {
        if (name && nonNoreplyByName.has(name)) continue;
        identities.add(name ? 'name:' + name : email);
      } else if (name) {
        identities.add('name:' + name);
      }
    }
    return {
      hasGitHistory: parsedAuthors.length > 0,
      humanCommitCount: parsedAuthors.length,
      distinctHumanAuthors: identities.size,
      isMultiAuthor: identities.size >= 2,
    };
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-profile] git log inspection failed: ' + err.message + '\n');
    }
    return empty;
  }
}

function classifyRepoProfile(signals, gitHistory = {}) {
  if (signals.some((s) => STRONG_TEAM_SIGNALS.has(s))) {
    return 'team-guest';
  }
  const weakCount = signals.filter((s) => WEAK_TEAM_SIGNALS.has(s)).length;
  const provenSingleAuthor = Boolean(
    gitHistory.hasGitHistory &&
    gitHistory.distinctHumanAuthors === 1 &&
    gitHistory.humanCommitCount >= 5
  );
  if (weakCount >= 3 && !provenSingleAuthor) {
    return 'team-guest';
  }
  return 'solo';
}

function detectRepoContext(workspaceRoot) {
  const root = path.resolve(workspaceRoot || process.cwd());
  const signals = [];

  if (!fs.existsSync(root)) {
    return { detectedProfile: 'solo', signals };
  }

  const fingerprint = buildRepoFingerprint(root);
  const cached = repoContextCache.get(root);
  if (cached && cached.fingerprint === fingerprint) {
    return cached.value;
  }

  if (existsAny(root, CODEOWNERS_MARKERS)) {
    signals.push('codeowners');
  }
  if (existsAny(root, PR_TEMPLATE_MARKERS)) {
    signals.push('pr-template');
  }
  if (existsAny(root, TEAM_HOOK_MARKERS)) {
    signals.push('team-git-hooks');
  }
  if (existsAny(root, AGENT_RULE_MARKERS)) {
    signals.push('repo-agent-rules');
  }
  if (hasDesignSystemSignal(root)) {
    signals.push('design-system');
  }
  const gitHistory = inspectGitAuthorHistory(root);
  if (gitHistory.isMultiAuthor) {
    signals.push('multi-author-git');
  }

  const detectedProfile = classifyRepoProfile(signals, gitHistory);

  const result = { detectedProfile, signals };
  repoContextCache.set(root, { fingerprint, value: result });
  if (repoContextCache.size > 128) {
    const firstKey = repoContextCache.keys().next().value;
    if (firstKey) repoContextCache.delete(firstKey);
  }
  return result;
}

function loadProjectConfig(workspaceRoot) {
  const root = path.resolve(workspaceRoot || process.cwd());
  const candidates = [
    path.join(getProjectConfigDir(root), 'config.json'),
    path.join(root, '.asc', 'config.json'),
  ];
  for (let i = 0; i < candidates.length; i++) {
    try {
      if (fs.existsSync(candidates[i])) {
        const parsed = JSON.parse(fs.readFileSync(candidates[i], 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return { path: candidates[i], config: parsed };
        }
      }
    } catch (_) {}
  }
  return { path: null, config: {} };
}

function resolveProjectProfile(workspaceRoot) {
  const root = path.resolve(workspaceRoot || process.cwd());
  const { detectedProfile, signals } = detectRepoContext(root);
  const loaded = loadProjectConfig(root);
  const cfg = loaded.config || {};

  const manualOverride = (cfg.profile === 'team-guest' || cfg.profile === 'solo')
    ? cfg.profile
    : null;
  const effectiveProfile = manualOverride || detectedProfile;
  const profileMismatch = Boolean(manualOverride && manualOverride !== detectedProfile);

  const isTeam = effectiveProfile === 'team-guest';
  const ui = Object.assign(
    {
      aestheticSlopChecks: !isTeam,
      copyAudit: 'advisory',
      i18nAware: true,
    },
    cfg.ui && typeof cfg.ui === 'object' ? cfg.ui : {}
  );

  if (process.env.ASC_COPY_AUDIT_MODE === 'block' || process.env.ASC_COPY_AUDIT_MODE === 'advisory' || process.env.ASC_COPY_AUDIT_MODE === 'off') {
    ui.copyAudit = process.env.ASC_COPY_AUDIT_MODE;
  }

  const dependencies = Object.assign(
    { reviewTierMode: 'advisory' },
    cfg.dependencies && typeof cfg.dependencies === 'object' ? cfg.dependencies : {}
  );

  const hooks = Object.assign(
    { gitHookMode: 'off', ladderPulseOnlyOnEdit: true, scopeDrift: 'warn' },
    cfg.hooks && typeof cfg.hooks === 'object' ? cfg.hooks : {}
  );

  const envScopeDrift = process.env.ASC_SCOPE_DRIFT_MODE;
  if (envScopeDrift === 'warn' || envScopeDrift === 'advisory' || envScopeDrift === 'off') {
    hooks.scopeDrift = envScopeDrift;
  }

  return {
    profile: effectiveProfile,
    detectedProfile,
    manualOverride,
    profileMismatch,
    signals,
    configPath: loaded.path,
    effectiveConfigPath: path.join(getProjectConfigDir(root), 'config.json'),
    ui,
    dependencies,
    hooks,
  };
}

function saveProjectConfig(workspaceRoot, updaterOrPartial) {
  const root = path.resolve(workspaceRoot || process.cwd());
  const targetDir = getProjectConfigDir(root);
  const targetPath = path.join(targetDir, 'config.json');
  let existing = {};
  try {
    if (fs.existsSync(targetPath)) {
      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed;
      }
    }
  } catch (_) {}

  const next = typeof updaterOrPartial === 'function'
    ? updaterOrPartial(existing)
    : Object.assign({}, existing, updaterOrPartial);

  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(targetPath, JSON.stringify(next, null, 2), 'utf8');
  return { path: targetPath, config: next };
}

function addAllowedDependency(workspaceRoot, depName) {
  const cleanDep = String(depName || '').trim();
  if (!cleanDep) throw new Error('Dependency name is required');
  const root = path.resolve(workspaceRoot || process.cwd());
  const targetDir = getProjectConfigDir(root);
  const targetPath = path.join(targetDir, 'dependency-allowlist.json');
  let data = { allowedDependencies: [], allowedRepositories: [] };
  try {
    if (fs.existsSync(targetPath)) {
      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        data = Object.assign(data, parsed);
      }
    }
  } catch (_) {}

  if (!Array.isArray(data.allowedDependencies)) data.allowedDependencies = [];
  if (!data.allowedDependencies.includes(cleanDep)) {
    data.allowedDependencies.push(cleanDep);
  }

  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(targetPath, JSON.stringify(data, null, 2), 'utf8');
  return { path: targetPath, allowlist: data };
}

module.exports = {
  classifyRepoProfile,
  detectRepoContext,
  loadProjectConfig,
  saveProjectConfig,
  resolveProjectProfile,
  addAllowedDependency,
};

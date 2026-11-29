// Zero-dependency project profile detector and out-of-repo config store.
// Reads repository context read-only without mutating shared/team workspaces.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { getProjectConfigDir } = require('./path-util.cjs');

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

const BOT_AUTHOR_RE = /(?:\[bot\]|dependabot|renovate|github-actions|semantic-release-bot|noreply@anthropic\.com|noreply@openai\.com)/i;
const repoContextCache = new Map();

function buildRepoFingerprint(root) {
  const markers = [
    '.git/HEAD',
    '.git/logs/HEAD',
    '.git/index',
    '.git/packed-refs',
    'package.json',
    '.github/CODEOWNERS',
    'CODEOWNERS',
    '.husky',
    'AGENTS.md',
    'CLAUDE.md',
    'components.json',
  ];
  try {
    const headRaw = fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8').trim();
    if (headRaw.startsWith('ref:')) {
      markers.push('.git/' + headRaw.slice(4).trim());
    }
  } catch (_) {}
  const parts = [];
  for (let i = 0; i < markers.length; i++) {
    try {
      const st = fs.statSync(path.join(root, markers[i]));
      parts.push(markers[i] + ':' + st.mtimeMs + ':' + st.size);
    } catch (_) {
      parts.push(markers[i] + ':0');
    }
  }
  return parts.join('|');
}

function hasMultiAuthorGitHistory(root) {
  if (!fs.existsSync(path.join(root, '.git'))) return false;
  try {
    const out = execFileSync('git', ['log', '-n', '25', '--format=%an|%ae'], {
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
      if (email && !email.endsWith('@users.noreply.github.com')) {
        identities.add(email);
      } else if (email.endsWith('@users.noreply.github.com')) {
        if (name && nonNoreplyByName.has(name)) continue;
        identities.add(name ? 'name:' + name : email);
      } else if (name) {
        identities.add('name:' + name);
      }
    }
    return identities.size >= 2;
  } catch (_) {
    return false;
  }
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

  if (existsAny(root, ['.github/CODEOWNERS', 'CODEOWNERS', '.gitlab/CODEOWNERS'])) {
    signals.push('codeowners');
  }
  if (existsAny(root, ['.husky', 'lefthook.yml', '.lefthook.yml', '.pre-commit-config.yaml'])) {
    signals.push('team-git-hooks');
  }
  if (existsAny(root, ['AGENTS.md', 'CLAUDE.md', '.cursor/rules', '.github/copilot-instructions.md'])) {
    signals.push('repo-agent-rules');
  }
  if (hasDesignSystemSignal(root)) {
    signals.push('design-system');
  }
  if (hasMultiAuthorGitHistory(root)) {
    signals.push('multi-author-git');
  }

  const detectedProfile = (
    signals.includes('multi-author-git') ||
    signals.includes('codeowners') ||
    signals.length >= 2
  ) ? 'team-guest' : 'solo';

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

  const effectiveProfile = (cfg.profile === 'team-guest' || cfg.profile === 'solo')
    ? cfg.profile
    : detectedProfile;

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
  detectRepoContext,
  loadProjectConfig,
  saveProjectConfig,
  resolveProjectProfile,
  addAllowedDependency,
};

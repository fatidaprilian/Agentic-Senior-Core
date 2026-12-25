import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { installGlobalGitPreCommitHook } from './git-hook-generator.mjs';
import { buildCursorHooksConfig } from './adapter.mjs';

const currentFilePath = fileURLToPath(import.meta.url);
const currentDirectoryPath = path.dirname(currentFilePath);
const REPOSITORY_ROOT = path.resolve(currentDirectoryPath, '..', '..', '..');

const ASC_MARKER = '# Agentic Senior Core';

function resolveHome(homeDir) {
  return homeDir || os.homedir();
}

export function vscodeUserPromptsDirectory(homeDir = os.homedir(), env = process.env) {
  const home = resolveHome(homeDir);
  if (process.platform === 'win32') {
    return path.join(env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'Code', 'User', 'prompts');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Code', 'User', 'prompts');
  }
  return path.join(home, '.config', 'Code', 'User', 'prompts');
}

const GLOBAL_TARGETS = {
  antigravity: {
    label: 'Google Antigravity (2.0, IDE, CLI)',
    kind: 'antigravity-ide',
    pluginSourcePath: '.agents/plugins/agentic-senior-core',
    rulesSourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    pluginTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.gemini', 'config', 'plugins', 'agentic-senior-core'),
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.gemini', 'config', 'plugins', 'agentic-senior-core'),
    note: 'Plugin bundle (rules + skills) in ~/.gemini/config/plugins/.',
  },
  claude: {
    label: 'Claude Code',
    kind: 'claude-global',
    pluginSourcePath: '.agents/plugins/agentic-senior-core',
    pluginTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.claude', 'skills', 'agentic-senior-core'),
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.claude', 'skills', 'agentic-senior-core'),
    note: 'Installs skills-directory plugin (rules, skills, and hooks) to ~/.claude/skills/agentic-senior-core/.',
  },
  codex: {
    label: 'Codex CLI / Extension',
    kind: 'codex-global',
    rulesSourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    pluginSourcePath: '.agents/plugins',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.codex', 'AGENTS.md'),
    pluginTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.agents', 'plugins'),
    note: 'Installs global rules to ~/.codex/AGENTS.md and plugin bundle with $PLUGIN_ROOT hooks.',
  },
  cursor: {
    label: 'Cursor',
    kind: 'cursor-global',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.cursor', 'hooks.json'),
    note: 'Installs user-level ~/.cursor/hooks.json across projects (User Rules stay manual in Cursor Settings).',
  },
  cline: {
    label: 'Cline',
    kind: 'file',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), 'Documents', 'Cline', 'Rules', 'agentic-senior-core.md'),
    note: 'Toggleable in the Cline rules panel.',
  },
  roo: {
    label: 'Roo Code',
    kind: 'roo-global',
    rulesSourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    skillsSourcePath: '.agents/plugins/agentic-senior-core/skills',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.roo', 'rules', 'agentic-senior-core.md'),
    skillsTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.roo', 'skills'),
    note: 'Installs global rules to ~/.roo/rules/ and skills to ~/.roo/skills/.',
  },
  kilocode: {
    label: 'Kilo Code',
    kind: 'kilo-global',
    rulesSourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    pluginSourcePath: 'lib/kilo-plugin/agentic-senior-core.js',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.config', 'kilo', 'rules', 'agentic-senior-core.md'),
    legacyTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.kilocode', 'rules', 'agentic-senior-core.md'),
    pluginTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.config', 'kilo', 'plugin', 'agentic-senior-core.js'),
    note: 'Installs global plugin to ~/.config/kilo/plugin/ and rules to ~/.config/kilo/rules/.',
  },
  opencode: {
    label: 'OpenCode',
    kind: 'opencode-global',
    rulesSourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    pluginSourcePath: 'lib/opencode-plugin/agentic-senior-core.js',
    skillsSourcePath: '.agents/plugins/agentic-senior-core/skills',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.config', 'opencode', 'AGENTS.md'),
    pluginTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.config', 'opencode', 'plugins', 'agentic-senior-core.js'),
    skillsTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.config', 'opencode', 'skills'),
    note: 'Installs global rules to ~/.config/opencode/AGENTS.md, plugin to plugins/, and skills.',
  },
  kiro: {
    label: 'Kiro',

    kind: 'file',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.kiro', 'steering', 'agentic-senior-core.md'),
    note: 'Global steering has known loading bugs in some Kiro builds; fall back to asc adapter --kiro if rules are not picked up.',
  },
  openhands: {
    label: 'OpenHands',
    kind: 'file',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.openhands', 'microagents', 'agentic-senior-core.md'),
    note: 'Works in CLI/headless/dev modes. Docker runs need the directory mounted.',
  },
  windsurf: {
    label: 'Windsurf / Devin Desktop',
    kind: 'windsurf-global',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    targetPath: (home = os.homedir()) => path.join(resolveHome(home), '.windsurf', 'rules', 'agentic-senior-core.md'),
    legacyTargetPath: (home = os.homedir()) => path.join(resolveHome(home), '.codeium', 'windsurf', 'memories', 'global_rules.md'),
    note: 'Writes to modern ~/.windsurf/rules/ and legacy ~/.codeium/windsurf/memories/.',
  },
  copilot: {
    label: 'GitHub Copilot (VS Code)',
    kind: 'copilot-user-instructions',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    targetPath: (home = os.homedir(), env = process.env) => path.join(vscodeUserPromptsDirectory(home, env), 'agentic-senior-core.instructions.md'),
    note: 'Installs into the VS Code default profile. Other profiles need their own copy.',
  },
};

const MANUAL_TARGETS = [
  { label: 'Cursor Rules', hint: 'Settings > Rules > User Rules: paste .agents/plugins/agentic-senior-core/rules/agentic-senior-core.md (hooks install via asc global --cursor).' },
  { label: 'Zed', hint: 'Rules Library (Agent Panel): create a rule from .agents/plugins/agentic-senior-core/rules/agentic-senior-core.md and mark it as default (paper clip icon).' },
  { label: 'Continue', hint: 'Global config.yaml: add a rules block referencing .agents/plugins/agentic-senior-core/rules/agentic-senior-core.md content.' },
  { label: 'Aider', hint: `~/.aider.conf.yml: add "read: ${path.join(REPOSITORY_ROOT, '.agents', 'plugins', 'agentic-senior-core', 'rules', 'agentic-senior-core.md')}" (absolute path auto-updates with npm).` },
];

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function hasAscMarker(filePath, marker = ASC_MARKER) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return content.includes(marker);
  } catch {
    return false;
  }
}

async function copyDirRecursive(src, dest, ignoreNames = []) {
  await fs.mkdir(dest, { recursive: true });
  const srcEntries = await fs.readdir(src, { withFileTypes: true });
  const srcNames = srcEntries.map(e => e.name);

  // Prune stale files or directories in dest that no longer exist in src
  const destEntries = await fs.readdir(dest, { withFileTypes: true });
  for (const destEntry of destEntries) {
    if (ignoreNames.includes(destEntry.name)) continue;
    if (!srcNames.includes(destEntry.name)) {
      const destPath = path.join(dest, destEntry.name);
      await fs.rm(destPath, { recursive: true, force: true });
    }
  }

  for (const entry of srcEntries) {
    if (ignoreNames.includes(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath, ignoreNames);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function copyOwnedSubdirs(srcParent, destParent, ignoreNames = []) {
  await fs.mkdir(destParent, { recursive: true });
  const entries = await fs.readdir(srcParent, { withFileTypes: true });
  const ownedNames = new Set(
    entries.filter((e) => e.isDirectory() && !ignoreNames.includes(e.name)).map((e) => e.name)
  );
  // Prune stale ASC-owned skill folders removed or renamed upstream while keeping user custom skills intact
  const destEntries = await fs.readdir(destParent, { withFileTypes: true });
  for (const destEntry of destEntries) {
    if (!destEntry.isDirectory()) continue;
    if ((destEntry.name === 'asc' || destEntry.name.startsWith('asc-')) && !ownedNames.has(destEntry.name)) {
      await fs.rm(path.join(destParent, destEntry.name), { recursive: true, force: true });
    }
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || ignoreNames.includes(entry.name)) continue;
    await copyDirRecursive(path.join(srcParent, entry.name), path.join(destParent, entry.name), ignoreNames);
  }
}

async function removeAscSkillFolders(skillsDir) {
  if (!(await pathExists(skillsDir))) return;
  try {
    const entries = await fs.readdir(skillsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === 'asc' || entry.name.startsWith('asc-')) {
        await fs.rm(path.join(skillsDir, entry.name), { recursive: true, force: true });
      }
    }
    const remaining = await fs.readdir(skillsDir);
    if (remaining.length === 0) {
      await fs.rmdir(skillsDir);
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT' && process.env.ASC_DEBUG === '1') {
      process.stderr.write(`[asc-global] skill cleanup skipped for ${skillsDir}: ${err.message}\n`);
    }
  }
}

async function upsertCodexMarketplace(srcMarketplacePath, destMarketplacePath) {
  if (!(await pathExists(srcMarketplacePath))) return;
  const srcCatalog = JSON.parse(await fs.readFile(srcMarketplacePath, 'utf8'));
  const ascPlugins = Array.isArray(srcCatalog.plugins) ? srcCatalog.plugins : [];

  if (await pathExists(destMarketplacePath)) {
    try {
      const destCatalog = JSON.parse(await fs.readFile(destMarketplacePath, 'utf8'));
      if (destCatalog && Array.isArray(destCatalog.plugins)) {
        const preserved = destCatalog.plugins.filter((p) => !p || p.name !== 'agentic-senior-core');
        const merged = { ...destCatalog, plugins: [...preserved, ...ascPlugins] };
        await fs.writeFile(destMarketplacePath, JSON.stringify(merged, null, 2) + '\n', 'utf8');
        return;
      }
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write(`[asc-global] marketplace parse failed, writing fresh catalog: ${err.message}\n`);
      }
    }
  }

  await fs.writeFile(destMarketplacePath, JSON.stringify(srcCatalog, null, 2) + '\n', 'utf8');
}

async function removePathsIfPresent(baseDir, relPaths) {
  for (const relPath of relPaths) {
    const fullPath = path.join(baseDir, relPath);
    if (await pathExists(fullPath)) {
      await fs.rm(fullPath, { recursive: true, force: true });
    }
  }
}

async function ensureCodexConfigEnabled(homeDir = os.homedir()) {
  const home = resolveHome(homeDir);
  const configPath = path.join(home, '.codex', 'config.toml');
  const agentsPluginsDir = path.join(home, '.agents', 'plugins').replace(/\\/g, '/');
  try {
    let content = '';
    if (await pathExists(configPath)) {
      content = await fs.readFile(configPath, 'utf8');
    }
    
    let additions = '';

    if (!content.includes('[plugins."agentic-senior-core"]')) {
      additions += `\n[plugins."agentic-senior-core"]\nenabled = true\n`;
    }

    if (!content.includes('agentic-senior-core-marketplace')) {
      additions += `\n[marketplaces."agentic-senior-core-marketplace"]\nsource = "local"\npath = "${agentsPluginsDir}"\n`;
    }

    if (additions) {
      await fs.mkdir(path.dirname(configPath), { recursive: true });
      await fs.appendFile(configPath, additions, 'utf8');
    }
  } catch {
    // Best-effort config registration
  }
}

async function cleanupLegacyGlobalCodexHooks(hooksTarget) {
  if (!(await pathExists(hooksTarget))) return;
  try {
    const raw = await fs.readFile(hooksTarget, 'utf8');
    // Remove only ASC-generated ~/.codex/hooks.json to avoid double-firing with plugin-bundled codex-hooks.json.
    if (raw.includes('session-start.js') || raw.includes('pre-tool-dependency-gate.js') || raw.includes('hooks/hosts/codex/')) {
      const parsed = JSON.parse(raw);
      const hooksMap = parsed && parsed.hooks;
      if (hooksMap && typeof hooksMap === 'object') {
        const hasForeignHandlers = Object.values(hooksMap).some(groups =>
          Array.isArray(groups) && groups.some(g =>
            Array.isArray(g.hooks) && g.hooks.some(h => h && typeof h.command === 'string' && !h.command.includes('agentic-senior-core') && !h.command.includes('hooks/hosts/codex/'))
          )
        );
        if (!hasForeignHandlers) {
          await fs.rm(hooksTarget, { force: true });
        }
      }
    }
  } catch (_) {}
}

async function installCodexGlobal(target, options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const rulesSource = path.join(REPOSITORY_ROOT, target.rulesSourcePath);
  const pluginSource = path.join(REPOSITORY_ROOT, target.pluginSourcePath);
  const singlePluginSource = path.join(REPOSITORY_ROOT, '.agents', 'plugins', 'agentic-senior-core');
  const rulesTarget = target.targetPath(home, env); // ~/.codex/AGENTS.md
  const hooksTarget = path.join(home, '.codex', 'hooks.json');
  const pluginTarget = target.pluginTargetPath(home, env); // ~/.agents/plugins
  const codexDirectPluginTarget = path.join(home, '.codex', 'plugins', 'agentic-senior-core');

  if (!(await pathExists(rulesSource)) || !(await pathExists(path.join(REPOSITORY_ROOT, '.agents')))) {
    if (!quiet) console.error(`  ${target.label}: source not found ... FAIL`);
    return false;
  }

  // Copy global AGENTS.md instructions (~/.codex/AGENTS.md)
  if (!quiet && (await pathExists(rulesTarget)) && !(await hasAscMarker(rulesTarget))) {
    console.log(`  Warning: overwriting existing non-ASC ${rulesTarget}`);
  }
  await fs.mkdir(path.dirname(rulesTarget), { recursive: true });
  await fs.copyFile(rulesSource, rulesTarget);

  // Avoid duplicate firing: plugin-bundled ./hooks/codex-hooks.json handles Codex hooks via $PLUGIN_ROOT.
  await cleanupLegacyGlobalCodexHooks(hooksTarget);

  // Copy plugin bundle & merge marketplace catalog (~/.agents/plugins/) without pruning sibling plugins
  await fs.mkdir(path.join(pluginTarget, 'agentic-senior-core'), { recursive: true });
  await copyDirRecursive(singlePluginSource, path.join(pluginTarget, 'agentic-senior-core'), ['kilo-plugin', '.claude-plugin']);
  await upsertCodexMarketplace(path.join(pluginSource, 'marketplace.json'), path.join(pluginTarget, 'marketplace.json'));

  // Copy direct plugin bundle to ~/.codex/plugins/agentic-senior-core/ for instant Codex discovery
  await fs.mkdir(codexDirectPluginTarget, { recursive: true });
  await copyDirRecursive(singlePluginSource, codexDirectPluginTarget, ['kilo-plugin', '.claude-plugin']);

  // Strip Antigravity, Claude Code, Cursor, and legacy Kilo artifacts from Codex global plugin directories
  const codexExcludeRelPaths = [
    'kilo-plugin',
    '.claude-plugin',
    'hooks.json',
    'plugin.json',
    'hooks/hooks.json',
    'hooks/pre-compact-pin.js',
    'hooks/ladder-pulse.js',
    'hooks/stop-verify-gate.js',
    'hooks/hosts/antigravity',
    'hooks/hosts/claude',
    'hooks/hosts/cursor',
  ];
  await removePathsIfPresent(path.join(pluginTarget, 'agentic-senior-core'), codexExcludeRelPaths);
  await removePathsIfPresent(codexDirectPluginTarget, codexExcludeRelPaths);

  // Remove only ASC standalone skill directories while keeping user-authored skills intact
  await removeAscSkillFolders(path.join(home, '.agents', 'skills'));
  await removeAscSkillFolders(path.join(home, '.codex', 'skills'));

  // Register enabled = true in ~/.codex/config.toml
  await ensureCodexConfigEnabled(home);

  if (!quiet) console.log(`  ${target.label}: ${rulesTarget}, ${codexDirectPluginTarget} & ${pluginTarget} ... OK`);
  return true;
}

async function installCursorGlobal(target, options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const cursorHostsDir = path.join(REPOSITORY_ROOT, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'hosts', 'cursor');
  if (!(await pathExists(cursorHostsDir))) {
    if (!quiet) console.error(`  ${target.label}: cursor hooks source not found ... FAIL`);
    return false;
  }

  const hooksTarget = target.targetPath(home, env);
  await fs.mkdir(path.dirname(hooksTarget), { recursive: true });
  const ascConfig = buildCursorHooksConfig(cursorHostsDir);

  let merged = ascConfig;
  if (await pathExists(hooksTarget)) {
    try {
      const existing = JSON.parse(await fs.readFile(hooksTarget, 'utf8'));
      if (existing && typeof existing === 'object' && existing.hooks && typeof existing.hooks === 'object') {
        const nextHooks = { ...existing.hooks };
        for (const [ev, handlers] of Object.entries(ascConfig.hooks)) {
          const preserved = Array.isArray(nextHooks[ev])
            ? nextHooks[ev].filter(h => h && typeof h.command === 'string' && !h.command.includes('agentic-senior-core') && !h.command.includes('hooks/hosts/cursor/'))
            : [];
          nextHooks[ev] = [...preserved, ...handlers];
        }
        merged = { version: existing.version || 1, ...existing, hooks: nextHooks };
      }
    } catch (_) {
      // Overwrite invalid JSON only if unreadable.
    }
  }

  await fs.writeFile(hooksTarget, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  if (!quiet) console.log(`  ${target.label}: ${hooksTarget} ... OK`);
  return true;
}

async function installKiloGlobal(target, options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const rulesSource = path.join(REPOSITORY_ROOT, target.rulesSourcePath);
  const pluginSource = path.join(REPOSITORY_ROOT, target.pluginSourcePath);
  const rulesTarget = target.targetPath(home, env);
  const pluginTarget = target.pluginTargetPath(home, env);
  const legacyRulesTarget = target.legacyTargetPath(home, env);

  if (!(await pathExists(rulesSource))) {
    if (!quiet) console.error(`  ${target.label}: rules source not found ... FAIL`);
    return false;
  }

  await fs.mkdir(path.dirname(rulesTarget), { recursive: true });
  await fs.copyFile(rulesSource, rulesTarget);

  await fs.mkdir(path.dirname(legacyRulesTarget), { recursive: true });
  await fs.copyFile(rulesSource, legacyRulesTarget);

  if (await pathExists(pluginSource)) {
    await fs.mkdir(path.dirname(pluginTarget), { recursive: true });
    await fs.copyFile(pluginSource, pluginTarget);
  }

  const skillsSource = path.join(REPOSITORY_ROOT, '.agents', 'plugins', 'agentic-senior-core', 'skills');
  const globalSkillsTarget = path.join(home, '.kilo', 'skills');
  if (await pathExists(skillsSource)) {
    await copyOwnedSubdirs(skillsSource, globalSkillsTarget);
  }

  if (env.APPDATA) {
    const appDataKiloPlugin = path.join(env.APPDATA, 'kilo', 'plugin', 'agentic-senior-core.js');
    const appDataKiloRules = path.join(env.APPDATA, 'kilo', 'rules', 'agentic-senior-core.md');
    try {
      if (await pathExists(pluginSource)) {
        await fs.mkdir(path.dirname(appDataKiloPlugin), { recursive: true });
        await fs.copyFile(pluginSource, appDataKiloPlugin);
      }
      await fs.mkdir(path.dirname(appDataKiloRules), { recursive: true });
      await fs.copyFile(rulesSource, appDataKiloRules);
    } catch (_) {}
  }

  if (!quiet) console.log(`  ${target.label}: ${rulesTarget}, ${pluginTarget} & ${globalSkillsTarget} ... OK`);
  return true;
}

async function installRooGlobal(target, options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const rulesSource = path.join(REPOSITORY_ROOT, target.rulesSourcePath);
  const skillsSource = path.join(REPOSITORY_ROOT, target.skillsSourcePath);
  const rulesTarget = target.targetPath(home, env);
  const skillsTarget = target.skillsTargetPath(home, env);

  if (!(await pathExists(rulesSource))) {
    if (!quiet) console.error(`  ${target.label}: rules source not found ... FAIL`);
    return false;
  }

  await fs.mkdir(path.dirname(rulesTarget), { recursive: true });
  await fs.copyFile(rulesSource, rulesTarget);

  if (await pathExists(skillsSource)) {
    await copyOwnedSubdirs(skillsSource, skillsTarget);
  }

  if (!quiet) console.log(`  ${target.label}: ${rulesTarget} & ${skillsTarget} ... OK`);
  return true;
}

async function installOpenCodeGlobal(target, options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const rulesSource = path.join(REPOSITORY_ROOT, target.rulesSourcePath);
  const pluginSource = path.join(REPOSITORY_ROOT, target.pluginSourcePath);
  const skillsSource = path.join(REPOSITORY_ROOT, target.skillsSourcePath);
  const rulesTarget = target.targetPath(home, env);
  const pluginTarget = target.pluginTargetPath(home, env);
  const skillsTarget = target.skillsTargetPath(home, env);

  if (!(await pathExists(rulesSource))) {
    if (!quiet) console.error(`  ${target.label}: rules source not found ... FAIL`);
    return false;
  }

  if (!quiet && (await pathExists(rulesTarget)) && !(await hasAscMarker(rulesTarget))) {
    console.log(`  Warning: overwriting existing non-ASC ${rulesTarget}`);
  }
  await fs.mkdir(path.dirname(rulesTarget), { recursive: true });
  await fs.copyFile(rulesSource, rulesTarget);

  if (await pathExists(pluginSource)) {
    await fs.mkdir(path.dirname(pluginTarget), { recursive: true });
    await fs.copyFile(pluginSource, pluginTarget);
  }

  if (await pathExists(skillsSource)) {
    await copyOwnedSubdirs(skillsSource, skillsTarget);
  }

  if (!quiet) console.log(`  ${target.label}: ${rulesTarget}, ${pluginTarget} & ${skillsTarget} ... OK`);
  return true;
}

async function installAntigravityIde(target, options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const skipAgyRegister = Boolean(options.skipAgyRegister) || env.ASC_SKIP_AGY_REGISTER === '1';
  const pluginSource = path.join(REPOSITORY_ROOT, target.pluginSourcePath);
  const rulesSource = path.join(REPOSITORY_ROOT, target.rulesSourcePath);
  const pluginTargetPath = target.pluginTargetPath(home, env);
  const cliTargetPath = path.join(home, '.gemini', 'antigravity-cli', 'plugins', 'agentic-senior-core');

  if (!(await pathExists(pluginSource)) || !(await pathExists(rulesSource))) {
    if (!quiet) console.error(`  ${target.label}: plugin source not found ... FAIL`);
    return false;
  }

  // Filter out cross-host files and Gemini commands/ so ~/.gemini/ stays isolated and passes strict validation
  const agyIgnoreNames = ['.codex-plugin', '.claude-plugin', '.app.json', 'kilo-plugin', 'codex-hooks.json', 'commands'];
  await fs.mkdir(path.dirname(pluginTargetPath), { recursive: true });
  await copyDirRecursive(pluginSource, pluginTargetPath, agyIgnoreNames);

  await fs.mkdir(path.dirname(cliTargetPath), { recursive: true });
  await copyDirRecursive(pluginSource, cliTargetPath, agyIgnoreNames);

  const agyExcludeRelPaths = [
    'kilo-plugin',
    '.claude-plugin',
    '.codex-plugin',
    'commands',
    'hooks/hooks.json',
    'hooks/codex-hooks.json',
    'hooks/subagent-start.js',
    'hooks/pre-compact-pin.js',
    'hooks/hosts/claude',
    'hooks/hosts/codex',
    'hooks/hosts/cursor',
  ];
  await removePathsIfPresent(pluginTargetPath, agyExcludeRelPaths);
  await removePathsIfPresent(cliTargetPath, agyExcludeRelPaths);

  // Remove legacy global hooks.json entries (~/.gemini/config/hooks.json & ~/.gemini/antigravity-cli/hooks.json)
  // because Antigravity executes hooks with cwd set to the directory containing hooks.json, and automatically
  // discovers hooks.json inside ~/.gemini/config/plugins/agentic-senior-core/hooks.json without duplicate firing.
  await cleanupLegacyGlobalAntigravityHooks(home);

  // Automatically register the plugin with Antigravity CLI if agy binary is available
  if (!skipAgyRegister) {
    try {
      const { execFileSync } = await import('node:child_process');
      const { prepareSpawnInvocation } = await import('../ascx/windows-spawn.mjs');
      const agyBin = await findAgyBinaryPath(home);
      const inv = prepareSpawnInvocation({
        executable: agyBin,
        args: ['plugin', 'install', cliTargetPath],
        environment: env,
      });
      execFileSync(inv.command, inv.args || [], { ...inv.options, stdio: 'ignore', timeout: 5000 });
    } catch (_) {
      // Best effort agy plugin registration
    }
  }

  if (!quiet) console.log(`  ${target.label}: ${pluginTargetPath} + ${cliTargetPath} ... OK`);
  return true;
}

async function removeAscKeyFromHooksJson(hooksPath) {
  if (!(await pathExists(hooksPath))) return;
  try {
    const existingConfig = JSON.parse(await fs.readFile(hooksPath, 'utf8'));
    if (existingConfig && typeof existingConfig === 'object' && 'agentic-senior-core' in existingConfig) {
      delete existingConfig['agentic-senior-core'];
      if (Object.keys(existingConfig).length === 0) {
        await fs.rm(hooksPath, { force: true });
      } else {
        await fs.writeFile(hooksPath, JSON.stringify(existingConfig, null, 2) + '\n', 'utf8');
      }
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write(`[asc-global] hooks cleanup skipped for ${hooksPath}: ${err.message}\n`);
    }
  }
}

async function cleanupLegacyGlobalAntigravityHooks(homeDir = os.homedir()) {
  const home = resolveHome(homeDir);
  const globalHooksPath = path.join(home, '.gemini', 'config', 'hooks.json');
  const legacyCliHooksPath = path.join(home, '.gemini', 'antigravity-cli', 'hooks.json');

  await removeAscKeyFromHooksJson(legacyCliHooksPath);
  await removeAscKeyFromHooksJson(globalHooksPath);
}

export async function findAgyBinaryPath(homeDir = os.homedir()) {
  const home = resolveHome(homeDir);
  const candidates = [
    // Windows AppData path
    path.join(home, 'AppData', 'Local', 'agy', 'bin', 'agy.exe'),
    path.join(home, 'AppData', 'Local', 'Programs', 'Antigravity', 'bin', 'agy.exe'),
    // Linux/WSL paths
    path.join(home, '.local', 'share', 'agy', 'bin', 'agy'),
    path.join(home, '.local', 'bin', 'agy'),
    path.join(home, '.gemini', 'antigravity-cli', 'bin', 'agy'),
    path.join(home, '.antigravity', 'bin', 'agy'),
  ];
  for (const candidate of candidates) {
    if (await pathExists(candidate)) return candidate;
  }
  return 'agy';
}

async function installClaudeGlobal(target, options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const pluginSource = path.join(REPOSITORY_ROOT, target.pluginSourcePath);
  const pluginTargetPath = target.pluginTargetPath(home, env);

  if (!(await pathExists(pluginSource))) {
    if (!quiet) console.error(`  ${target.label}: plugin source not found ... FAIL`);
    return false;
  }

  await fs.mkdir(path.dirname(pluginTargetPath), { recursive: true });
  await copyDirRecursive(pluginSource, pluginTargetPath, [
    '.codex-plugin',
    '.app.json',
    'kilo-plugin',
    'codex-hooks.json',
    'commands',
  ]);

  // Remove Antigravity, Codex, and Cursor files while keeping hooks/hooks.json and .claude-plugin/plugin.json
  await removePathsIfPresent(pluginTargetPath, [
    'hooks.json',
    'plugin.json',
    '.codex-plugin',
    'hooks/codex-hooks.json',
    'hooks/ladder-pulse.js',
    'hooks/stop-verify-gate.js',
    'hooks/hosts/antigravity',
    'hooks/hosts/codex',
    'hooks/hosts/cursor',
  ]);

  if (!quiet) console.log(`  ${target.label}: ${pluginTargetPath} ... OK`);
  return true;
}

async function installGlobalTarget(targetKey, options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const target = GLOBAL_TARGETS[targetKey];

  if (target.kind === 'antigravity-ide') {
    return await installAntigravityIde(target, options);
  }

  if (target.kind === 'claude-global') {
    return await installClaudeGlobal(target, options);
  }

  if (target.kind === 'codex-global') {
    return await installCodexGlobal(target, options);
  }

  if (target.kind === 'cursor-global') {
    return await installCursorGlobal(target, options);
  }

  if (target.kind === 'kilo-global') {
    return await installKiloGlobal(target, options);
  }

  if (target.kind === 'roo-global') {
    return await installRooGlobal(target, options);
  }

  if (target.kind === 'opencode-global') {
    return await installOpenCodeGlobal(target, options);
  }

  const sourcePath = path.join(REPOSITORY_ROOT, target.sourcePath);
  const targetPath = target.targetPath(home, env);

  if (!(await pathExists(sourcePath))) {
    if (!quiet) console.error(`  ${target.label}: source not found (${sourcePath}) ... FAIL`);
    return false;
  }

  if (target.kind === 'windsurf-global') {
    const rawRules = await fs.readFile(sourcePath, 'utf8');
    const formattedRules = `---\ntrigger: always_on\n---\n\n${rawRules}`;
    
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, formattedRules, 'utf8');

    const legacyPath = target.legacyTargetPath(home, env);
    if (!await pathExists(legacyPath)) {
      await fs.mkdir(path.dirname(legacyPath), { recursive: true });
      await fs.writeFile(legacyPath, rawRules, 'utf8');
    }

    if (!quiet) console.log(`  ${target.label}: ${targetPath} ... OK`);
    return true;
  }

  if (target.kind === 'copilot-user-instructions') {
    const rulesContent = await fs.readFile(sourcePath, 'utf8');
    const instructionsContent = `---\napplyTo: '**'\n---\n\n${rulesContent}`;
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, instructionsContent);
    if (!quiet) console.log(`  ${target.label}: ${targetPath} ... OK`);
    return true;
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.copyFile(sourcePath, targetPath);
  if (!quiet) console.log(`  ${target.label}: ${targetPath} ... OK`);
  return true;
}

export async function detectInstalledAscGlobalTargets(homeDir = os.homedir(), env = process.env) {
  const home = resolveHome(homeDir);
  const checks = {
    antigravity: async () => (await pathExists(path.join(home, '.gemini', 'config', 'plugins', 'agentic-senior-core', 'plugin.json')))
      || (await pathExists(path.join(home, '.gemini', 'antigravity-cli', 'plugins', 'agentic-senior-core', 'plugin.json'))),
    claude: async () => (await pathExists(path.join(home, '.claude', 'skills', 'agentic-senior-core', '.claude-plugin', 'plugin.json')))
      || (await pathExists(path.join(home, '.claude', 'skills', 'agentic-senior-core', 'rules', 'agentic-senior-core.md'))),
    codex: async () => (await pathExists(path.join(home, '.codex', 'plugins', 'agentic-senior-core', '.codex-plugin', 'plugin.json')))
      || (await pathExists(path.join(home, '.agents', 'plugins', 'agentic-senior-core', '.codex-plugin', 'plugin.json')))
      || (await hasAscMarker(path.join(home, '.codex', 'AGENTS.md'))),
    cursor: async () => {
      const hooksPath = path.join(home, '.cursor', 'hooks.json');
      return (await hasAscMarker(hooksPath, 'agentic-senior-core')) || (await hasAscMarker(hooksPath, 'hooks/hosts/cursor/'));
    },
    cline: async () => await hasAscMarker(path.join(home, 'Documents', 'Cline', 'Rules', 'agentic-senior-core.md')),
    roo: async () => await hasAscMarker(path.join(home, '.roo', 'rules', 'agentic-senior-core.md')),
    kilocode: async () => (await hasAscMarker(path.join(home, '.config', 'kilo', 'rules', 'agentic-senior-core.md')))
      || (await hasAscMarker(path.join(home, '.kilocode', 'rules', 'agentic-senior-core.md')))
      || (await pathExists(path.join(home, '.config', 'kilo', 'plugin', 'agentic-senior-core.js'))),
    opencode: async () => (await hasAscMarker(path.join(home, '.config', 'opencode', 'AGENTS.md')))
      || (await pathExists(path.join(home, '.config', 'opencode', 'plugins', 'agentic-senior-core.js'))),
    kiro: async () => await hasAscMarker(path.join(home, '.kiro', 'steering', 'agentic-senior-core.md')),
    openhands: async () => await hasAscMarker(path.join(home, '.openhands', 'microagents', 'agentic-senior-core.md')),
    windsurf: async () => (await hasAscMarker(path.join(home, '.windsurf', 'rules', 'agentic-senior-core.md')))
      || (await hasAscMarker(path.join(home, '.codeium', 'windsurf', 'memories', 'global_rules.md'))),
    copilot: async () => await hasAscMarker(path.join(vscodeUserPromptsDirectory(home, env), 'agentic-senior-core.instructions.md')),
  };

  const detected = [];
  for (const [key, check] of Object.entries(checks)) {
    if (GLOBAL_TARGETS[key] && (await check())) {
      detected.push(key);
    }
  }
  return detected;
}

export async function syncInstalledGlobalTargets(options = {}) {
  const home = resolveHome(options.homeDir);
  const env = options.env || process.env;
  const quiet = Boolean(options.quiet);
  const skipAgyRegister = Boolean(options.skipAgyRegister);
  const detected = await detectInstalledAscGlobalTargets(home, env);
  const updated = [];
  const failed = [];

  for (const targetKey of detected) {
    const ok = await installGlobalTarget(targetKey, { homeDir: home, env, quiet, skipAgyRegister });
    if (ok) updated.push(targetKey);
    else failed.push(targetKey);
  }
  return { detected, updated, failed };
}

export async function detectInstalledGlobalTargets() {
  const home = os.homedir();
  const isWin = process.platform === 'win32';
  const { resolveWindowsExecutable } = await import('../ascx/windows-spawn.mjs');
  const { execSync } = await import('node:child_process');

  const hasBinary = (cmd) => {
    if (isWin) {
      return Boolean(resolveWindowsExecutable(cmd, process.env, process.cwd()));
    }
    try {
      execSync(`command -v ${cmd}`, { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };

  const checks = {
    antigravity: async () => (await pathExists(path.join(home, '.gemini'))) || hasBinary('agy'),
    claude: async () => (await pathExists(path.join(home, '.claude'))) || hasBinary('claude'),
    codex: async () => (await pathExists(path.join(home, '.codex'))) || hasBinary('codex'),
    cursor: async () => (await pathExists(path.join(home, '.cursor'))) || hasBinary('cursor'),
    opencode: async () => (await pathExists(path.join(home, '.config', 'opencode')))
      || (await pathExists(path.join(home, '.opencode')))
      || hasBinary('opencode'),
    roo: async () => await pathExists(path.join(home, '.roo')),
    kilocode: async () => (await pathExists(path.join(home, '.config', 'kilo')))
      || (await pathExists(path.join(home, '.kilo')))
      || (await pathExists(path.join(home, '.kilocode')))
      || (process.env.APPDATA ? await pathExists(path.join(process.env.APPDATA, 'kilo')) : false)
      || hasBinary('kilo'),
    cline: async () => (await pathExists(path.join(home, '.cline')))
      || (await pathExists(path.join(home, 'Documents', 'Cline'))),
    kiro: async () => await pathExists(path.join(home, '.kiro')),
    openhands: async () => (await pathExists(path.join(home, '.openhands'))) || hasBinary('openhands'),
    windsurf: async () => (await pathExists(path.join(home, '.windsurf')))
      || (await pathExists(path.join(home, '.codeium')))
      || (isWin ? await pathExists(path.join(home, 'AppData', 'Roaming', 'Windsurf')) : false),
    copilot: async () => (await pathExists(path.join(home, '.config', 'github-copilot')))
      || (isWin ? await pathExists(path.join(home, 'AppData', 'Local', 'GitHub Copilot')) : false)
      || (await pathExists(path.dirname(vscodeUserPromptsDirectory(home, process.env)))),
  };

  const detected = [];
  for (const [key, check] of Object.entries(checks)) {
    if (GLOBAL_TARGETS[key] && (await check())) {
      detected.push(key);
    }
  }
  return detected;
}

function printGlobalHelp() {
  console.log('Agentic Senior Core -- Global Rules Installer\n');
  console.log('Usage:');
  console.log('  asc global                  Auto-detect installed AI tools and install globally');
  console.log('  asc global --all            Install to all supported global targets');
  console.log('  asc global --<target>       Install to specific target(s)');
  console.log('  asc global --with-git-hook  Also configure global git core.hooksPath dispatcher\n');
  console.log('Supported automatic global targets:');
  for (const [key, target] of Object.entries(GLOBAL_TARGETS)) {
    console.log(`  --${key.padEnd(14)} ${target.label} (${target.note})`);
  }
  console.log('\nManual global setup tools:');
  for (const manual of MANUAL_TARGETS) {
    console.log(`  ${manual.label.padEnd(16)} ${manual.hint}`);
  }
}

export async function runGlobalCommand(commandArguments = []) {
  if (commandArguments.includes('--help') || commandArguments.includes('-h')) {
    printGlobalHelp();
    return;
  }

  const requestedTargets = [];
  let withGitHook = false;

  for (const argument of commandArguments) {
    if (argument === '--with-git-hook') {
      withGitHook = true;
      continue;
    }

    if (argument === '--all') {
      requestedTargets.push(...Object.keys(GLOBAL_TARGETS));
      continue;
    }

    const targetKey = argument.replace(/^--/, '');
    if (GLOBAL_TARGETS[targetKey]) {
      requestedTargets.push(targetKey);
    } else if (argument.startsWith('-')) {
      console.error(`Unknown global target: ${argument}`);
      console.log(`Available targets: ${Object.keys(GLOBAL_TARGETS).map(k => `--${k}`).join(', ')}, --all, --with-git-hook`);
      process.exit(1);
    } else {
      console.error(`Unknown global target: ${argument}`);
      console.log(`Available targets: ${Object.keys(GLOBAL_TARGETS).map(k => `--${k}`).join(', ')}, --all, --with-git-hook`);
      process.exit(1);
    }
  }

  if (requestedTargets.length === 0) {
    const autoDetected = await detectInstalledGlobalTargets();
    if (autoDetected.length === 0) {
      printGlobalHelp();
      return;
    }
    console.log(`Auto-detected ${autoDetected.length} installed AI host(s): ${autoDetected.join(', ')}\n`);
    requestedTargets.push(...autoDetected);
  }

  console.log('Installing global rules...\n');
  let successCount = 0;

  for (const targetKey of requestedTargets) {
    const success = await installGlobalTarget(targetKey);
    if (success) successCount++;
  }

  if (withGitHook) {
    console.warn('  Warning: --with-git-hook sets git config --global core.hooksPath across all repositories on this machine.');
    try {
      const hookResult = installGlobalGitPreCommitHook();
      if (hookResult.installed) {
        console.log('  Global Git Pre-Commit Hook: ~/.asc/global-hooks (via git config --global) ... OK');
      }
    } catch (_) {
      // Best effort global git hook registration
    }
    console.log(`\nInstalled ${successCount}/${requestedTargets.length} global target(s) and configured Global Git Hook.`);
    return;
  }

  console.log(`\nInstalled ${successCount}/${requestedTargets.length} global target(s).`);
}

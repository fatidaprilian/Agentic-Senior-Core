import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installGitPreCommitHook } from './git-hook-generator.mjs';

const currentFilePath = fileURLToPath(import.meta.url);
const currentDirectoryPath = path.dirname(currentFilePath);
const REPOSITORY_ROOT = path.resolve(currentDirectoryPath, '..', '..', '..');

const ADAPTER_TARGETS = {
  cursor: {
    label: 'Cursor',
    targetPath: '.cursor/rules/agentic-senior-core.mdc',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  codex: {
    label: 'Codex CLI / Extension',
    targetPath: '.codex/AGENTS.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  windsurf: {
    label: 'Windsurf (legacy)',
    targetPath: '.windsurf/rules/agentic-senior-core.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  devin: {
    label: 'Devin Desktop',
    targetPath: '.devin/rules/agentic-senior-core.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  cline: {
    label: 'Cline',
    targetPath: '.clinerules/agentic-senior-core.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  copilot: {
    label: 'GitHub Copilot',
    targetPath: '.github/copilot-instructions.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  kiro: {
    label: 'Kiro',
    targetPath: '.kiro/steering/agentic-senior-core.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  continue: {
    label: 'Continue',
    targetPath: '.continue/rules/agentic-senior-core.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  zed: {
    label: 'Zed',
    targetPath: '.zed/rules/agentic-senior-core.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  aider: {
    label: 'Aider',
    targetPath: 'CONVENTIONS.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
  kilocode: {
    label: 'Kilo Code',
    targetPath: '.kilo/rules/agentic-senior-core.md',
    legacyTargetPath: '.kilocode/rules/agentic-senior-core.md',
    pluginTargetPath: '.kilo/plugin/agentic-senior-core.js',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    pluginSourcePath: 'lib/kilo-plugin/agentic-senior-core.js',
  },
  opencode: {
    label: 'OpenCode',
    targetPath: 'AGENTS.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    pluginTargetPath: '.opencode/plugins/agentic-senior-core.js',
    pluginSourcePath: 'lib/opencode-plugin/agentic-senior-core.js',
    skillsTargetPath: '.opencode/skills',
    skillsSourcePath: '.agents/plugins/agentic-senior-core/skills',
  },
  roo: {
    label: 'Roo Code',
    targetPath: '.roo/rules/agentic-senior-core.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
    skillsSourcePath: '.agents/plugins/agentic-senior-core/skills',
    skillsTargetPath: '.roo/skills',
  },
  openhands: {
    label: 'OpenHands',
    targetPath: '.openhands/microagents/agentic-senior-core.md',
    sourcePath: '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
  },
};


async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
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

export function buildCursorHooksConfig(cursorHostsDir) {
  const hostCmd = (scriptName) => `node "${path.join(cursorHostsDir, scriptName).replace(/\\/g, '/')}"`;
  return {
    version: 1,
    hooks: {
      sessionStart: [
        { command: hostCmd('session-start.js'), timeout: 5 },
      ],
      beforeShellExecution: [
        { command: hostCmd('before-shell.js'), timeout: 5, failClosed: false },
      ],
      preToolUse: [
        { matcher: 'Write|StrReplace|Edit', command: hostCmd('pre-tool.js'), timeout: 5, failClosed: false },
      ],
      postToolUse: [
        { matcher: 'Write|StrReplace|Edit', command: hostCmd('post-edit-enforce.js'), timeout: 5, failClosed: false },
        { matcher: 'Write|StrReplace|Edit', command: hostCmd('dedup-gate.js'), timeout: 15, failClosed: false },
      ],
      stop: [
        { command: hostCmd('stop-verify-gate.js'), timeout: 5, loop_limit: 2 },
      ],
    },
  };
}

async function generateAdapter(targetDirectory, adapterKey, options = {}) {
  const quiet = Boolean(options.quiet);
  const adapter = ADAPTER_TARGETS[adapterKey];
  if (!adapter) {
    if (!quiet) console.error(`Unknown adapter: ${adapterKey}. Available: ${Object.keys(ADAPTER_TARGETS).join(', ')}`);
    return false;
  }

  const sourcePath = path.join(REPOSITORY_ROOT, adapter.sourcePath);
  const targetPath = path.join(targetDirectory, adapter.targetPath);
  const targetDir = path.dirname(targetPath);

  if (!(await pathExists(sourcePath))) {
    if (!quiet) console.error(`Adapter source not found: ${sourcePath}`);
    return false;
  }

  await fs.mkdir(targetDir, { recursive: true });

  const rawRules = await fs.readFile(sourcePath, 'utf8');
  let finalContent = rawRules;

  // Format IDE-specific YAML frontmatter for official compliance
  if (adapterKey === 'cursor') {
    finalContent = `---\ndescription: "Agentic Senior Core Coding Rules"\nalwaysApply: true\n---\n\n${rawRules}`;
  } else if (adapterKey === 'copilot') {
    finalContent = `---\napplyTo: '**'\n---\n\n${rawRules}`;
  } else if (adapterKey === 'kiro') {
    finalContent = `---\ninclusion: always\n---\n\n${rawRules}`;
  } else if (adapterKey === 'windsurf' || adapterKey === 'devin') {
    finalContent = `---\ntrigger: always_on\n---\n\n${rawRules}`;
  }

  await fs.writeFile(targetPath, finalContent, 'utf8');

  if (adapterKey === 'cursor') {
    const cursorHostsDir = path.join(REPOSITORY_ROOT, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'hosts', 'cursor');
    const cursorHooks = buildCursorHooksConfig(cursorHostsDir);
    const cursorHooksPath = path.join(targetDirectory, '.cursor', 'hooks.json');
    await fs.writeFile(cursorHooksPath, JSON.stringify(cursorHooks, null, 2) + '\n', 'utf8');
    if (!quiet) {
      console.log('  Cursor hooks: .cursor/hooks.json ... OK');
      console.log('  Tip: run `asc global --cursor` to install user-level ~/.cursor/hooks.json without local paths in git.');
    }
  }

  if (adapterKey === 'kilocode') {
    if (adapter.pluginSourcePath && adapter.pluginTargetPath) {
      const pluginSource = path.join(REPOSITORY_ROOT, adapter.pluginSourcePath);
      const pluginTarget = path.join(targetDirectory, adapter.pluginTargetPath);
      if (await pathExists(pluginSource)) {
        await fs.mkdir(path.dirname(pluginTarget), { recursive: true });
        await fs.copyFile(pluginSource, pluginTarget);
      }
    }
    const skillsSource = path.join(REPOSITORY_ROOT, '.agents', 'plugins', 'agentic-senior-core', 'skills');
    const localSkillsTarget = path.join(targetDirectory, '.kilo', 'skills');
    if (await pathExists(skillsSource)) {
      await copyOwnedSubdirs(skillsSource, localSkillsTarget);
    }
    if (adapter.legacyTargetPath) {
      const legacyTarget = path.join(targetDirectory, adapter.legacyTargetPath);
      await fs.mkdir(path.dirname(legacyTarget), { recursive: true });
      await fs.writeFile(legacyTarget, finalContent, 'utf8');
    }
  }

  if (adapterKey === 'opencode') {
    if (adapter.pluginSourcePath && adapter.pluginTargetPath) {
      const pluginSource = path.join(REPOSITORY_ROOT, adapter.pluginSourcePath);
      const pluginTarget = path.join(targetDirectory, adapter.pluginTargetPath);
      if (await pathExists(pluginSource)) {
        await fs.mkdir(path.dirname(pluginTarget), { recursive: true });
        await fs.copyFile(pluginSource, pluginTarget);
      }
    }
    const skillsSource = path.join(REPOSITORY_ROOT, adapter.skillsSourcePath || '.agents/plugins/agentic-senior-core/skills');
    const localSkillsTarget = path.join(targetDirectory, adapter.skillsTargetPath || '.opencode/skills');
    if (await pathExists(skillsSource)) {
      await copyOwnedSubdirs(skillsSource, localSkillsTarget);
    }
  }

  if (adapterKey === 'roo') {
    const skillsSource = path.join(REPOSITORY_ROOT, adapter.skillsSourcePath || '.agents/plugins/agentic-senior-core/skills');
    const localSkillsTarget = path.join(targetDirectory, adapter.skillsTargetPath || '.roo/skills');
    if (await pathExists(skillsSource)) {
      await copyOwnedSubdirs(skillsSource, localSkillsTarget);
    }
  }

  if (!quiet) console.log(`  ${adapter.label}: ${adapter.targetPath} ... OK`);
  return true;
}

async function isAscAdapterFile(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return content.includes('# Agentic Senior Core') || content.includes('agentic-senior-core');
  } catch {
    return false;
  }
}

export async function detectInstalledWorkspaceAdapters(targetDirectory = process.cwd()) {
  if (!targetDirectory || path.resolve(targetDirectory) === REPOSITORY_ROOT) {
    return [];
  }

  const detected = [];
  for (const [key, adapter] of Object.entries(ADAPTER_TARGETS)) {
    const rulePath = path.join(targetDirectory, adapter.targetPath);
    if (await isAscAdapterFile(rulePath)) {
      detected.push(key);
      continue;
    }
    if (adapter.pluginTargetPath) {
      const pluginPath = path.join(targetDirectory, adapter.pluginTargetPath);
      if (await isAscAdapterFile(pluginPath)) {
        detected.push(key);
      }
    }
  }
  return detected;
}

export async function syncInstalledWorkspaceAdapters(targetDirectory = process.cwd(), options = {}) {
  const quiet = Boolean(options.quiet);
  const detected = await detectInstalledWorkspaceAdapters(targetDirectory);
  const updated = [];
  const failed = [];

  for (const adapterKey of detected) {
    const ok = await generateAdapter(targetDirectory, adapterKey, { quiet });
    if (ok) updated.push(adapterKey);
    else failed.push(adapterKey);
  }
  return { detected, updated, failed };
}

export async function runAdapterCommand(commandArguments) {
  const targetDirectory = process.cwd();
  const requestedAdapters = [];

  for (const argument of commandArguments) {
    if (argument === '--all') {
      requestedAdapters.push(...Object.keys(ADAPTER_TARGETS));
      break;
    }

    const adapterKey = argument.replace(/^--/, '');
    if (ADAPTER_TARGETS[adapterKey]) {
      requestedAdapters.push(adapterKey);
    } else if (argument.startsWith('--')) {
      console.error(`Unknown option: ${argument}`);
      console.log(`Available adapters: ${Object.keys(ADAPTER_TARGETS).map(k => `--${k}`).join(', ')}, --all`);
      process.exit(1);
    }
  }

  if (requestedAdapters.length === 0) {
    console.log('Agentic Senior Core -- Adapter Generator\n');
    console.log('Usage: asc adapter [--cursor] [--codex] [--devin] [--cline] [--copilot] [--kiro] [--continue] [--zed] [--aider] [--kilocode] [--opencode] [--roo] [--openhands] [--windsurf] [--all]\n');
    console.log('Generates instruction-tier adapter files for IDEs without plugin support.');
    console.log('Each adapter is a single file containing the universal coding rules.\n');
    process.exit(0);
  }

  console.log('Generating IDE adapters...\n');
  let successCount = 0;

  for (const adapterKey of requestedAdapters) {
    const success = await generateAdapter(targetDirectory, adapterKey);
    if (success) successCount++;
  }

  console.log(`\nGenerated ${successCount}/${requestedAdapters.length} workspace adapter file(s).`);
}

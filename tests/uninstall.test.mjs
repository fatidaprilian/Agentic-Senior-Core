import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAdapterCommand } from '../lib/cli/commands/adapter.mjs';
import {
  syncInstalledGlobalTargets,
  vscodeUserPromptsDirectory,
} from '../lib/cli/commands/global.mjs';
import { installGlobalGitPreCommitHook } from '../lib/cli/commands/git-hook-generator.mjs';
import {
  isAscOwnedFile,
  runUninstallCommand,
  shouldUnsetGlobalHooksPath,
} from '../lib/cli/commands/uninstall.mjs';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

async function exists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

describe('ASC Uninstaller (Workspace, Global, Surgical Preservation & Data Purge)', () => {
  it('handles --help cleanly without deleting files and rejects unknown or misplaced flags', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-cli-'));
    try {
      const sentinel = path.join(tmpDir, 'AGENTS.md');
      await fs.writeFile(sentinel, '# Agentic Senior Core\nRules\n', 'utf8');

      const helpRes = await runUninstallCommand(['--help'], { cwd: tmpDir, noExit: true });
      assert.equal(helpRes.help, true);
      assert.equal(helpRes.exitCode, 0);
      assert.equal(await exists(sentinel), true, '--help must not delete files');

      const unknownRes = await runUninstallCommand(['--bogus-flag'], { cwd: tmpDir, noExit: true });
      assert.equal(unknownRes.exitCode, 1);
      assert.equal(await exists(sentinel), true, 'Unknown flag must not delete files');

      const misplacedTarget = await runUninstallCommand(['--opencode'], { cwd: tmpDir, noExit: true });
      assert.equal(misplacedTarget.exitCode, 1);
      assert.equal(await exists(sentinel), true, 'Target flag without --global must fail without deleting');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('refuses workspace deletions inside the ASC source repository root', async () => {
    const res = await runUninstallCommand(['--dry-run'], { cwd: repositoryRoot });
    assert.equal(res.found, 0);
    assert.equal(res.removed, 0);
    assert.equal(await exists(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'plugin.json')), true);
  });

  it('removes ASC skills surgically while preserving user-authored skills in shared skills directory', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-skills-'));
    const origCwd = process.cwd();
    try {
      process.chdir(tmpDir);
      await runAdapterCommand(['--opencode']);

      const customSkillFile = path.join(tmpDir, '.opencode', 'skills', 'custom-team-skill', 'SKILL.md');
      await fs.mkdir(path.dirname(customSkillFile), { recursive: true });
      await fs.writeFile(customSkillFile, '# Custom Team Skill\n', 'utf8');

      const dryRes = await runUninstallCommand(['--dry-run'], { cwd: tmpDir });
      assert.ok(dryRes.found >= 3);
      assert.equal(dryRes.removed, 0);
      assert.equal(await exists(path.join(tmpDir, '.opencode', 'skills', 'asc', 'SKILL.md')), true);

      await runUninstallCommand([], { cwd: tmpDir });
      assert.equal(await exists(path.join(tmpDir, '.opencode', 'skills', 'asc')), false);
      assert.equal(await exists(path.join(tmpDir, '.opencode', 'skills', 'asc-ui')), false);
      assert.equal(await exists(customSkillFile), true, 'User-owned skill must stay intact');
    } finally {
      process.chdir(origCwd);
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('cleans ASC hooks surgically from shared .cursor/hooks.json while preserving custom user hooks', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-cursor-merge-'));
    const origCwd = process.cwd();
    try {
      process.chdir(tmpDir);
      await runAdapterCommand(['--cursor']);

      const hooksPath = path.join(tmpDir, '.cursor', 'hooks.json');
      const existing = JSON.parse(await fs.readFile(hooksPath, 'utf8'));
      existing.hooks.preToolUse.unshift({ matcher: 'Bash', command: 'echo user-check' });
      existing.hooks.stop = [{ command: 'echo user-stop' }];
      await fs.writeFile(hooksPath, JSON.stringify(existing, null, 2), 'utf8');

      await runUninstallCommand([], { cwd: tmpDir });
      assert.equal(await exists(path.join(tmpDir, '.cursor', 'rules', 'agentic-senior-core.mdc')), false);
      assert.equal(await exists(hooksPath), true, 'Shared hooks.json with user handlers must remain');

      const after = JSON.parse(await fs.readFile(hooksPath, 'utf8'));
      assert.deepEqual(after.hooks.preToolUse, [{ matcher: 'Bash', command: 'echo user-check' }]);
      assert.deepEqual(after.hooks.stop, [{ command: 'echo user-stop' }]);
      assert.equal(after.hooks.sessionStart, undefined);
      assert.equal(after.hooks.beforeShellExecution, undefined);
      assert.equal(after.hooks.postToolUse, undefined);
    } finally {
      process.chdir(origCwd);
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('preserves user documents that mention Agentic Senior Core mid-file while deleting frontmattered ASC files', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-own-'));
    try {
      const userAgents = path.join(tmpDir, 'AGENTS.md');
      await fs.writeFile(userAgents, '# Project Docs\n\nNotes mentioning # Agentic Senior Core in prose.\n', 'utf8');

      const ascCursorRule = path.join(tmpDir, '.cursor', 'rules', 'agentic-senior-core.mdc');
      await fs.mkdir(path.dirname(ascCursorRule), { recursive: true });
      await fs.writeFile(ascCursorRule, '---\nalwaysApply: true\n---\n\n# Agentic Senior Core\nRules\n', 'utf8');

      assert.equal(await isAscOwnedFile(userAgents), false);
      assert.equal(await isAscOwnedFile(ascCursorRule), true);

      await runUninstallCommand([], { cwd: tmpDir });
      assert.equal(await exists(userAgents), true, 'User-authored AGENTS.md mentioning ASC must not be deleted');
      assert.equal(await exists(ascCursorRule), false, 'Frontmattered ASC rule file must be deleted');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('removes workspace .agents/plugins/agentic-senior-core without touching sibling plugins', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-ws-plugin-'));
    try {
      const ascManifest = path.join(tmpDir, '.agents', 'plugins', 'agentic-senior-core', 'plugin.json');
      const siblingManifest = path.join(tmpDir, '.agents', 'plugins', 'other-plugin', 'plugin.json');
      await fs.mkdir(path.dirname(ascManifest), { recursive: true });
      await fs.mkdir(path.dirname(siblingManifest), { recursive: true });
      await fs.writeFile(ascManifest, JSON.stringify({ name: 'agentic-senior-core' }), 'utf8');
      await fs.writeFile(siblingManifest, JSON.stringify({ name: 'other-plugin' }), 'utf8');

      await runUninstallCommand([], { cwd: tmpDir });
      assert.equal(await exists(path.join(tmpDir, '.agents', 'plugins', 'agentic-senior-core')), false);
      assert.equal(await exists(siblingManifest), true, 'Sibling workspace plugin must remain');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('removes all global host targets surgically and supports targeted --global --<host>', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-global-home-'));
    const tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-global-ws-'));
    const env = {
      ...process.env,
      APPDATA: path.join(tmpHome, 'AppData', 'Roaming'),
      ASC_CONFIG_HOME: path.join(tmpHome, 'asc-data'),
    };

    try {
      // Seed OpenCode (with custom skill) & test targeted --global --opencode first
      const ocRules = path.join(tmpHome, '.config', 'opencode', 'AGENTS.md');
      const ocPlugin = path.join(tmpHome, '.config', 'opencode', 'plugins', 'agentic-senior-core.js');
      const ocAscSkill = path.join(tmpHome, '.config', 'opencode', 'skills', 'asc', 'SKILL.md');
      const ocCustomSkill = path.join(tmpHome, '.config', 'opencode', 'skills', 'my-skill', 'SKILL.md');
      await fs.mkdir(path.dirname(ocPlugin), { recursive: true });
      await fs.mkdir(path.dirname(ocAscSkill), { recursive: true });
      await fs.mkdir(path.dirname(ocCustomSkill), { recursive: true });
      await fs.writeFile(ocRules, '# Agentic Senior Core\n', 'utf8');
      await fs.writeFile(ocPlugin, '// Native OpenCode Plugin for Agentic Senior Core\n', 'utf8');
      await fs.writeFile(ocAscSkill, '# Agentic Senior Core\n', 'utf8');
      await fs.writeFile(ocCustomSkill, '# My Custom Skill\n', 'utf8');

      // Seed Antigravity IDE + CLI plugins & legacy hooks
      const agyIde = path.join(tmpHome, '.gemini', 'config', 'plugins', 'agentic-senior-core', 'plugin.json');
      const agyCli = path.join(tmpHome, '.gemini', 'antigravity-cli', 'plugins', 'agentic-senior-core', 'plugin.json');
      const agyLegacyGlobalHooks = path.join(tmpHome, '.gemini', 'config', 'hooks.json');
      await fs.mkdir(path.dirname(agyIde), { recursive: true });
      await fs.mkdir(path.dirname(agyCli), { recursive: true });
      await fs.writeFile(agyIde, JSON.stringify({ name: 'agentic-senior-core' }), 'utf8');
      await fs.writeFile(agyCli, JSON.stringify({ name: 'agentic-senior-core' }), 'utf8');
      await fs.writeFile(
        agyLegacyGlobalHooks,
        JSON.stringify({ 'agentic-senior-core': { SessionStart: [] }, 'other-plugin': { Stop: [] } }),
        'utf8'
      );

      // Targeted --global --opencode must NOT remove Antigravity
      await runUninstallCommand(['--global', '--opencode'], {
        cwd: tmpWorkspace,
        homeDir: tmpHome,
        env,
        skipGitConfig: true,
        skipAgyUnregister: true,
      });
      assert.equal(await exists(ocRules), false);
      assert.equal(await exists(ocPlugin), false);
      assert.equal(await exists(ocAscSkill), false);
      assert.equal(await exists(ocCustomSkill), true, 'OpenCode custom skill must remain');
      assert.equal(await exists(agyIde), true, 'Targeted uninstall must leave other global hosts untouched');

      // Seed remaining global hosts: Claude, Codex, Cursor, Cline, Roo, Kilo, Kiro, OpenHands, Windsurf, Copilot, Global Git Hook
      const claudeManifest = path.join(tmpHome, '.claude', 'skills', 'agentic-senior-core', '.claude-plugin', 'plugin.json');
      await fs.mkdir(path.dirname(claudeManifest), { recursive: true });
      await fs.writeFile(claudeManifest, JSON.stringify({ name: 'agentic-senior-core' }), 'utf8');

      const codexRules = path.join(tmpHome, '.codex', 'AGENTS.md');
      const codexDirect = path.join(tmpHome, '.codex', 'plugins', 'agentic-senior-core', '.codex-plugin', 'plugin.json');
      const agentsAsc = path.join(tmpHome, '.agents', 'plugins', 'agentic-senior-core', '.codex-plugin', 'plugin.json');
      const agentsMarketplace = path.join(tmpHome, '.agents', 'plugins', 'marketplace.json');
      const codexToml = path.join(tmpHome, '.codex', 'config.toml');
      const codexLegacyHooks = path.join(tmpHome, '.codex', 'hooks.json');
      const agyCliLegacyHooks = path.join(tmpHome, '.gemini', 'antigravity-cli', 'hooks.json');
      await fs.mkdir(path.dirname(codexDirect), { recursive: true });
      await fs.mkdir(path.dirname(agentsAsc), { recursive: true });
      await fs.mkdir(path.dirname(agentsMarketplace), { recursive: true });
      await fs.writeFile(codexRules, '# Agentic Senior Core\n', 'utf8');
      await fs.writeFile(codexDirect, JSON.stringify({ name: 'agentic-senior-core' }), 'utf8');
      await fs.writeFile(agentsAsc, JSON.stringify({ name: 'agentic-senior-core' }), 'utf8');
      await fs.writeFile(
        agentsMarketplace,
        JSON.stringify({ plugins: [{ name: 'agentic-senior-core' }, { name: 'keep-me' }] }),
        'utf8'
      );
      await fs.writeFile(
        codexToml,
        'model = "gpt-5"\n\n[hooks.state]\nhash = "abc"\n\n[plugins."agentic-senior-core"]\nenabled = true\n\n[marketplaces."agentic-senior-core-marketplace"]\nsource = "local"\n',
        'utf8'
      );
      await fs.writeFile(
        codexLegacyHooks,
        JSON.stringify({
          hooks: {
            SessionStart: [
              { command: 'node /other-plugin/session-start.js' },
              { hooks: [] },
              { command: 'node /repo/hooks/hosts/codex/session-start.js' },
            ],
          },
        }),
        'utf8'
      );
      await fs.writeFile(
        agyCliLegacyHooks,
        JSON.stringify({ 'agentic-senior-core': { Stop: [] }, 'sibling-cli-plugin': { PreToolUse: [] } }),
        'utf8'
      );

      const cursorGlobalHooks = path.join(tmpHome, '.cursor', 'hooks.json');
      await fs.mkdir(path.dirname(cursorGlobalHooks), { recursive: true });
      await fs.writeFile(
        cursorGlobalHooks,
        JSON.stringify({
          version: 1,
          hooks: {
            beforeShellExecution: [
              { command: 'echo user-shell' },
              { command: 'node "/repo/.agents/plugins/agentic-senior-core/hooks/hosts/cursor/before-shell.js"' },
            ],
          },
        }),
        'utf8'
      );

      const clineRule = path.join(tmpHome, 'Documents', 'Cline', 'Rules', 'agentic-senior-core.md');
      const rooRule = path.join(tmpHome, '.roo', 'rules', 'agentic-senior-core.md');
      const rooSkill = path.join(tmpHome, '.roo', 'skills', 'asc', 'SKILL.md');
      const kiloRule = path.join(tmpHome, '.config', 'kilo', 'rules', 'agentic-senior-core.md');
      const kiloPlugin = path.join(tmpHome, '.config', 'kilo', 'plugin', 'agentic-senior-core.js');
      const kiloAppData = path.join(env.APPDATA, 'kilo', 'plugin', 'agentic-senior-core.js');
      const kiroRule = path.join(tmpHome, '.kiro', 'steering', 'agentic-senior-core.md');
      const openhandsRule = path.join(tmpHome, '.openhands', 'microagents', 'agentic-senior-core.md');
      const windsurfRule = path.join(tmpHome, '.windsurf', 'rules', 'agentic-senior-core.md');
      const windsurfLegacy = path.join(tmpHome, '.codeium', 'windsurf', 'memories', 'global_rules.md');
      const copilotPrompt = path.join(vscodeUserPromptsDirectory(tmpHome, env), 'agentic-senior-core.instructions.md');

      for (const fp of [
        clineRule, rooRule, rooSkill, kiloRule, kiroRule, openhandsRule, windsurfLegacy,
      ]) {
        await fs.mkdir(path.dirname(fp), { recursive: true });
        await fs.writeFile(fp, '# Agentic Senior Core\n', 'utf8');
      }
      await fs.mkdir(path.dirname(windsurfRule), { recursive: true });
      await fs.writeFile(windsurfRule, '---\ntrigger: always_on\n---\n\n# Agentic Senior Core\n', 'utf8');
      await fs.mkdir(path.dirname(copilotPrompt), { recursive: true });
      await fs.writeFile(copilotPrompt, "---\napplyTo: '**'\n---\n\n# Agentic Senior Core\n", 'utf8');
      await fs.mkdir(path.dirname(kiloPlugin), { recursive: true });
      await fs.writeFile(kiloPlugin, '// Native Kilo / OpenCode Plugin for Agentic Senior Core\n', 'utf8');
      await fs.mkdir(path.dirname(kiloAppData), { recursive: true });
      await fs.writeFile(kiloAppData, '// Native Kilo / OpenCode Plugin for Agentic Senior Core\n', 'utf8');

      installGlobalGitPreCommitHook({ homeDir: tmpHome, applyGitConfig: false });

      await runUninstallCommand(['--global'], {
        cwd: tmpWorkspace,
        homeDir: tmpHome,
        env,
        skipGitConfig: true,
        skipAgyUnregister: true,
      });

      assert.equal(await exists(agyIde), false);
      assert.equal(await exists(agyCli), false);
      assert.deepEqual(JSON.parse(await fs.readFile(agyLegacyGlobalHooks, 'utf8')), { 'other-plugin': { Stop: [] } });
      assert.deepEqual(JSON.parse(await fs.readFile(agyCliLegacyHooks, 'utf8')), { 'sibling-cli-plugin': { PreToolUse: [] } });
      assert.equal(await exists(claudeManifest), false);
      assert.equal(await exists(codexRules), false);
      assert.equal(await exists(codexDirect), false);
      assert.equal(await exists(agentsAsc), false);
      assert.deepEqual(JSON.parse(await fs.readFile(agentsMarketplace, 'utf8')), { plugins: [{ name: 'keep-me' }] });
      assert.deepEqual(JSON.parse(await fs.readFile(codexLegacyHooks, 'utf8')), {
        hooks: {
          SessionStart: [
            { command: 'node /other-plugin/session-start.js' },
            { hooks: [] },
          ],
        },
      });

      const cleanedToml = await fs.readFile(codexToml, 'utf8');
      assert.match(cleanedToml, /model = "gpt-5"/);
      assert.match(cleanedToml, /\[hooks\.state\]/);
      assert.equal(cleanedToml.includes('agentic-senior-core'), false);

      const cleanedCursor = JSON.parse(await fs.readFile(cursorGlobalHooks, 'utf8'));
      assert.deepEqual(cleanedCursor.hooks.beforeShellExecution, [{ command: 'echo user-shell' }]);

      for (const removedPath of [
        clineRule,
        rooRule,
        rooSkill,
        kiloRule,
        kiloPlugin,
        kiloAppData,
        kiroRule,
        openhandsRule,
        windsurfRule,
        windsurfLegacy,
        copilotPrompt,
        path.join(tmpHome, '.asc', 'global-hooks'),
      ]) {
        assert.equal(await exists(removedPath), false, `Expected removal: ${removedPath}`);
      }
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
      await fs.rm(tmpWorkspace, { recursive: true, force: true });
    }
  });

  it('matches only ASC ~/.asc/global-hooks path in shouldUnsetGlobalHooksPath', () => {
    const winExpected = 'C:\\Users\\Alice\\.asc\\global-hooks';
    assert.equal(shouldUnsetGlobalHooksPath('C:/Users/Alice/.asc/global-hooks/', winExpected), true);
    assert.equal(shouldUnsetGlobalHooksPath('c:\\users\\alice\\.asc\\global-hooks', winExpected), true);
    assert.equal(shouldUnsetGlobalHooksPath('C:/Users/Alice/.my-custom-hooks', winExpected), false);
    assert.equal(shouldUnsetGlobalHooksPath('', winExpected), false);

    const posixExpected = '/home/alice/.asc/global-hooks';
    assert.equal(shouldUnsetGlobalHooksPath('/home/alice/.asc/global-hooks/', posixExpected), true);
    assert.equal(shouldUnsetGlobalHooksPath('/home/alice/.asc/global-hooks', posixExpected), true);
    assert.equal(shouldUnsetGlobalHooksPath('/home/alice/.custom-hooks', posixExpected), false);
  });

  it('preserves out-of-repo ASC state unless --purge-data is passed', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-data-home-'));
    const tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-uninstall-data-ws-'));
    const cfgDir = path.join(tmpHome, 'custom-asc-cfg');
    const env = {
      ...process.env,
      APPDATA: path.join(tmpHome, 'AppData', 'Roaming'),
      ASC_CONFIG_HOME: cfgDir,
    };

    try {
      const prefsFile = path.join(cfgDir, 'preferences.json');
      const teeFile = path.join(tmpHome, '.asc', 'state', 'token-saver', 'tee', 'log-abcdef123456.log');
      await fs.mkdir(path.dirname(prefsFile), { recursive: true });
      await fs.mkdir(path.dirname(teeFile), { recursive: true });
      await fs.writeFile(prefsFile, '{"rules":[]}', 'utf8');
      await fs.writeFile(teeFile, 'sample tee', 'utf8');

      await runUninstallCommand(['--all'], {
        cwd: tmpWorkspace,
        homeDir: tmpHome,
        env,
        skipGitConfig: true,
        skipAgyUnregister: true,
      });
      assert.equal(await exists(prefsFile), true, '--all without --purge-data must preserve preferences');
      assert.equal(await exists(teeFile), true, '--all without --purge-data must preserve tee cache');

      await runUninstallCommand(['--purge-data'], {
        cwd: tmpWorkspace,
        homeDir: tmpHome,
        env,
        skipGitConfig: true,
        skipAgyUnregister: true,
      });
      assert.equal(await exists(cfgDir), false, '--purge-data must remove ASC_CONFIG_HOME');
      assert.equal(await exists(path.join(tmpHome, '.asc', 'state', 'token-saver')), false, '--purge-data must remove token-saver state');
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
      await fs.rm(tmpWorkspace, { recursive: true, force: true });
    }
  });

  it('install/sync preserves user skills, sibling plugins, Antigravity CLI hooks, and warns on non-ASC AGENTS.md overwrite', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-install-surgical-home-'));
    const tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-install-surgical-ws-'));
    const env = {
      ...process.env,
      APPDATA: path.join(tmpHome, 'AppData', 'Roaming'),
      ASC_CONFIG_HOME: path.join(tmpHome, 'asc-data'),
    };
    const origCwd = process.cwd();
    const origLog = console.log;
    const logs = [];

    try {
      // 1. Workspace asc adapter preserves custom skills already present in .opencode/skills
      const wsCustomSkill = path.join(tmpWorkspace, '.opencode', 'skills', 'custom-team-skill', 'SKILL.md');
      await fs.mkdir(path.dirname(wsCustomSkill), { recursive: true });
      await fs.writeFile(wsCustomSkill, '# Custom Team Skill\n', 'utf8');

      process.chdir(tmpWorkspace);
      await runAdapterCommand(['--opencode']);
      assert.equal(await exists(wsCustomSkill), true, 'asc adapter must preserve existing custom workspace skills');
      assert.equal(await exists(path.join(tmpWorkspace, '.opencode', 'skills', 'asc', 'SKILL.md')), true);

      // 2. Global sync preserves Antigravity CLI user hooks, OpenCode/Codex custom skills, sibling plugins, and marketplace entries
      const agyCliPluginManifest = path.join(tmpHome, '.gemini', 'antigravity-cli', 'plugins', 'agentic-senior-core', 'plugin.json');
      const agyCliLegacyHooks = path.join(tmpHome, '.gemini', 'antigravity-cli', 'hooks.json');
      await fs.mkdir(path.dirname(agyCliPluginManifest), { recursive: true });
      await fs.writeFile(agyCliPluginManifest, JSON.stringify({ name: 'agentic-senior-core' }), 'utf8');
      await fs.writeFile(
        agyCliLegacyHooks,
        JSON.stringify({ 'agentic-senior-core': { Stop: [] }, 'user-custom-plugin': { PreToolUse: [] } }),
        'utf8'
      );

      const ocCustomSkill = path.join(tmpHome, '.config', 'opencode', 'skills', 'custom-skill', 'SKILL.md');
      const ocRules = path.join(tmpHome, '.config', 'opencode', 'AGENTS.md');
      const ocPlugin = path.join(tmpHome, '.config', 'opencode', 'plugins', 'agentic-senior-core.js');
      await fs.mkdir(path.dirname(ocCustomSkill), { recursive: true });
      await fs.mkdir(path.dirname(ocPlugin), { recursive: true });
      await fs.writeFile(ocCustomSkill, '# User OpenCode Skill\n', 'utf8');
      await fs.writeFile(ocRules, '# My Custom OpenCode Rules\n', 'utf8');
      await fs.writeFile(ocPlugin, '// Native OpenCode Plugin for Agentic Senior Core\n', 'utf8');

      const codexRules = path.join(tmpHome, '.codex', 'AGENTS.md');
      const agentsAscPlugin = path.join(tmpHome, '.agents', 'plugins', 'agentic-senior-core', '.codex-plugin', 'plugin.json');
      const codexCustomSkill = path.join(tmpHome, '.codex', 'skills', 'custom-skill', 'SKILL.md');
      const codexAscSkill = path.join(tmpHome, '.codex', 'skills', 'asc', 'SKILL.md');
      const agentsCustomSkill = path.join(tmpHome, '.agents', 'skills', 'custom-skill', 'SKILL.md');
      const siblingPlugin = path.join(tmpHome, '.agents', 'plugins', 'sibling-plugin', 'plugin.json');
      const marketplacePath = path.join(tmpHome, '.agents', 'plugins', 'marketplace.json');
      await fs.mkdir(path.dirname(codexRules), { recursive: true });
      await fs.mkdir(path.dirname(agentsAscPlugin), { recursive: true });
      await fs.mkdir(path.dirname(codexCustomSkill), { recursive: true });
      await fs.mkdir(path.dirname(codexAscSkill), { recursive: true });
      await fs.mkdir(path.dirname(agentsCustomSkill), { recursive: true });
      await fs.mkdir(path.dirname(siblingPlugin), { recursive: true });
      await fs.writeFile(codexRules, '# My Custom Codex Rules\n', 'utf8');
      await fs.writeFile(agentsAscPlugin, JSON.stringify({ name: 'agentic-senior-core' }), 'utf8');
      await fs.writeFile(codexCustomSkill, '# User Codex Skill\n', 'utf8');
      await fs.writeFile(codexAscSkill, '# Old ASC Skill\n', 'utf8');
      await fs.writeFile(agentsCustomSkill, '# User Agents Skill\n', 'utf8');
      await fs.writeFile(siblingPlugin, JSON.stringify({ name: 'sibling-plugin' }), 'utf8');
      await fs.writeFile(
        marketplacePath,
        JSON.stringify({ name: 'local', plugins: [{ name: 'sibling-plugin' }, { name: 'agentic-senior-core' }] }),
        'utf8'
      );

      console.log = (...args) => {
        logs.push(args.join(' '));
      };
      const syncRes = await syncInstalledGlobalTargets({
        homeDir: tmpHome,
        env,
        quiet: false,
        skipAgyRegister: true,
      });
      console.log = origLog;

      assert.ok(syncRes.updated.includes('antigravity'));
      assert.ok(syncRes.updated.includes('opencode'));
      assert.ok(syncRes.updated.includes('codex'));

      const agyHooksAfter = JSON.parse(await fs.readFile(agyCliLegacyHooks, 'utf8'));
      assert.deepEqual(agyHooksAfter, { 'user-custom-plugin': { PreToolUse: [] } });

      assert.equal(await exists(ocCustomSkill), true, 'OpenCode global user skill must be preserved');
      assert.equal(await exists(codexCustomSkill), true, 'Codex user skill must be preserved');
      assert.equal(await exists(agentsCustomSkill), true, '.agents user skill must be preserved');
      assert.equal(await exists(codexAscSkill), false, 'Old standalone ASC skill folder must be pruned');
      assert.equal(await exists(siblingPlugin), true, 'Sibling plugin under ~/.agents/plugins must be preserved');

      const marketplaceAfter = JSON.parse(await fs.readFile(marketplacePath, 'utf8'));
      assert.ok(marketplaceAfter.plugins.some((p) => p.name === 'sibling-plugin'));
      assert.ok(marketplaceAfter.plugins.some((p) => p.name === 'agentic-senior-core'));

      const output = logs.join('\n');
      assert.match(output, /Warning: overwriting existing non-ASC .*\.codex[\\/]+AGENTS\.md/);
      assert.match(output, /Warning: overwriting existing non-ASC .*\.config[\\/]+opencode[\\/]+AGENTS\.md/);
    } finally {
      console.log = origLog;
      process.chdir(origCwd);
      await fs.rm(tmpHome, { recursive: true, force: true });
      await fs.rm(tmpWorkspace, { recursive: true, force: true });
    }
  });
});

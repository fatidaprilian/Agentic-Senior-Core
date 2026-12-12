import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import {
  detectInstalledAscGlobalTargets,
  syncInstalledGlobalTargets,
} from '../lib/cli/commands/global.mjs';
import {
  detectInstalledWorkspaceAdapters,
  syncInstalledWorkspaceAdapters,
} from '../lib/cli/commands/adapter.mjs';
import { runUpdateCommand } from '../lib/cli/commands/update.mjs';

const execFileAsync = promisify(execFile);
const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');
const postinstallScript = path.join(repositoryRoot, 'scripts', 'postinstall.mjs');

async function exists(targetPath) {
  return fs.access(targetPath).then(() => true).catch(() => false);
}

describe('ASC Update & Global-Only Postinstall Auto-Sync', () => {
  it('detectInstalledAscGlobalTargets ignores empty IDE directories and non-ASC files', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-update-empty-'));
    try {
      await fs.mkdir(path.join(tmpHome, '.gemini'), { recursive: true });
      await fs.mkdir(path.join(tmpHome, '.claude'), { recursive: true });
      await fs.mkdir(path.join(tmpHome, '.codex'), { recursive: true });
      await fs.writeFile(path.join(tmpHome, '.codex', 'AGENTS.md'), '# Custom User Rules\n', 'utf8');
      await fs.mkdir(path.join(tmpHome, '.cursor'), { recursive: true });
      await fs.writeFile(path.join(tmpHome, '.cursor', 'hooks.json'), JSON.stringify({ version: 1, hooks: {} }), 'utf8');

      const detected = await detectInstalledAscGlobalTargets(tmpHome, { APPDATA: path.join(tmpHome, 'AppData', 'Roaming') });
      assert.deepEqual(detected, []);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('syncInstalledGlobalTargets updates only previously installed ASC global targets', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-update-sync-'));
    const env = { ...process.env, APPDATA: path.join(tmpHome, 'AppData', 'Roaming') };
    try {
      // Seed stale Antigravity + Roo ASC installations and an untouched Claude directory
      const agyPluginDir = path.join(tmpHome, '.gemini', 'config', 'plugins', 'agentic-senior-core');
      await fs.mkdir(agyPluginDir, { recursive: true });
      await fs.writeFile(path.join(agyPluginDir, 'plugin.json'), JSON.stringify({ name: 'agentic-senior-core', version: '0.0.1' }), 'utf8');

      const rooRulesPath = path.join(tmpHome, '.roo', 'rules', 'agentic-senior-core.md');
      await fs.mkdir(path.dirname(rooRulesPath), { recursive: true });
      await fs.writeFile(rooRulesPath, '# Agentic Senior Core\n\nSTALE_RULE_CONTENT\n', 'utf8');

      await fs.mkdir(path.join(tmpHome, '.claude'), { recursive: true });

      const result = await syncInstalledGlobalTargets({
        homeDir: tmpHome,
        env,
        quiet: true,
        skipAgyRegister: true,
      });

      assert.deepEqual(result.detected.sort(), ['antigravity', 'roo']);
      assert.deepEqual(result.updated.sort(), ['antigravity', 'roo']);
      assert.deepEqual(result.failed, []);

      const pkg = JSON.parse(await fs.readFile(path.join(repositoryRoot, 'package.json'), 'utf8'));
      const updatedAgyManifest = JSON.parse(await fs.readFile(path.join(agyPluginDir, 'plugin.json'), 'utf8'));
      assert.equal(updatedAgyManifest.version, pkg.version);

      const updatedRooRules = await fs.readFile(rooRulesPath, 'utf8');
      assert.ok(!updatedRooRules.includes('STALE_RULE_CONTENT'));
      assert.ok(updatedRooRules.includes('# Agentic Senior Core'));

      // Untouched Claude directory must remain untouched
      assert.equal(await exists(path.join(tmpHome, '.claude', 'skills', 'agentic-senior-core')), false);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('detectInstalledWorkspaceAdapters and syncInstalledWorkspaceAdapters skip non-ASC files and source repo', async () => {
    const selfDetected = await detectInstalledWorkspaceAdapters(repositoryRoot);
    assert.deepEqual(selfDetected, []);

    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-update-ws-'));
    try {
      // Non-ASC AGENTS.md must be ignored
      await fs.writeFile(path.join(tmpWs, 'AGENTS.md'), '# Project-specific agent guide\n', 'utf8');

      // Stale ASC Cursor adapter must be detected and synced
      const cursorRule = path.join(tmpWs, '.cursor', 'rules', 'agentic-senior-core.mdc');
      await fs.mkdir(path.dirname(cursorRule), { recursive: true });
      await fs.writeFile(cursorRule, '---\nalwaysApply: true\n---\n\n# Agentic Senior Core\n\nOLD_ADAPTER_CONTENT\n', 'utf8');

      const detected = await detectInstalledWorkspaceAdapters(tmpWs);
      assert.deepEqual(detected, ['cursor']);

      const syncRes = await syncInstalledWorkspaceAdapters(tmpWs, { quiet: true });
      assert.deepEqual(syncRes.updated, ['cursor']);

      const nextCursorRule = await fs.readFile(cursorRule, 'utf8');
      assert.ok(!nextCursorRule.includes('OLD_ADAPTER_CONTENT'));
      assert.ok(nextCursorRule.includes('# Agentic Senior Core'));
      assert.equal(await fs.readFile(path.join(tmpWs, 'AGENTS.md'), 'utf8'), '# Project-specific agent guide\n');
    } finally {
      await fs.rm(tmpWs, { recursive: true, force: true });
    }
  });

  it('runUpdateCommand supports --dry-run and --sync-only across global and workspace targets', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-cmd-home-'));
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-cmd-ws-'));
    const env = { ...process.env, APPDATA: path.join(tmpHome, 'AppData', 'Roaming') };

    try {
      const kiroRule = path.join(tmpHome, '.kiro', 'steering', 'agentic-senior-core.md');
      await fs.mkdir(path.dirname(kiroRule), { recursive: true });
      await fs.writeFile(kiroRule, '# Agentic Senior Core\n\nSTALE_KIRO\n', 'utf8');

      const clineRule = path.join(tmpWs, '.clinerules', 'agentic-senior-core.md');
      await fs.mkdir(path.dirname(clineRule), { recursive: true });
      await fs.writeFile(clineRule, '# Agentic Senior Core\n\nSTALE_CLINE\n', 'utf8');

      const dryRes = await runUpdateCommand(['--dry-run'], { cwd: tmpWs, homeDir: tmpHome, env, skipAgyRegister: true });
      assert.equal(dryRes.dryRun, true);
      assert.deepEqual(dryRes.globalDetected, ['kiro']);
      assert.deepEqual(dryRes.workspaceDetected, ['cline']);
      assert.ok((await fs.readFile(kiroRule, 'utf8')).includes('STALE_KIRO'));

      const syncRes = await runUpdateCommand(['--sync-only'], { cwd: tmpWs, homeDir: tmpHome, env, skipAgyRegister: true });
      assert.deepEqual(syncRes.globalResult.updated, ['kiro']);
      assert.deepEqual(syncRes.workspaceResult.updated, ['cline']);
      assert.ok(!(await fs.readFile(kiroRule, 'utf8')).includes('STALE_KIRO'));
      assert.ok(!(await fs.readFile(clineRule, 'utf8')).includes('STALE_CLINE'));
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
      await fs.rm(tmpWs, { recursive: true, force: true });
    }
  });

  it('postinstall.mjs syncs only on global npm installs and respects skip/CI guards', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-postinstall-'));
    const appDataDir = path.join(tmpHome, 'AppData', 'Roaming');

    const baseEnv = { ...process.env };
    delete baseEnv.CI;
    delete baseEnv.ASC_SKIP_POSTINSTALL;
    baseEnv.HOME = tmpHome;
    baseEnv.USERPROFILE = tmpHome;
    baseEnv.APPDATA = appDataDir;
    baseEnv.ASC_SKIP_AGY_REGISTER = '1';

    try {
      const windsurfRule = path.join(tmpHome, '.windsurf', 'rules', 'agentic-senior-core.md');
      await fs.mkdir(path.dirname(windsurfRule), { recursive: true });
      await fs.writeFile(windsurfRule, '---\ntrigger: always_on\n---\n\n# Agentic Senior Core\n\nSTALE_WINDSURF\n', 'utf8');
      await fs.mkdir(path.join(tmpHome, '.claude'), { recursive: true });

      // 1. Local install (npm_config_global unset) must be a no-op
      const localRes = await execFileAsync(process.execPath, [postinstallScript], {
        cwd: repositoryRoot,
        env: { ...baseEnv, npm_config_global: 'false' },
      });
      assert.equal(localRes.stdout.trim(), '');
      assert.ok((await fs.readFile(windsurfRule, 'utf8')).includes('STALE_WINDSURF'));

      // 2. Global install with ASC_SKIP_POSTINSTALL=1 or CI=true must be a no-op
      await execFileAsync(process.execPath, [postinstallScript], {
        cwd: repositoryRoot,
        env: { ...baseEnv, npm_config_global: 'true', ASC_SKIP_POSTINSTALL: '1' },
      });
      assert.ok((await fs.readFile(windsurfRule, 'utf8')).includes('STALE_WINDSURF'));

      await execFileAsync(process.execPath, [postinstallScript], {
        cwd: repositoryRoot,
        env: { ...baseEnv, npm_config_global: 'true', CI: 'true' },
      });
      assert.ok((await fs.readFile(windsurfRule, 'utf8')).includes('STALE_WINDSURF'));

      // 3. Global install without skip/CI syncs windsurf only and leaves .claude untouched
      const globalRes = await execFileAsync(process.execPath, [postinstallScript], {
        cwd: repositoryRoot,
        env: { ...baseEnv, npm_config_global: 'true' },
      });
      assert.match(globalRes.stdout, /Synced v\d+\.\d+\.\d+ to 1 installed global target\(s\): windsurf/);
      const syncedWindsurf = await fs.readFile(windsurfRule, 'utf8');
      assert.ok(!syncedWindsurf.includes('STALE_WINDSURF'));
      assert.ok(syncedWindsurf.includes('# Agentic Senior Core'));
      assert.equal(await exists(path.join(tmpHome, '.claude', 'skills', 'agentic-senior-core')), false);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });
});

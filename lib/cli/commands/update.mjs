import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepareSpawnInvocation } from '../ascx/windows-spawn.mjs';
import { detectInstalledAscGlobalTargets, syncInstalledGlobalTargets } from './global.mjs';
import { detectInstalledWorkspaceAdapters, syncInstalledWorkspaceAdapters } from './adapter.mjs';

const currentFilePath = fileURLToPath(import.meta.url);
const REPOSITORY_ROOT = path.resolve(path.dirname(currentFilePath), '..', '..', '..');
const PACKAGE_JSON = JSON.parse(fs.readFileSync(path.join(REPOSITORY_ROOT, 'package.json'), 'utf8'));
const PACKAGE_NAME = PACKAGE_JSON.name;
const CLI_VERSION = PACKAGE_JSON.version;

function printUpdateHelp() {
  console.log('Agentic Senior Core -- Self-Updater & Target Sync\n');
  console.log('Usage:');
  console.log(`  asc update                Update ${PACKAGE_NAME} to @latest and sync installed targets`);
  console.log('  asc update --sync-only    Skip npm install and re-sync already-installed global/workspace targets');
  console.log('  asc update --global-only  Sync only already-installed global targets (skip workspace adapters)');
  console.log('  asc update --dry-run      Show which installed targets would be updated without making changes');
}

function resolveGlobalPackageEntryBin(env, cwd) {
  const rootInv = prepareSpawnInvocation({
    executable: 'npm',
    args: ['root', '-g'],
    environment: env,
    cwd,
  });
  const rootRes = spawnSync(rootInv.command, rootInv.args || [], {
    ...rootInv.options,
    encoding: 'utf8',
  });
  if (rootRes.status === 0 && rootRes.stdout) {
    const globalRoot = rootRes.stdout.trim();
    if (globalRoot) {
      const candidate = path.join(globalRoot, ...PACKAGE_NAME.split('/'), 'bin', 'agentic-senior-core.js');
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return path.join(REPOSITORY_ROOT, 'bin', 'agentic-senior-core.js');
}

export async function runUpdateCommand(commandArguments = [], options = {}) {
  const knownFlags = new Set(['--help', '-h', '--sync-only', '--global-only', '--dry-run']);
  for (const arg of commandArguments) {
    if (!knownFlags.has(arg)) {
      console.error(`Unknown option: ${arg}`);
      printUpdateHelp();
      process.exit(1);
    }
  }

  if (commandArguments.includes('--help') || commandArguments.includes('-h')) {
    printUpdateHelp();
    return { help: true };
  }

  const syncOnly = commandArguments.includes('--sync-only');
  const globalOnly = commandArguments.includes('--global-only');
  const dryRun = commandArguments.includes('--dry-run');

  const cwd = options.cwd || process.cwd();
  const homeDir = options.homeDir || os.homedir();
  const env = options.env || process.env;
  const skipAgyRegister = Boolean(options.skipAgyRegister);

  if (dryRun) {
    const globalDetected = await detectInstalledAscGlobalTargets(homeDir, env);
    const workspaceDetected = globalOnly ? [] : await detectInstalledWorkspaceAdapters(cwd);
    console.log(`Agentic Senior Core v${CLI_VERSION} -- Update Dry Run\n`);
    console.log(`Global targets installed (${globalDetected.length}): ${globalDetected.length > 0 ? globalDetected.join(', ') : 'none'}`);
    if (!globalOnly) {
      console.log(`Workspace adapters installed (${workspaceDetected.length}): ${workspaceDetected.length > 0 ? workspaceDetected.join(', ') : 'none'}`);
    }
    return { dryRun: true, globalDetected, workspaceDetected };
  }

  if (syncOnly) {
    const globalResult = await syncInstalledGlobalTargets({ homeDir, env, skipAgyRegister });
    const workspaceResult = globalOnly
      ? { detected: [], updated: [], failed: [] }
      : await syncInstalledWorkspaceAdapters(cwd);

    if (globalResult.detected.length === 0 && workspaceResult.detected.length === 0) {
      console.log('No existing ASC installations detected. Run "asc global" to configure your AI hosts, or "asc adapter --<host>" for a workspace.');
      return { globalResult, workspaceResult };
    }

    if (globalResult.updated.length > 0) {
      console.log(`Synced v${CLI_VERSION} to ${globalResult.updated.length} global target(s): ${globalResult.updated.join(', ')}.`);
    }
    if (workspaceResult.updated.length > 0) {
      console.log(`Synced v${CLI_VERSION} to ${workspaceResult.updated.length} workspace adapter(s): ${workspaceResult.updated.join(', ')}.`);
    }
    return { globalResult, workspaceResult };
  }

  console.log(`Updating ${PACKAGE_NAME} (current: v${CLI_VERSION})...`);
  const installEnv = { ...env, ASC_SKIP_POSTINSTALL: '1' };
  const installInv = prepareSpawnInvocation({
    executable: 'npm',
    args: ['install', '-g', `${PACKAGE_NAME}@latest`],
    environment: installEnv,
    cwd,
  });
  const installRes = spawnSync(installInv.command, installInv.args || [], {
    ...installInv.options,
    stdio: 'inherit',
  });
  if (installRes.status !== 0) {
    console.error(`npm install -g ${PACKAGE_NAME}@latest failed (exit code ${installRes.status ?? 1}).`);
    process.exit(installRes.status || 1);
  }

  const entryBin = resolveGlobalPackageEntryBin(env, cwd);
  const syncArgs = [entryBin, 'update', '--sync-only'];
  if (globalOnly) syncArgs.push('--global-only');
  const syncRes = spawnSync(process.execPath, syncArgs, {
    cwd,
    env,
    stdio: 'inherit',
  });
  if (syncRes.status !== 0) {
    process.exit(syncRes.status || 1);
  }

  return { updatedViaNpm: true, entryBin };
}

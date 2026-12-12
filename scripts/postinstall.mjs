#!/usr/bin/env node
/**
 * Safe global-only postinstall sync.
 * When installed globally (`npm_config_global === 'true'`), re-syncs only
 * hosts where Agentic Senior Core was already installed, never touching fresh
 * IDE directories or local project repositories.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const isDisabled = process.env.ASC_SKIP_POSTINSTALL === '1'
  || process.env.CI === 'true'
  || process.env.CI === '1'
  || process.env.npm_config_global !== 'true';

if (isDisabled) {
  process.exit(0);
}

try {
  const currentFilePath = fileURLToPath(import.meta.url);
  const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'));
  const { syncInstalledGlobalTargets } = await import('../lib/cli/commands/global.mjs');

  const res = await syncInstalledGlobalTargets({
    homeDir: os.homedir(),
    env: process.env,
    quiet: true,
  });

  if (res.updated.length > 0) {
    console.log(`[asc] Synced v${pkg.version} to ${res.updated.length} installed global target(s): ${res.updated.join(', ')}.`);
  }
} catch (err) {
  if (process.env.ASC_DEBUG === '1') {
    console.error(`[asc] postinstall sync skipped: ${err && err.message ? err.message : String(err)}`);
  }
}
process.exit(0);

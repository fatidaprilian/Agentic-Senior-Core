import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { runDoctorChecks } from '../lib/cli/commands/doctor.mjs';

const execFileAsync = promisify(execFile);
const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

describe('ASC Doctor Hook & Config Diagnostics', () => {
  it('passes all manifest, hook dry-run, and config checks on repository bundle with finite latencies', () => {
    const res = runDoctorChecks({ cwd: repositoryRoot });
    assert.equal(res.ok, true);
    assert.equal(res.summary.failed, 0);
    assert.ok(res.summary.totalHookLatencyMs >= 0);

    const hookChecks = res.checks.filter((c) => c.name.startsWith('hook:'));
    assert.equal(hookChecks.length, 10);
    for (const check of hookChecks) {
      assert.equal(check.status, 'pass', `${check.name} should pass: ${check.detail}`);
      assert.ok(typeof check.latencyMs === 'number' && check.latencyMs >= 0);
    }
  });

  it('fails cleanly when pluginRoot is missing required manifests and hook scripts', async () => {
    const emptyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-doctor-empty-'));
    try {
      const res = runDoctorChecks({ cwd: repositoryRoot, pluginRoot: emptyDir, homeDir: emptyDir });
      assert.equal(res.ok, false);
      assert.ok(res.summary.failed >= 4);
    } finally {
      await fs.rm(emptyDir, { recursive: true, force: true });
    }
  });

  it('executes asc doctor --json cleanly via CLI entrypoint', async () => {
    const binPath = path.join(repositoryRoot, 'bin', 'agentic-senior-core.js');
    const { stdout } = await execFileAsync(process.execPath, [binPath, 'doctor', '--json'], {
      cwd: repositoryRoot,
    });
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.ok, true);
    assert.ok(Array.isArray(parsed.checks));
  });
});

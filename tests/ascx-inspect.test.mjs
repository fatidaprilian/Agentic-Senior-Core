import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveProjectTeeDirectory,
  extractTeeIdFromPath,
  writeRawTeeFile,
} from '../lib/cli/ascx/tee-writer.mjs';
import { runAscxInspect } from '../lib/cli/ascx/inspect.mjs';
import { buildCompactAscxFooter } from '../lib/cli/ascx/formatter.mjs';
import { runAscx } from '../lib/cli/ascx/runtime.mjs';

describe('WP-1: Project-isolated tee, ascx inspect, and internal budget thresholds', () => {
  it('isolates tee directory per project under ASC_CONFIG_HOME/projects/<hash>/tee', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ascx-proj-tee-'));
    const prevCfg = process.env.ASC_CONFIG_HOME;
    process.env.ASC_CONFIG_HOME = tmpRoot;
    try {
      const projA = path.join(tmpRoot, 'proj-a');
      const projB = path.join(tmpRoot, 'proj-b');
      await fs.mkdir(projA, { recursive: true });
      await fs.mkdir(projB, { recursive: true });

      const teeA = resolveProjectTeeDirectory(projA);
      const teeB = resolveProjectTeeDirectory(projB);
      assert.notEqual(teeA, teeB);
      assert.ok(teeA.startsWith(path.join(tmpRoot, 'projects')));
      assert.ok(teeA.endsWith(`${path.sep}tee`));
    } finally {
      if (prevCfg === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevCfg;
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('supports --lines, --grep, --tail, --list, and hard cap of 80 lines in runAscxInspect', async () => {
    const tmpTee = await fs.mkdtemp(path.join(os.tmpdir(), 'ascx-inspect-'));
    try {
      const bodyLines = Array.from({ length: 120 }, (_, i) => {
        const lineNum = i + 1;
        return lineNum === 42 || lineNum === 88
          ? `ERROR line ${lineNum}: validation failed`
          : `info line ${lineNum}: ok`;
      }).join('\n');

      const teePath = await writeRawTeeFile({
        commandText: 'npm test',
        exitCode: 1,
        rawOutput: bodyLines,
        teeDirectoryPath: tmpTee,
      });
      const teeId = extractTeeIdFromPath(teePath);
      assert.match(teeId, /^[a-f0-9]{12}$/);

      const listRes = await runAscxInspect(['--list'], { teeDirectoryPath: tmpTee });
      assert.equal(listRes.exitCode, 0);
      assert.ok(listRes.stdout.includes(teeId));

      const grepRes = await runAscxInspect([teeId, '--grep', 'validation failed'], { teeDirectoryPath: tmpTee });
      assert.equal(grepRes.exitCode, 0);
      assert.ok(grepRes.stdout.includes('ERROR line 42'));
      assert.ok(grepRes.stdout.includes('ERROR line 88'));
      assert.ok(!grepRes.stdout.includes('info line 1:'));

      const linesRes = await runAscxInspect([teeId, '--lines', '40-43'], { teeDirectoryPath: tmpTee });
      assert.equal(linesRes.exitCode, 0);
      assert.ok(linesRes.stdout.includes('40: info line 40: ok'));
      assert.ok(linesRes.stdout.includes('42: ERROR line 42: validation failed'));
      assert.ok(!linesRes.stdout.includes('44: info line 44: ok'));

      const tailRes = await runAscxInspect([teeId, '--tail', '5'], { teeDirectoryPath: tmpTee });
      assert.equal(tailRes.exitCode, 0);
      assert.ok(tailRes.stdout.includes('116: info line 116: ok'));
      assert.ok(tailRes.stdout.includes('120: info line 120: ok'));

      const defaultCapRes = await runAscxInspect([teeId], { teeDirectoryPath: tmpTee });
      assert.equal(defaultCapRes.exitCode, 0);
      assert.ok(defaultCapRes.stdout.includes('truncated 40 more lines'));
    } finally {
      await fs.rm(tmpTee, { recursive: true, force: true });
    }
  });

  it('rejects invalid tee IDs and path traversal attempts', async () => {
    const tmpTee = await fs.mkdtemp(path.join(os.tmpdir(), 'ascx-sec-'));
    try {
      for (const badId of ['../secret', 'foo/bar', 'not-a-hex-id', '123']) {
        const res = await runAscxInspect([badId], { teeDirectoryPath: tmpTee });
        assert.equal(res.exitCode, 1);
        assert.ok(res.stderr.includes('invalid tee ID'));
      }
      const missing = await runAscxInspect(['abcdef123456'], { teeDirectoryPath: tmpTee });
      assert.equal(missing.exitCode, 1);
    } finally {
      await fs.rm(tmpTee, { recursive: true, force: true });
    }
  });

  it('formats compact footer with ascx inspect hint instead of full disk path when tee exists', () => {
    const withTee = buildCompactAscxFooter({
      filterName: 'pytest-summary',
      exitCode: 1,
      rawTokens: 1500,
      outputTokens: 120,
      reductionPercent: 92,
      rawTeePath: '/tmp/projects/abc/tee/pytest-a1b2c3d4e5f6.log',
    });
    assert.equal(
      withTee,
      '[ascx: pytest-summary | exit 1 | 1500->120t (-92%) | detail: ascx inspect a1b2c3d4e5f6 --grep "<term>"]',
    );
    assert.ok(!withTee.includes('/tmp/projects/'));

    const withoutTee = buildCompactAscxFooter({
      filterName: 'npm-test-summary',
      exitCode: 0,
      rawTokens: 500,
      outputTokens: 40,
      reductionPercent: 92,
      rawTeePath: null,
    });
    assert.equal(withoutTee, '[ascx: npm-test-summary | exit 0 | 500->40t (-92%)]');
  });

  it('applies internal --budget=short vs --budget=long passthrough thresholds automatically', async () => {
    delete process.env.ASC_CACHE_SAFE;
    delete process.env.ASCX_FORCE_COMPRESS;
    // 55 lines, ~3,000 chars: passes through under --budget=short (4000c/100l), compresses under --budget=long (1200c/35l).
    const lines = Array.from({ length: 55 }, (_, i) => `ok ${i + 1} - assertion case number ${i + 1} passed cleanly`).join('\n');
    const stdout = `${lines}\n# tests 55\n# pass 55\n# fail 0\n`;

    const shortRes = await runAscx(['--budget=short', 'npm', 'test'], {
      executeCommand: async () => ({ stdout, stderr: '', exitCode: 0 }),
    });
    assert.equal(shortRes.compressed, false);
    assert.equal(shortRes.stdout, stdout);

    const longRes = await runAscx(['--budget=long', 'npm', 'test'], {
      executeCommand: async () => ({ stdout, stderr: '', exitCode: 0 }),
    });
    assert.equal(longRes.compressed, true);
    assert.ok(longRes.stdout.length < stdout.length);
  });
});

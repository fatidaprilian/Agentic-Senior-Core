import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { runAscx } from '../lib/cli/ascx/runtime.mjs';
import { writeRawTeeFile } from '../lib/cli/ascx/tee-writer.mjs';

const capture = {
    stdout: 'On branch main\nnothing to commit, working tree clean\n',
    stderr: '',
    exitCode: 0,
};

function fakeExecuteCommand() {
    return Promise.resolve({ ...capture });
}

describe('ASC_CACHE_SAFE mode', () => {
    it('emits raw output with the cache-safe footer when ASC_CACHE_SAFE=1', async () => {
        process.env.ASC_CACHE_SAFE = '1';
        try {
            const result = await runAscx(['git', 'status'], { executeCommand: fakeExecuteCommand });

            assert.equal(result.exitCode, 0);
            assert.equal(result.compressed, false);
            assert.ok(result.stdout.startsWith(capture.stdout), 'raw stdout must pass through unchanged');
            assert.ok(
                result.stdout.includes('classification: compressible (cache-safe passthrough)'),
                'footer must mark cache-safe passthrough',
            );
            assert.ok(result.stdout.includes('filter: none (cache-safe)'));
        } finally {
            delete process.env.ASC_CACHE_SAFE;
        }
    });

    it('keeps normal passthrough behavior when ASC_CACHE_SAFE is unset', async () => {
        delete process.env.ASC_CACHE_SAFE;
        const result = await runAscx(['NODE_ENV=test', 'git', 'status'], {
            executeCommand: fakeExecuteCommand,
        });

        assert.equal(result.stdout, capture.stdout);
        assert.equal(result.compressed, false);
        assert.ok(!result.stdout.includes('[ascx]'), 'no footer may be appended when the mode is off');
    });
});

describe('Cache-safe thresholds & deterministic tee', () => {
    it('passes through small passing output verbatim with zero footer bloat', async () => {
        delete process.env.ASC_CACHE_SAFE;
        delete process.env.ASCX_FORCE_COMPRESS;
        const result = await runAscx(['git', 'status'], { executeCommand: fakeExecuteCommand });
        assert.equal(result.stdout, capture.stdout);
        assert.equal(result.compressed, false);
        assert.equal(result.rawTeePath, null);
    });

    it('passes through medium failing diagnostics verbatim to prevent extra diagnostic turns', async () => {
        delete process.env.ASC_CACHE_SAFE;
        delete process.env.ASCX_FORCE_COMPRESS;
        const failingCapture = {
            stdout: 'not ok 1 - fails validation\nAssertionError: expected 400 to equal 200\n',
            stderr: 'at tests/api.test.mjs:14:5\n',
            exitCode: 1,
        };
        const result = await runAscx(['npm', 'test'], {
            executeCommand: async () => failingCapture,
        });
        assert.equal(result.exitCode, 1);
        assert.equal(result.stdout, failingCapture.stdout);
        assert.equal(result.stderr, failingCapture.stderr);
        assert.equal(result.compressed, false);
        assert.equal(result.rawTeePath, null);
    });

    it('compresses large verbose passing output with a compact 1-line footer', async () => {
        delete process.env.ASC_CACHE_SAFE;
        delete process.env.ASCX_FORCE_COMPRESS;
        delete process.env.ASCX_VERBOSE_FOOTER;
        const passingLines = Array.from({ length: 80 }, (_, idx) => `ok ${idx + 1} - test case ${idx + 1} passed`).join('\n');
        const largeStdout = `${passingLines}\n# tests 80\n# pass 80\n# fail 0\n`;
        const result = await runAscx(['npm', 'test'], {
            executeCommand: async () => ({ stdout: largeStdout, stderr: '', exitCode: 0 }),
        });
        assert.equal(result.compressed, true);
        assert.ok(result.stdout.length < largeStdout.length);
        assert.match(result.stdout, /^\[ascx: npm-test-summary \| exit 0 \| \d+->\d+t \(-\d+(?:\.\d+)?%\)\]$/m);
        assert.equal(result.rawTeePath, null);
    });

    it('writes deterministic SHA-256 tee filenames without wall-clock timestamp drift', async () => {
        const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ascx-tee-det-'));
        try {
            const firstPath = await writeRawTeeFile({
                commandText: 'npm test',
                exitCode: 1,
                rawOutput: 'AssertionError: deterministic check',
                teeDirectoryPath: tmpDir,
            });
            const secondPath = await writeRawTeeFile({
                commandText: 'npm test',
                exitCode: 1,
                rawOutput: 'AssertionError: deterministic check',
                teeDirectoryPath: tmpDir,
            });
            assert.equal(firstPath, secondPath);
            assert.match(path.basename(firstPath), /^npm-test-[a-f0-9]{12}\.log$/);
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });
});

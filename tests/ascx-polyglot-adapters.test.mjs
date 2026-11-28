import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { classifyAscxInvocation, parseAscxCommand } from '../lib/cli/ascx/lexer.mjs';
import { runAscx } from '../lib/cli/ascx/runtime.mjs';

describe('Polyglot ascx Test Adapters (pytest, go test, cargo test)', () => {
  it('classifies pytest, python -m pytest, go test, and cargo test accurately', () => {
    assert.equal(classifyAscxInvocation(parseAscxCommand(['pytest', '-q'])).adapterName, 'pytest');
    assert.equal(classifyAscxInvocation(parseAscxCommand(['python', '-m', 'pytest', 'tests/'])).adapterName, 'pytest');
    assert.equal(classifyAscxInvocation(parseAscxCommand(['go', 'test', './...'])).adapterName, 'go-test');
    assert.equal(classifyAscxInvocation(parseAscxCommand(['cargo', 'test', '--all'])).adapterName, 'cargo-test');
    assert.equal(classifyAscxInvocation(parseAscxCommand(['go', 'build', './...'])).kind, 'passthrough');
  });

  it('compresses verbose passing pytest output while preserving failure diagnostics', async () => {
    const verbosePass = [
      ...Array.from({ length: 70 }, (_, i) => `tests/test_api.py::test_case_${i + 1} PASSED [ ${i + 1}%]`),
      '============================== 70 passed in 0.84s ==============================',
    ].join('\n');

    const passRes = await runAscx(['pytest', '-v'], {
      executeCommand: async () => ({ stdout: verbosePass, stderr: '', exitCode: 0 }),
    });
    assert.equal(passRes.compressed, true);
    assert.ok(passRes.stdout.includes('pytest summary:'));
    assert.ok(passRes.stdout.includes('70 passed'));
    assert.ok(passRes.stdout.length < verbosePass.length);

    const prevForce = process.env.ASCX_FORCE_COMPRESS;
    process.env.ASCX_FORCE_COMPRESS = '1';
    try {
      const failStdout = [
        '=================================== FAILURES ===================================',
        '_____________________________ test_token_rejection _____________________________',
        'tests/test_auth.py:42: AssertionError',
        'E       AssertionError: assert 200 == 401',
        '=========================== short test summary info ============================',
        'FAILED tests/test_auth.py::test_token_rejection - AssertionError: assert 200 == 401',
        '1 failed, 69 passed in 1.12s',
      ].join('\n');

      const failRes = await runAscx(['python', '-m', 'pytest'], {
        executeCommand: async () => ({ stdout: failStdout, stderr: '', exitCode: 1 }),
      });
      assert.equal(failRes.exitCode, 1);
      assert.ok(failRes.stdout.includes('tests/test_auth.py:42'));
      assert.ok(failRes.stdout.includes('assert 200 == 401'));
    } finally {
      if (prevForce === undefined) delete process.env.ASCX_FORCE_COMPRESS;
      else process.env.ASCX_FORCE_COMPRESS = prevForce;
    }
  });

  it('compresses go test and cargo test passing suites and keeps file:line on failure', async () => {
    const goPass = [
      ...Array.from({ length: 65 }, (_, i) => `=== RUN   TestHandler${i}\n--- PASS: TestHandler${i} (0.00s)`),
      'ok  \tgithub.com/acme/svc/internal/api\t0.142s',
    ].join('\n');
    const goRes = await runAscx(['go', 'test', './...'], {
      executeCommand: async () => ({ stdout: goPass, stderr: '', exitCode: 0 }),
    });
    assert.equal(goRes.compressed, true);
    assert.ok(goRes.stdout.includes('go test summary:'));
    assert.ok(goRes.stdout.includes('ok  \tgithub.com/acme/svc/internal/api'));

    const cargoPass = [
      'running 70 tests',
      ...Array.from({ length: 70 }, (_, i) => `test parser::case_${i} ... ok`),
      'test result: ok. 70 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.12s',
    ].join('\n');
    const cargoRes = await runAscx(['cargo', 'test'], {
      executeCommand: async () => ({ stdout: cargoPass, stderr: '', exitCode: 0 }),
    });
    assert.equal(cargoRes.compressed, true);
    assert.ok(cargoRes.stdout.includes('cargo test summary:'));
    assert.ok(cargoRes.stdout.includes('test result: ok. 70 passed'));

    const prevForce = process.env.ASCX_FORCE_COMPRESS;
    process.env.ASCX_FORCE_COMPRESS = '1';
    try {
      const goFail = '--- FAIL: TestAuth (0.01s)\n    auth_test.go:29: expected 401 got 200\nFAIL\tgithub.com/acme/svc/auth\t0.02s\n';
      const goFailRes = await runAscx(['go', 'test', './auth'], {
        executeCommand: async () => ({ stdout: goFail, stderr: '', exitCode: 1 }),
      });
      assert.equal(goFailRes.exitCode, 1);
      assert.ok(goFailRes.stdout.includes('auth_test.go:29'));

      const cargoFail = [
        'running 2 tests',
        'test routes::rejects_invalid ... FAILED',
        "thread 'routes::rejects_invalid' panicked at src/routes.rs:88:9:",
        'assertion `left == right` failed',
        'test result: FAILED. 1 passed; 1 failed; 0 ignored',
      ].join('\n');
      const cargoFailRes = await runAscx(['cargo', 'test'], {
        executeCommand: async () => ({ stdout: cargoFail, stderr: '', exitCode: 1 }),
      });
      assert.equal(cargoFailRes.exitCode, 1);
      assert.ok(cargoFailRes.stdout.includes('src/routes.rs:88:9'));
    } finally {
      if (prevForce === undefined) delete process.env.ASCX_FORCE_COMPRESS;
      else process.env.ASCX_FORCE_COMPRESS = prevForce;
    }
  });
});

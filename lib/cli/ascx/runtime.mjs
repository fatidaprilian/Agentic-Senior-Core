import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

import { compressGitDiffOutput } from './adapters/git-diff.mjs';
import { compressGitStatusOutput } from './adapters/git-status.mjs';
import { compressNpmTestOutput } from './adapters/npm-test.mjs';
import { compressNpmRunBuildOutput } from './adapters/npm-run-build.mjs';
import { compressNpmInstallOutput } from './adapters/npm-install.mjs';
import { compressTscOutput } from './adapters/tsc.mjs';
import { compressRgOutput } from './adapters/rg.mjs';
import { compressPytestOutput } from './adapters/pytest.mjs';
import { compressGoTestOutput } from './adapters/go-test.mjs';
import { compressCargoTestOutput } from './adapters/cargo-test.mjs';
import { buildAscxFooter, buildCompactAscxFooter, shouldWriteSafetyTee } from './formatter.mjs';
import { classifyAscxInvocation, parseAscxCommand } from './lexer.mjs';
import { writeRawTeeFile } from './tee-writer.mjs';
import { prepareSpawnInvocation } from './windows-spawn.mjs';

export const PASSTHROUGH_CHAR_LIMIT = 2400;
export const PASSTHROUGH_LINE_LIMIT = 60;
export const FAILURE_PASSTHROUGH_CHAR_LIMIT = 8000;
export const FAILURE_PASSTHROUGH_LINE_LIMIT = 180;
export const MIN_NET_REDUCTION_PERCENT = 15;

const ADAPTERS = {
  'git-diff': compressGitDiffOutput,
  'git-status': compressGitStatusOutput,
  'npm-test': compressNpmTestOutput,
  'npm-run-build': compressNpmRunBuildOutput,
  'npm-install': compressNpmInstallOutput,
  'tsc': compressTscOutput,
  'rg': compressRgOutput,
  'pytest': compressPytestOutput,
  'go-test': compressGoTestOutput,
  'cargo-test': compressCargoTestOutput,
};

const VERIFICATION_ADAPTERS = new Set(['npm-test', 'npm-run-build', 'tsc', 'pytest', 'go-test', 'cargo-test']);
const requireCJS = createRequire(import.meta.url);
let cachedRecordVerification = null;

function tryRecordVerificationOutcome(cwd, payload) {
  try {
    if (!cachedRecordVerification) {
      const store = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/core/evidence-store.cjs');
      cachedRecordVerification = store.recordVerificationOutcome;
    }
    if (typeof cachedRecordVerification === 'function') {
      cachedRecordVerification(cwd, payload);
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write(`[ascx-evidence] ${err.message}\n`);
    }
  }
}

function runSpawnedCommand(parsedCommand, options = {}) {
  const {
    cwd = process.cwd(),
    env = process.env,
    shell = false,
  } = options;

  return new Promise((resolve) => {
    const prepared = prepareSpawnInvocation(parsedCommand, { cwd, env, shell });
    const childProcess = prepared.args === undefined
      ? spawn(prepared.command, prepared.options)
      : spawn(prepared.command, prepared.args, prepared.options);
    let stdout = '';
    let stderr = '';

    childProcess.stdout?.setEncoding('utf8');
    childProcess.stderr?.setEncoding('utf8');
    childProcess.stdout?.on('data', (chunk) => {
      stdout += chunk;
    });
    childProcess.stderr?.on('data', (chunk) => {
      stderr += chunk;
    });
    childProcess.on('error', (error) => {
      stderr += `${error.name}: ${error.message}\n`;
    });
    childProcess.on('close', (exitCode) => {
      resolve({
        stdout,
        stderr,
        exitCode: typeof exitCode === 'number' ? exitCode : 1,
      });
    });
  });
}

function combineOutput(stdout, stderr) {
  return [stdout, stderr].filter(Boolean).join('\n');
}

function rawPassthrough(capture, parsedCommand, classification) {
  return {
    stdout: capture.stdout,
    stderr: capture.stderr,
    exitCode: capture.exitCode,
    parsedCommand,
    classification,
    compressed: false,
    rawTeePath: null,
  };
}

async function formatCompressedResult({
  adapterResult,
  capture,
  classification,
  commandText,
  cwd,
  teeDirectoryPath,
}) {
  const forceCompress = process.env.ASCX_FORCE_COMPRESS === '1';
  if (!forceCompress && adapterResult.confident !== true) {
    return null;
  }

  const rawOutput = combineOutput(capture.stdout, capture.stderr);
  const preliminaryFooter = buildAscxFooter({
    classification: classification.kind,
    commandText,
    compactOutput: adapterResult.output,
    exitCode: capture.exitCode,
    filterName: adapterResult.filterName,
    rawOutput,
    rawTeePath: null,
  });
  if (!forceCompress && preliminaryFooter.reductionPercent < MIN_NET_REDUCTION_PERCENT) {
    return null;
  }

  const rawTeePath = shouldWriteSafetyTee({
    adapterResult,
    exitCode: capture.exitCode,
    reductionPercent: preliminaryFooter.reductionPercent,
  })
    ? await writeRawTeeFile({
      commandText,
      cwd,
      exitCode: capture.exitCode,
      rawOutput,
      teeDirectoryPath,
    })
    : null;
  const footer = buildAscxFooter({
    classification: classification.kind,
    commandText,
    compactOutput: adapterResult.output,
    exitCode: capture.exitCode,
    filterName: adapterResult.filterName,
    rawOutput,
    rawTeePath,
  });
  const compactFooterText = buildCompactAscxFooter({
    filterName: adapterResult.filterName,
    exitCode: capture.exitCode,
    rawTokens: footer.rawTokens,
    outputTokens: footer.outputTokens,
    reductionPercent: footer.reductionPercent,
    rawTeePath,
  });
  const verbose = process.env.ASCX_VERBOSE_FOOTER === '1';
  const candidateStdout = verbose
    ? `${adapterResult.output}\n\n${footer.text}\n`
    : `${adapterResult.output}\n${compactFooterText}\n`;

  if (
    !forceCompress
    && (candidateStdout.length >= rawOutput.length || footer.reductionPercent < MIN_NET_REDUCTION_PERCENT)
  ) {
    if (rawTeePath) {
      try {
        await fs.unlink(rawTeePath);
      } catch {
        // Ignore cleanup failure for fallback path.
      }
    }
    return null;
  }

  return {
    stdout: candidateStdout,
    stderr: '',
    exitCode: capture.exitCode,
    compressed: adapterResult.confident === true,
    rawTeePath,
    footer,
    adapterResult,
  };
}

export async function runAscx(commandArguments, options = {}) {
  const {
    cwd = process.cwd(),
    executeCommand = runSpawnedCommand,
    teeDirectoryPath,
  } = options;
  const parsedCommand = parseAscxCommand(commandArguments);
  const classification = classifyAscxInvocation(parsedCommand);

  if (!parsedCommand.executable) {
    return {
      stdout: '',
      stderr: 'ascx: command is required\n',
      exitCode: 1,
      parsedCommand,
      classification,
      compressed: false,
      rawTeePath: null,
    };
  }

  const capture = await executeCommand(parsedCommand, {
    cwd,
    shell: classification.kind === 'unsafe-for-compression',
  });

  const shouldRecordVerification = options.executeCommand === undefined || options.recordVerification === true;
  if (shouldRecordVerification
    && classification.kind === 'compressible'
    && VERIFICATION_ADAPTERS.has(classification.adapterName)) {
    tryRecordVerificationOutcome(cwd, {
      tool: classification.adapterName,
      passed: capture.exitCode === 0,
      exitCode: capture.exitCode,
      host: 'ascx',
    });
  }

  // ASC_CACHE_SAFE=1: near-passthrough mode. PointFive (arXiv:2607.12161, 2,908
  // paired runs) found aggressive output compression can raise total billed cost
  // by breaking prompt-cache locality; only minimal compression was cost-neutral.
  // This mode emits raw output plus the cost-audit footer so billed cost can be
  // compared against default compression without uninstalling ascx.
  if (process.env.ASC_CACHE_SAFE === '1') {
    const footer = buildAscxFooter({
      classification: `${classification.kind} (cache-safe passthrough)`,
      commandText: parsedCommand.commandText,
      compactOutput: capture.stdout,
      exitCode: capture.exitCode,
      filterName: 'none (cache-safe)',
      rawOutput: combineOutput(capture.stdout, capture.stderr),
      rawTeePath: null,
    });
    return {
      stdout: `${capture.stdout}\n\n${footer.text}\n`,
      stderr: capture.stderr,
      exitCode: capture.exitCode,
      parsedCommand,
      classification,
      compressed: false,
      rawTeePath: null,
    };
  }

  if (classification.kind !== 'compressible') {
    return rawPassthrough(capture, parsedCommand, classification);
  }

  const rawCombined = combineOutput(capture.stdout, capture.stderr);
  const lineCount = rawCombined ? rawCombined.split(/\r?\n/u).length : 0;
  if (process.env.ASCX_FORCE_COMPRESS !== '1') {
    if (
      capture.exitCode !== 0
      && rawCombined.length <= FAILURE_PASSTHROUGH_CHAR_LIMIT
      && lineCount <= FAILURE_PASSTHROUGH_LINE_LIMIT
    ) {
      return rawPassthrough(capture, parsedCommand, classification);
    }
    if (
      capture.exitCode === 0
      && rawCombined.length <= PASSTHROUGH_CHAR_LIMIT
      && lineCount <= PASSTHROUGH_LINE_LIMIT
    ) {
      return rawPassthrough(capture, parsedCommand, classification);
    }
  }

  const adapter = ADAPTERS[classification.adapterName];
  const adapterResult = adapter({
    stdout: capture.stdout,
    stderr: capture.stderr,
    exitCode: capture.exitCode,
  });

  const formatted = await formatCompressedResult({
    adapterResult,
    capture,
    classification,
    commandText: parsedCommand.commandText,
    cwd,
    teeDirectoryPath,
  });
  if (!formatted) {
    return rawPassthrough(capture, parsedCommand, classification);
  }

  return {
    ...formatted,
    parsedCommand,
    classification,
  };
}

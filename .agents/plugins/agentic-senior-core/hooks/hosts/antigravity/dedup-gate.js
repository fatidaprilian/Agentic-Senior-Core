#!/usr/bin/env node
// Antigravity PostInvocation & PostToolUse dedup hook adapter.

const { readStdinJson } = require('../../core/io.cjs');
const { evaluateAntigravityTranscriptDedup } = require('../../core/dedup-eval.cjs');
const { makeSystemMessageStep } = require('../../path-util.cjs');

function run(data) {
  try {
    if (!data || data.stepIdx !== undefined) {
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }

    const res = evaluateAntigravityTranscriptDedup(data);
    if (res.findings.length === 0) {
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }

    const out = {
      injectSteps: res.findings.map(function (msg) { return makeSystemMessageStep(msg); }),
    };
    if (res.shouldBlock && res.invNum < 5) {
      out.terminationBehavior = 'force_continue';
    }
    process.stdout.write(JSON.stringify(out) + '\n');
  } catch (_) {
    process.stdout.write('{}\n');
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(3000, run, function () {
    process.stdout.write('{}\n');
    process.exit(0);
  });
}

module.exports = { run };

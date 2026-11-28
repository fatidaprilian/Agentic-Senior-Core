#!/usr/bin/env node
// Antigravity PostInvocation & PostToolUse hook adapter.

const { readStdinJson } = require('../../core/io.cjs');
const { evaluateAntigravityTranscriptEdits } = require('../../core/post-edit-eval.cjs');
const { makeSystemMessageStep } = require('../../path-util.cjs');

function run(data) {
  try {
    if (!data || data.stepIdx !== undefined) {
      // Antigravity PostToolUse strictly expects {} on stdout.
      process.stdout.write('{}\n');
      process.exit(0);
      return;
    }

    const res = evaluateAntigravityTranscriptEdits(data);
    if (res.findings.length > 0) {
      const out = {
        injectSteps: res.findings.map(function (f) { return makeSystemMessageStep(f); }),
      };
      if (res.hasBlockingFinding && res.invNum < 5) {
        out.terminationBehavior = 'force_continue';
      }
      process.stdout.write(JSON.stringify(out) + '\n');
    } else {
      process.stdout.write('{}\n');
    }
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

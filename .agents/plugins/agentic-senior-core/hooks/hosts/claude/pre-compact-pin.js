#!/usr/bin/env node
// Claude Code PreCompact hook adapter.
// Official spec (`PreCompact output`): exit 0 plain-text stdout becomes compaction instructions.

const { readStdinJson } = require('../../core/io.cjs');
const { getCompactPinContent } = require('../../core/pins.cjs');

function run() {
  process.stdout.write(getCompactPinContent() + '\n');
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(1000, run, run);
}

module.exports = { run };

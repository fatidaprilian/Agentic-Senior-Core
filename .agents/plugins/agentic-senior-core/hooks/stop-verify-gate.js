#!/usr/bin/env node
// Backwards-compatible shim — delegates to Antigravity Stop adapter.

const { readStdinJson } = require('./core/io.cjs');
const { run } = require('./hosts/antigravity/stop-verify-gate.js');

function allowStop() {
  process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
  process.exit(0);
}

readStdinJson(2500, run, allowStop);

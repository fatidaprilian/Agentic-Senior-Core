#!/usr/bin/env node
// Backwards-compatible shim — delegates to Antigravity PreInvocation adapter.

const { readStdinJson } = require('./core/io.cjs');
const { run } = require('./hosts/antigravity/ladder-pulse.js');

readStdinJson(2000, run, function () {
  process.stdout.write('{}\n');
  process.exit(0);
});

#!/usr/bin/env node
// Backwards-compatible PreCompact constraint-pinning shim.

const { readStdinJson } = require('./core/io.cjs');
const { getCompactPinContent } = require('./core/pins.cjs');
const { resolveExplicitHost, isAntigravityPayload, makeSystemMessageStep } = require('./path-util.cjs');

function dispatch(parsed) {
  const explicitHost = resolveExplicitHost();
  if (explicitHost === 'claude') {
    require('./hosts/claude/pre-compact-pin.js').run();
    return;
  }

  const pinContent = getCompactPinContent();
  if (explicitHost === 'antigravity' || (!explicitHost && isAntigravityPayload(parsed))) {
    process.stdout.write(JSON.stringify({
      injectSteps: [makeSystemMessageStep(pinContent)],
    }) + '\n');
  } else if (process.env.COPILOT_PLUGIN_DATA) {
    process.stdout.write(JSON.stringify({ additionalContext: pinContent }) + '\n');
  } else {
    require('./hosts/claude/pre-compact-pin.js').run();
    return;
  }
  process.exit(0);
}

readStdinJson(1000, dispatch, function () { dispatch(null); });

// Shared safe stdin JSON reader for hook adapters.
// Ensures single-invocation semantics with bounded timeout so hooks never stall host loops.

function readStdinJson(timeoutMs, onPayload, onEmpty) {
  const safeTimeout = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : 2500;
  const finishEmpty = typeof onEmpty === 'function' ? onEmpty : function () {};

  if (process.stdin.isTTY) {
    try { finishEmpty(); } catch (_) {}
    return;
  }

  let handled = false;
  let inputBuffer = '';

  const timer = setTimeout(function () {
    if (handled) return;
    handled = true;
    try { finishEmpty(); } catch (_) {}
  }, safeTimeout);

  function dispatch(payload) {
    if (handled) return;
    handled = true;
    clearTimeout(timer);
    if (payload && typeof payload === 'object') {
      try {
        onPayload(payload);
      } catch (_) {
        try { finishEmpty(); } catch (_) {}
      }
    } else {
      try { finishEmpty(); } catch (_) {}
    }
  }

  process.stdin.setEncoding('utf8');
  process.stdin.on('data', function (chunk) {
    inputBuffer += chunk;
    try {
      const parsed = JSON.parse(inputBuffer);
      dispatch(parsed);
    } catch (_) {
      // Wait for remaining JSON chunks.
    }
  });

  process.stdin.on('end', function () {
    if (handled) return;
    if (!inputBuffer.trim()) {
      dispatch(null);
      return;
    }
    try {
      dispatch(JSON.parse(inputBuffer));
    } catch (_) {
      dispatch(null);
    }
  });
}

module.exports = { readStdinJson };

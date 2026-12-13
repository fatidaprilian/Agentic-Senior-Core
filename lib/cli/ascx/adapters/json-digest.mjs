const DIAGNOSTIC_KEYS = new Set(['error', 'errors', 'message', 'detail', 'details', 'status', 'statusCode', 'code']);
const MAX_SCHEMA_DEPTH = 4;
const MAX_SCHEMA_KEYS = 12;

function unconfident() {
  return { filterName: 'json-digest', confident: false, truncated: false, output: '' };
}

function summarizeShape(val, depth = 0) {
  if (val === null) return 'null';
  if (Array.isArray(val)) {
    if (val.length === 0) return 'array(0)';
    if (depth >= MAX_SCHEMA_DEPTH) return `array(${val.length})`;
    return `array(${val.length})<${summarizeShape(val[0], depth + 1)}>`;
  }
  if (typeof val === 'object') {
    if (depth >= MAX_SCHEMA_DEPTH) return 'object';
    const keys = Object.keys(val);
    const shown = keys.slice(0, MAX_SCHEMA_KEYS).map((k) => `${k}: ${summarizeShape(val[k], depth + 1)}`);
    const suffix = keys.length > MAX_SCHEMA_KEYS ? `, +${keys.length - MAX_SCHEMA_KEYS} keys` : '';
    return `{ ${shown.join(', ')}${suffix} }`;
  }
  return typeof val;
}

function compactSampleValue(val, depth = 0) {
  if (val === null || typeof val !== 'object') {
    if (typeof val === 'string' && val.length > 120) {
      return `${val.slice(0, 117)}...`;
    }
    return val;
  }
  if (depth >= 2) {
    return Array.isArray(val) ? `[array(${val.length})]` : '[object]';
  }
  if (Array.isArray(val)) {
    return val.slice(0, 2).map((item) => compactSampleValue(item, depth + 1));
  }
  const out = {};
  const keys = Object.keys(val).slice(0, MAX_SCHEMA_KEYS);
  for (const k of keys) {
    out[k] = compactSampleValue(val[k], depth + 1);
  }
  return out;
}

/**
 * Produces a deterministic structural schema + bounded sample digest for large JSON payloads.
 */
export function compressJsonOutput({ stdout, stderr }) {
  const trimmed = String(stdout || '').trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) {
    return unconfident();
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return unconfident();
  }

  const lines = [];
  if (Array.isArray(parsed)) {
    lines.push(`JSON array (${parsed.length} items)`);
    lines.push(`item_schema: ${parsed.length > 0 ? summarizeShape(parsed[0], 0) : 'empty'}`);
    if (parsed.length > 0) {
      const samples = parsed.slice(0, 2).map((item) => compactSampleValue(item));
      lines.push(`samples: ${JSON.stringify(samples)}`);
    }
  } else if (parsed && typeof parsed === 'object') {
    const keys = Object.keys(parsed);
    lines.push(`JSON object (${keys.length} keys)`);
    lines.push(`schema: ${summarizeShape(parsed, 0)}`);

    const diagnostic = {};
    for (const key of keys) {
      if (DIAGNOSTIC_KEYS.has(key)) {
        diagnostic[key] = compactSampleValue(parsed[key]);
      }
    }
    if (Object.keys(diagnostic).length > 0) {
      lines.push(`diagnostics: ${JSON.stringify(diagnostic)}`);
    }

    let largestArrKey = '';
    let largestArr = null;
    for (const key of keys) {
      if (Array.isArray(parsed[key]) && (!largestArr || parsed[key].length > largestArr.length)) {
        largestArr = parsed[key];
        largestArrKey = key;
      }
    }
    if (largestArr && largestArr.length > 0) {
      const samples = largestArr.slice(0, 2).map((item) => compactSampleValue(item));
      lines.push(`sample_${largestArrKey}: ${JSON.stringify(samples)}`);
    }
  } else {
    return unconfident();
  }

  const stderrTrimmed = String(stderr || '').trim();
  if (stderrTrimmed) {
    lines.push(`stderr: ${stderrTrimmed.slice(0, 300)}`);
  }

  return {
    filterName: 'json-digest',
    confident: true,
    truncated: true,
    output: lines.join('\n'),
    preservedFields: { exitCode: true, schema: true },
  };
}

const CRITICAL_LINE_RE = /\b(?:ERROR|FATAL|PANIC|CRITICAL|Exception|AssertionError|Traceback|UnhandledPromiseRejection)\b/;

function normalizeClusterKey(line) {
  return String(line || '')
    .replace(/\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, '<TS>')
    .replace(/\b\d{2}:\d{2}:\d{2}(?:\.\d+)?\b/g, '<TIME>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<UUID>')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<HEX>')
    .replace(/\b\d{2,}\b/g, '<N>')
    .trim();
}

/**
 * Clusters repetitive log lines deterministically while keeping head, tail, and unique critical errors.
 */
export function compressLogClusterOutput({ stdout, stderr }) {
  const combined = [stdout, stderr].filter(Boolean).join('\n');
  const lines = combined.split(/\r?\n/u).filter((l) => l.length > 0);
  if (lines.length < 40) {
    return { filterName: 'log-cluster', confident: false, truncated: false, output: '' };
  }

  const clusters = new Map();
  const criticalSeen = new Set();
  const criticalLines = [];

  for (const line of lines) {
    const key = normalizeClusterKey(line);
    if (!key) continue;
    const existing = clusters.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      clusters.set(key, { count: 1, sample: line.slice(0, 180) });
    }
    if (CRITICAL_LINE_RE.test(line) && !criticalSeen.has(key) && criticalLines.length < 20) {
      criticalSeen.add(key);
      criticalLines.push(line.slice(0, 220));
    }
  }

  const uniqueCount = clusters.size;
  if (lines.length < 80 && uniqueCount > Math.floor(lines.length * 0.65)) {
    return { filterName: 'log-cluster', confident: false, truncated: false, output: '' };
  }

  const topRepeated = Array.from(clusters.values())
    .filter((c) => c.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const out = [
    `[log-cluster: ${lines.length} lines -> ${uniqueCount} unique patterns]`,
    'head:',
    ...lines.slice(0, 8).map((l) => `  ${l.slice(0, 180)}`),
  ];

  if (topRepeated.length > 0) {
    out.push('repeated:');
    for (const item of topRepeated) {
      out.push(`  (x${item.count}) ${item.sample}`);
    }
  }
  if (criticalLines.length > 0) {
    out.push('critical:');
    for (const line of criticalLines) {
      out.push(`  ${line}`);
    }
  }
  out.push('tail:');
  for (const line of lines.slice(-12)) {
    out.push(`  ${line.slice(0, 180)}`);
  }

  return {
    filterName: 'log-cluster',
    confident: true,
    truncated: true,
    output: out.join('\n'),
    preservedFields: { exitCode: true, criticalErrors: true },
  };
}

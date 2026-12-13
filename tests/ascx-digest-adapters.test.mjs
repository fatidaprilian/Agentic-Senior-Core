import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { compressJsonOutput } from '../lib/cli/ascx/adapters/json-digest.mjs';
import { compressLogClusterOutput } from '../lib/cli/ascx/adapters/log-cluster.mjs';
import { classifyAscxInvocation, parseAscxCommand } from '../lib/cli/ascx/lexer.mjs';
import { runAscx } from '../lib/cli/ascx/runtime.mjs';

describe('WP-2: Structured JSON Digest & Log Cluster Adapters', () => {
  it('compresses large JSON array payloads with item schema and up to 2 samples', () => {
    const items = Array.from({ length: 150 }, (_, idx) => ({
      id: idx + 1,
      name: `service-node-${idx + 1}`,
      healthy: idx % 3 !== 0,
      meta: { region: 'ap-southeast-1', latencyMs: 12 + idx },
    }));
    const raw = JSON.stringify(items, null, 2);

    const res = compressJsonOutput({ stdout: raw, stderr: '', exitCode: 0 });
    assert.equal(res.filterName, 'json-digest');
    assert.equal(res.confident, true);
    assert.ok(res.output.includes('JSON array (150 items)'));
    assert.ok(res.output.includes('service-node-1'));
    assert.ok(res.output.includes('service-node-2'));
    assert.ok(!res.output.includes('service-node-150'));
    assert.ok(res.output.length < raw.length * 0.3);
  });

  it('preserves diagnostic error/status fields on JSON objects', () => {
    const payload = {
      status: 502,
      error: 'Upstream gateway timeout on /v1/orders',
      code: 'E_GATEWAY_TIMEOUT',
      records: Array.from({ length: 80 }, (_, idx) => ({ id: `rec-${idx}`, state: 'pending' })),
    };
    const raw = JSON.stringify(payload, null, 2);

    const res = compressJsonOutput({ stdout: raw, stderr: '', exitCode: 1 });
    assert.equal(res.confident, true);
    assert.ok(res.output.includes('Upstream gateway timeout on /v1/orders'));
    assert.ok(res.output.includes('E_GATEWAY_TIMEOUT'));
    assert.ok(res.output.includes('502'));
  });

  it('returns confident: false for non-JSON text', () => {
    const res = compressJsonOutput({ stdout: 'plain server log line\nanother line', stderr: '', exitCode: 0 });
    assert.equal(res.confident, false);
  });

  it('clusters repetitive log lines while preserving head, tail, and unique ERROR lines', () => {
    const repeated = Array.from({ length: 180 }, (_, i) =>
      `2026-12-13T10:00:${String(i % 60).padStart(2, '0')}Z INFO worker-${100 + (i % 5)} processed job #${1000 + i} in 14ms`,
    );
    const lines = [
      '2026-12-13T09:59:00Z INFO booting server v2.1.0',
      ...repeated,
      '2026-12-13T10:03:01Z ERROR Database connection refused at pg-primary:5432',
      '2026-12-13T10:03:02Z FATAL Worker pool drained, shutting down',
      '2026-12-13T10:03:03Z INFO shutdown complete',
    ].join('\n');

    const res = compressLogClusterOutput({ stdout: lines, stderr: '', exitCode: 1 });
    assert.equal(res.filterName, 'log-cluster');
    assert.equal(res.confident, true);
    assert.ok(res.output.includes('(x180)') || res.output.includes('(x'));
    assert.ok(res.output.includes('Database connection refused at pg-primary:5432'));
    assert.ok(res.output.includes('Worker pool drained, shutting down'));
    assert.ok(res.output.includes('booting server v2.1.0'));
    assert.ok(res.output.includes('shutdown complete'));
    assert.ok(res.output.length < lines.length * 0.4);
  });

  it('classifies read-only curl as auto-digest and falls back to digest on large passthrough outputs', async () => {
    const curlParsed = parseAscxCommand(['curl', '-s', 'https://api.example.com/items']);
    assert.equal(classifyAscxInvocation(curlParsed).kind, 'compressible');
    assert.equal(classifyAscxInvocation(curlParsed).adapterName, 'auto-digest');

    const curlDownload = parseAscxCommand(['curl', '-o', 'out.tar.gz', 'https://example.com/a.tar.gz']);
    assert.equal(classifyAscxInvocation(curlDownload).kind, 'passthrough');

    const bigJson = JSON.stringify(
      Array.from({ length: 120 }, (_, i) => ({ id: i, tag: `t-${i}`, ok: true })),
      null,
      2,
    );
    const ascxRes = await runAscx(['node', 'dump.js'], {
      executeCommand: async () => ({ stdout: bigJson, stderr: '', exitCode: 0 }),
    });
    assert.equal(ascxRes.compressed, true);
    assert.ok(ascxRes.stdout.includes('JSON array (120 items)'));
    assert.ok(ascxRes.stdout.includes('[ascx: json-digest | exit 0'));
  });
});

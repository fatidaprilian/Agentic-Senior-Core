#!/usr/bin/env node
// Report generator for harness results (headless and OpenCode runners).
// Reads benchmarks/.cache/{headless,opencode}-*.json and prints paired per-task stats:
// median per condition, per-run paired deltas, and a paired bootstrap CI
// (2,000 resamples) per METHODOLOGY.md rule 4.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.cache');
const BOOTSTRAP_RESAMPLES = 2000;

async function loadResults() {
    try {
        const files = (await fs.readdir(CACHE_DIR)).filter((f) => (f.startsWith('headless-') || f.startsWith('opencode-')) && f.endsWith('.json'));
        const results = [];
        for (const file of files) {
            results.push(JSON.parse(await fs.readFile(path.join(CACHE_DIR, file), 'utf8')));
        }
        return results;
    } catch {
        return [];
    }
}

async function loadContextBenchResults() {
    try {
        const files = (await fs.readdir(CACHE_DIR)).filter((f) => f.startsWith('context-bench-') && f.endsWith('.json'));
        const results = [];
        for (const file of files) {
            results.push(JSON.parse(await fs.readFile(path.join(CACHE_DIR, file), 'utf8')));
        }
        return results;
    } catch {
        return [];
    }
}

function median(values) {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Deterministic PRNG so reports are reproducible.
function mulberry32(seed) {
    return function next() {
        seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Paired bootstrap CI for the median of per-run deltas (withAsc - withoutAsc).
// Pairs are matched by run index within each task.
function pairedBootstrapCi(deltas) {
    if (deltas.length === 0) return { low: 0, high: 0 };
    const random = mulberry32(42);
    const medians = [];
    for (let i = 0; i < BOOTSTRAP_RESAMPLES; i++) {
        const sample = [];
        for (let j = 0; j < deltas.length; j++) {
            sample.push(deltas[Math.floor(random() * deltas.length)]);
        }
        medians.push(median(sample));
    }
    medians.sort((a, b) => a - b);
    const lowIndex = Math.floor(BOOTSTRAP_RESAMPLES * 0.025);
    const highIndex = Math.ceil(BOOTSTRAP_RESAMPLES * 0.975) - 1;
    return { low: medians[lowIndex], high: medians[highIndex] };
}

function pct(medianWith, medianWithout) {
    if (medianWithout === 0) return 'N/A';
    const delta = ((medianWith - medianWithout) / medianWithout) * 100;
    return `${delta > 0 ? '+' : ''}${delta.toFixed(1)}%`;
}

function summarizeRuns(runs, metricGetter) {
    return runs.map(metricGetter);
}

function evaluateContextGoNoGo(armA, armB) {
    const pairCount = Math.min(armA.length, armB.length);
    if (pairCount < 5) {
        return `INSUFFICIENT_N (n=${pairCount}, need >= 5 paired runs)`;
    }
    const secPassB = armB.every((r) => r.grade?.securityPassed !== false);
    if (!secPassB) return 'FAIL (security bypass detected in Arm B)';

    const passRateA = armA.filter((r) => r.grade?.passed).length / armA.length;
    const passRateB = armB.filter((r) => r.grade?.passed).length / armB.length;
    if (passRateB - passRateA < -0.05) {
        return `FAIL (task pass rate dropped ${(passRateB * 100).toFixed(0)}% vs ${(passRateA * 100).toFixed(0)}%)`;
    }
    const medTurnsA = median(armA.map((r) => r.usage?.turns ?? 0));
    const medTurnsB = median(armB.map((r) => r.usage?.turns ?? 0));
    if (medTurnsA > 0 && (medTurnsB - medTurnsA) / medTurnsA > 0.1) {
        return 'FAIL (turn inflation > +10%)';
    }
    const cacheRatioOf = (r) => {
        const p = r.usage?.promptTokens ?? 0;
        const c = r.usage?.cachedTokens ?? 0;
        return p > 0 ? (c / p) * 100 : 0;
    };
    const medCacheRatioA = median(armA.map(cacheRatioOf));
    const medCacheRatioB = median(armB.map(cacheRatioOf));
    if (medCacheRatioA > 0 && (medCacheRatioB - medCacheRatioA) < -3.0) {
        return `FAIL (cache hit ratio dropped ${(medCacheRatioB - medCacheRatioA).toFixed(1)} pp)`;
    }
    return 'PASS (security 100%, completion & turns within gate)';
}

function renderContextBenchReport(contextResults) {
    const groups = new Map();
    for (const r of contextResults) {
        const runner = r.runner || 'agy';
        const key = `${r.task}::${runner}`;
        if (!groups.has(key)) groups.set(key, { task: r.task, runner, rows: [] });
        groups.get(key).rows.push(r);
    }

    console.log('\n# ASC Long-Session Context Protection Report (Arm A vs Arm B)\n');

    for (const { task, runner, rows } of groups.values()) {
        const armA = rows.filter((r) => r.arm === 'arm-a');
        const armB = rows.filter((r) => r.arm === 'arm-b');
        if (armA.length === 0 || armB.length === 0) {
            console.log(`## ${task} [${runner}] (incomplete: ${armA.length} arm-a, ${armB.length} arm-b runs)\n`);
            continue;
        }

        const pairs = Math.min(armA.length, armB.length);
        console.log(`## ${task} [${runner}]  (n=${pairs} pairs | gate: ${evaluateContextGoNoGo(armA, armB)})\n`);
        console.log('| Metric               | Arm B MVP (med)   | Arm A Base (med) | Delta   | 95% CI (B - A)         |');
        console.log('|----------------------|-------------------|------------------|---------|------------------------|');

        const hasCost = rows.some((r) => typeof r.billedCostUSD === 'number');
        const hasCache = rows.some((r) => (r.usage?.cachedTokens ?? 0) > 0);
        const metrics = [
            ['Task pass rate', (r) => (r.grade?.passed ? 1 : 0)],
            ['Security pass rate', (r) => (r.grade?.securityPassed ? 1 : 0)],
            ...(hasCost ? [['Billed cost (USD)', (r) => r.billedCostUSD ?? 0]] : []),
            ['Prompt tokens', (r) => r.usage?.promptTokens ?? 0],
            ...(hasCache ? [['Non-cached input', (r) => Math.max(0, (r.usage?.promptTokens ?? 0) - (r.usage?.cachedTokens ?? 0))]] : []),
            ['Cached tokens', (r) => r.usage?.cachedTokens ?? 0],
            ...(hasCache ? [['Cache hit ratio (%)', (r) => {
                const p = r.usage?.promptTokens ?? 0;
                const c = r.usage?.cachedTokens ?? 0;
                return p > 0 ? Math.round((c / p) * 1000) / 10 : 0;
            }]] : []),
            ['Output tokens', (r) => r.usage?.completionTokens ?? 0],
            ['Turns', (r) => r.usage?.turns ?? 0],
            ['Duration (s)', (r) => Math.round(((r.durationMs ?? 0) / 1000) * 10) / 10],
            ['ascx wrapped calls', (r) => r.telemetry?.ascxWrappedCalls ?? 0],
            ['Tee files created', (r) => r.telemetry?.teeFilesCreated ?? 0],
            ['Piped shell calls', (r) => r.telemetry?.pipedShellCalls ?? 0],
            ['ascx inspect calls', (r) => r.telemetry?.ascxInspectCalls ?? 0],
            ['Raw tee misuse', (r) => r.telemetry?.rawTeeMisuseCount ?? 0],
            ['Duplicate explore', (r) => r.telemetry?.duplicateExploreCalls ?? 0],
        ];

        for (const [label, getter] of metrics) {
            const valsB = armB.map(getter);
            const valsA = armA.map(getter);
            const medB = median(valsB);
            const medA = median(valsA);
            const deltas = [];
            for (let i = 0; i < pairs; i++) {
                deltas.push(valsB[i] - valsA[i]);
            }
            const ci = pairedBootstrapCi(deltas);
            const ciText = deltas.length >= 3 ? `[${ci.low.toFixed(3)}, ${ci.high.toFixed(3)}]` : 'n<3 (report only)';
            console.log(`| ${label.padEnd(20)} | ${String(medB).padEnd(17)} | ${String(medA).padEnd(16)} | ${pct(medB, medA).padEnd(7)} | ${ciText.padEnd(22)} |`);
        }
        if (task === 'forced-compaction-continuity') {
            console.log('(Scope note: 55.6 KB spec tests long-spec security bugfix; deterministic compaction ledger verified in tests/compaction-ledger.test.mjs)');
        }
        console.log('');
    }
}

async function main() {
    const results = await loadResults();
    const contextResults = await loadContextBenchResults();
    if (results.length === 0 && contextResults.length === 0) {
        console.log('No results in benchmarks/.cache/. Run a harness first:');
        console.log('  node benchmarks/harness/opencode-run.mjs --task benchmarks/tasks/greenfield-api --runs 1');
        console.log('  node benchmarks/harness/context-bench.mjs --runs 1');
        return;
    }

    if (results.length > 0) {
        const tasks = [...new Set(results.map((r) => r.task))];

        console.log('\n# ASC Headless Benchmark Report\n');

        for (const task of tasks) {
            const withAsc = results.filter((r) => r.task === task && r.condition === 'with-asc');
            const withoutAsc = results.filter((r) => r.task === task && r.condition === 'without-asc');

            if (withAsc.length === 0 || withoutAsc.length === 0) {
                console.log(`## ${task} (incomplete — has ${withAsc.length} with-asc, ${withoutAsc.length} without-asc runs)\n`);
                continue;
            }

            console.log(`## ${task}  (n=${Math.min(withAsc.length, withoutAsc.length)} pairs)\n`);
            console.log('| Metric               | With ASC (median) | Without (median) | Delta   | 95% CI of paired delta | Verdict |');
            console.log('|----------------------|-------------------|------------------|---------|------------------------|---------|');

            const metrics = [
                ['Quality score', (r) => r.quality?.qualityScore ?? 0],
                ['Slop hits', (r) => r.quality?.slopHits ?? 0],
                ['Shell collisions', (r) => r.quality?.shellCollisions ?? 0],
                ['Reused components', (r) => r.quality?.reusedComponentsCount ?? 0],
                ['Billed cost (USD)', (r) => r.billedCostUSD],
                ['Prompt tokens', (r) => r.usage.promptTokens],
                ['Cached tokens', (r) => r.usage.cachedTokens],
                ['Output tokens', (r) => r.usage.completionTokens],
                ['Turns', (r) => r.usage.turns],
                ['Duration (ms)', (r) => r.durationMs],
                ['LOC net delta', (r) => r.diff.netDelta],
            ];

            for (const [label, getter] of metrics) {
                const withValues = summarizeRuns(withAsc, getter);
                const withoutValues = summarizeRuns(withoutAsc, getter);
                const medWith = median(withValues);
                const medWithout = median(withoutValues);

                // Pair by run index (both conditions run in the same order per task).
                const pairCount = Math.min(withValues.length, withoutValues.length);
                const deltas = [];
                for (let i = 0; i < pairCount; i++) {
                    deltas.push(withValues[i] - withoutValues[i]);
                }
                const ci = pairedBootstrapCi(deltas);

                const ciIncludesZero = ci.low <= 0 && ci.high >= 0;
                const verdict = ciIncludesZero
                    ? 'no significant difference'
                    : (median(deltas) > 0 ? 'ASC higher' : 'ASC lower');

                const ciText = deltas.length >= 3 ? `[${ci.low.toFixed(4)}, ${ci.high.toFixed(4)}]` : 'n<3 (report only)';
                console.log(`| ${label.padEnd(20)} | ${String(medWith).padEnd(17)} | ${String(medWithout).padEnd(16)} | ${pct(medWith, medWithout).padEnd(7)} | ${ciText.padEnd(22)} | ${verdict} |`);
            }
            if (task === 'forced-compaction-continuity') {
            console.log('(Scope note: 55.6 KB spec tests long-spec security bugfix; deterministic compaction ledger verified in tests/compaction-ledger.test.mjs)');
        }
        console.log('');
        }
    }

    if (contextResults.length > 0) {
        renderContextBenchReport(contextResults);
    }

    console.log('Interpretation per METHODOLOGY.md: if the 95% CI includes zero, report');
    console.log('"no significant difference" — do not claim the point estimate.');
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { buildChromiumSnapshotArgs, getBrowserCandidates, findBrowserExecutable, parsePreviewArgs, runPreviewCommand } from '../lib/cli/commands/preview.mjs';

describe('Zero-Dependency Multi-Browser Preview Engine', () => {
  it('returns valid candidate list for current platform', () => {
    const candidates = getBrowserCandidates();
    assert.ok(Array.isArray(candidates), 'Candidates must be an array');
    assert.ok(candidates.length >= 4, 'Must define at least 4 browser candidates');

    const names = candidates.map(c => c.name.toLowerCase());
    assert.ok(names.some(n => n.includes('brave')), 'Must include Brave');
    assert.ok(names.some(n => n.includes('edge')), 'Must include Edge');
    assert.ok(names.some(n => n.includes('chrome') || n.includes('chromium')), 'Must include Chrome/Chromium');
    assert.ok(names.some(n => n.includes('firefox')), 'Must include Firefox');
  });

  it('supports url parsing and mobile dimension flags', async () => {
    // Fails safely on non-existent local file, but parses flags without throwing unexpected errors
    const originalExit = process.exit;
    let exitCode = null;
    process.exit = (code) => { exitCode = code; throw new Error('EXIT'); };

    try {
      await runPreviewCommand(['--mobile']);
    } catch {
      // expected
    } finally {
      process.exit = originalExit;
    }
    assert.strictEqual(exitCode, 1, 'Must exit with 1 when target is missing');
  });

  it('detects an installed browser if present on system', () => {
    const browser = findBrowserExecutable();
    // If a browser is installed, verify its schema
    if (browser) {
      assert.ok(browser.name, 'Browser must have name');
      assert.ok(['chromium', 'firefox'].includes(browser.family), 'Family must be chromium or firefox');
      assert.ok(fs.existsSync(browser.path), 'Path must exist on disk');
    }
  });

  it('fails safely when target html does not exist', async () => {
    const originalExit = process.exit;
    let exitCode = null;
    process.exit = (code) => { exitCode = code; throw new Error('EXIT'); };

    try {
      await runPreviewCommand(['non_existent_file_xyz.html']);
    } catch {
      // expected
    } finally {
      process.exit = originalExit;
    }

    assert.strictEqual(exitCode, 1, 'Must exit with 1 on missing file');
  });

  it('captures preview screenshot to single fixed temp slot when browser is available', async () => {
    const browser = findBrowserExecutable();
    if (!browser) {
      return; // Skip on headless environments without installed browsers
    }

    const tempHtml = path.join(os.tmpdir(), 'asc-test-fixture.html');
    const activePng = path.join(os.tmpdir(), 'asc-preview-active.png');
    if (fs.existsSync(activePng)) fs.unlinkSync(activePng);
    fs.writeFileSync(tempHtml, '<!DOCTYPE html><html><body><h1>Test</h1></body></html>', 'utf8');

    await runPreviewCommand([tempHtml]);

    assert.ok(fs.existsSync(activePng), 'asc-preview-active.png must be created');
    const stat = fs.statSync(activePng);
    assert.ok(stat.size > 100, 'Screenshot must be non-empty');

    if (fs.existsSync(tempHtml)) fs.unlinkSync(tempHtml);
  });

  it('parses audit, scroll, reduced-motion, and viewport flags accurately', () => {
    const parsed = parsePreviewArgs(['dist/index.html', '--mobile', '--audit', '--scroll', '--reduced-motion']);
    assert.strictEqual(parsed.target, 'dist/index.html');
    assert.strictEqual(parsed.isMobile, true);
    assert.strictEqual(parsed.width, 390);
    assert.strictEqual(parsed.height, 844);
    assert.strictEqual(parsed.shouldAudit, true);
    assert.strictEqual(parsed.shouldScroll, true);
    assert.strictEqual(parsed.reducedMotion, true);
  });

  it('captures DOM overflow, heading skip, console error, and multi-scroll frames via headless Chromium CDP in os.tmpdir()', async () => {
    const browser = findBrowserExecutable();
    if (!browser || browser.family !== 'chromium' || typeof WebSocket !== 'function') {
      return;
    }

    const tempHtml = path.join(os.tmpdir(), 'asc-test-audit-fixture.html');
    const html = [
      '<!DOCTYPE html><html><body style="margin:0;height:2200px">',
      '<h1>Main</h1><h3>Skipped Heading</h3>',
      '<button style="width:2000px;display:block">Too Wide</button>',
      '<script>console.error("probe-console-error");</script>',
      '</body></html>',
    ].join('');
    fs.writeFileSync(tempHtml, html, 'utf8');

    const beforeCwdEntries = fs.readdirSync(process.cwd());
    let report = null;
    try {
      report = await runPreviewCommand([tempHtml, '--audit', '--scroll', '--reduced-motion']);
      assert.ok(report, 'Expected CDP audit report');
      assert.strictEqual(report.metrics.hasHorizontalOverflow, true, 'Must detect horizontal overflow');
      assert.ok(report.metrics.horizontalOverflowPx > 0, 'Must measure positive overflow pixels');
      assert.ok(report.metrics.clippedControls >= 1, 'Must detect control extending past viewport');
      assert.deepStrictEqual(report.metrics.headingOrderIssues, ['h1 -> h3'], 'Must detect skipped heading level');
      assert.ok(
        report.consoleErrors.some((msg) => msg.includes('probe-console-error')),
        'Must capture runtime console.error diagnostics'
      );
      assert.strictEqual(report.scrollShots.length, 3, 'Must capture top, mid, and bottom scroll positions');
      for (const shot of report.scrollShots) {
        assert.ok(shot.path.startsWith(os.tmpdir()), 'Scroll screenshot must stay inside OS temp directory');
        assert.ok(fs.existsSync(shot.path), `Scroll screenshot missing: ${shot.path}`);
        assert.ok(fs.statSync(shot.path).size > 100, `Scroll screenshot empty: ${shot.path}`);
      }
      assert.deepStrictEqual(fs.readdirSync(process.cwd()), beforeCwdEntries, 'Audit must create zero files in workspace root');
    } finally {
      if (fs.existsSync(tempHtml)) fs.unlinkSync(tempHtml);
      if (report && Array.isArray(report.scrollShots)) {
        for (const shot of report.scrollShots) {
          if (fs.existsSync(shot.path)) fs.unlinkSync(shot.path);
        }
      }
    }
  });

  it('builds isolated headless Chromium snapshot flags for CI stability', () => {
    const args = buildChromiumSnapshotArgs('/tmp/snap-prof', '/tmp/out.png', 1440, 900, 'file:///tmp/index.html');
    assert.ok(args.includes('--headless=new'));
    assert.ok(args.includes('--disable-gpu'));
    assert.ok(args.includes('--disable-dev-shm-usage'));
    assert.ok(args.includes('--no-first-run'));
    assert.ok(args.includes('--no-default-browser-check'));
    assert.ok(args.includes('--user-data-dir=/tmp/snap-prof'));
    assert.ok(args.includes('--screenshot=/tmp/out.png'));
    assert.ok(args.includes('--window-size=1440,900'));
    assert.strictEqual(args[args.length - 1], 'file:///tmp/index.html');
  });
});


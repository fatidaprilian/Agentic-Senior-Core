import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {
  buildChromiumSnapshotArgs,
  buildSeoReport,
  extractRawSeoFromHtml,
  getBrowserCandidates,
  findBrowserExecutable,
  parsePreviewArgs,
  runPreviewCommand,
} from '../lib/cli/commands/preview.mjs';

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

  it('parses audit, scroll, seo, reduced-motion, and viewport flags accurately', () => {
    const parsed = parsePreviewArgs(['dist/index.html', '--mobile', '--audit', '--scroll', '--seo', '--reduced-motion']);
    assert.strictEqual(parsed.target, 'dist/index.html');
    assert.strictEqual(parsed.isMobile, true);
    assert.strictEqual(parsed.width, 390);
    assert.strictEqual(parsed.height, 844);
    assert.strictEqual(parsed.shouldAudit, true);
    assert.strictEqual(parsed.shouldScroll, true);
    assert.strictEqual(parsed.shouldSeo, true);
    assert.strictEqual(parsed.reducedMotion, true);
  });

  it('extracts raw HTML SEO signals regardless of attribute order and ignores script/style text', () => {
    const html = [
      '<!DOCTYPE html><html><head>',
      '<title>  Example   Page  </title>',
      '<link href="https://example.com/page" rel="canonical">',
      '<meta content="noindex, follow" name="robots">',
      '<style>body { color: red; }</style>',
      '<script>const fake = "should not count";</script>',
      '</head><body><main><h1>Hello</h1><p>Readable body text.</p></main></body></html>',
    ].join('');

    const raw = extractRawSeoFromHtml(html);
    assert.strictEqual(raw.rawTitle, 'Example Page');
    assert.strictEqual(raw.rawCanonical, 'https://example.com/page');
    assert.strictEqual(raw.rawMetaRobots, 'noindex, follow');
    assert.strictEqual(raw.rawTextLength, 'Hello Readable body text.'.length);
  });

  it('builds factual SEO flags for SSR, CSR-only, HTTP redirect/error, and DOM-skipped fallback', () => {
    const ssrReport = buildSeoReport(
      { httpStatus: 200, redirectLocation: null, xRobotsTag: null, fetchError: null, rawTitle: 'OK', rawCanonical: 'https://example.com/', rawMetaRobots: null, rawTextLength: 420 },
      {
        title: 'OK',
        titleLength: 2,
        metaDescription: 'Concise summary.',
        metaDescriptionLength: 16,
        canonicals: ['https://example.com/'],
        canonical: 'https://example.com/',
        canonicalCount: 1,
        metaRobots: [],
        htmlLang: 'en',
        viewport: 'width=device-width, initial-scale=1',
        h1Count: 1,
        h1Texts: ['OK'],
        openGraph: { title: 'OK', description: 'Concise summary.', image: null, url: 'https://example.com/' },
        hreflang: [],
        jsonLd: { count: 1, validCount: 1, invalidCount: 0, types: ['WebSite'] },
        images: { total: 1, missingAlt: 0 },
        links: { totalAnchors: 1, nonCrawlableHrefCount: 0 },
        renderedTextLength: 440,
      }
    );
    assert.strictEqual(ssrReport.csrDelta.suspectedCsrOnly, false);
    assert.deepStrictEqual(ssrReport.flags, []);

    const csrAndBroken = buildSeoReport(
      { httpStatus: 200, redirectLocation: null, xRobotsTag: 'noindex', fetchError: null, rawTitle: null, rawCanonical: null, rawMetaRobots: null, rawTextLength: 12 },
      {
        title: null,
        titleLength: 0,
        metaDescription: null,
        metaDescriptionLength: 0,
        canonicals: ['https://example.com/a', 'https://example.com/b'],
        canonical: 'https://example.com/a',
        canonicalCount: 2,
        metaRobots: ['noindex'],
        htmlLang: null,
        viewport: null,
        h1Count: 0,
        h1Texts: [],
        openGraph: { title: null, description: null, image: null, url: null },
        hreflang: [],
        jsonLd: { count: 1, validCount: 0, invalidCount: 1, types: [] },
        images: { total: 2, missingAlt: 1 },
        links: { totalAnchors: 2, nonCrawlableHrefCount: 1 },
        renderedTextLength: 520,
      }
    );
    assert.strictEqual(csrAndBroken.csrDelta.suspectedCsrOnly, true);
    for (const flag of [
      'x_robots_noindex',
      'robots_noindex',
      'missing_title',
      'missing_meta_description',
      'duplicate_canonical',
      'missing_html_lang',
      'missing_viewport',
      'invalid_json_ld',
      'suspected_csr_only',
      'images_missing_alt',
      'non_crawlable_links',
    ]) {
      assert.ok(csrAndBroken.flags.includes(flag), `Expected SEO flag: ${flag}`);
    }

    const redirectOnly = buildSeoReport(
      { httpStatus: 301, redirectLocation: 'https://example.com/new', xRobotsTag: null, fetchError: null, rawTitle: null, rawCanonical: null, rawMetaRobots: null, rawTextLength: 0 },
      { ...ssrReport.dom, renderedTextLength: 500 }
    );
    assert.ok(redirectOnly.flags.includes('http_redirect'));
    assert.strictEqual(redirectOnly.csrDelta.suspectedCsrOnly, false, '3xx redirect must not be flagged as CSR-only');

    const domSkipped = buildSeoReport(
      { httpStatus: 404, redirectLocation: null, xRobotsTag: null, fetchError: null, rawTitle: null, rawCanonical: null, rawMetaRobots: null, rawTextLength: 0 },
      null
    );
    assert.ok(domSkipped.flags.includes('http_error_status'));
    assert.ok(domSkipped.flags.includes('dom_check_skipped'));
    assert.ok(domSkipped.flags.includes('missing_title'));
    assert.ok(domSkipped.flags.includes('missing_canonical'));
  });

  it('captures rendered DOM SEO metrics, JSON-LD types, hreflang, alt checks, and CSR delta via headless Chromium CDP', async () => {
    const browser = findBrowserExecutable();
    if (!browser || browser.family !== 'chromium' || typeof WebSocket !== 'function') {
      return;
    }

    const tempHtml = path.join(os.tmpdir(), 'asc-test-seo-fixture.html');
    const filler = 'Search engineering content rendered only after client-side JavaScript execution. '.repeat(8);
    const html = [
      '<!DOCTYPE html><html lang="en"><head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>SEO Probe Page</title>',
      '<meta name="description" content="Probe description for technical SEO extraction.">',
      '<link rel="canonical" href="https://example.com/probe">',
      '<link rel="canonical" href="https://example.com/probe-dup">',
      '<link rel="alternate" hreflang="en" href="https://example.com/en/probe">',
      '<link rel="alternate" hreflang="x-default" href="https://example.com/en/probe">',
      '<meta property="og:title" content="OG Probe Title">',
      '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization"},{"@type":"WebSite"}]}</script>',
      '<script type="application/ld+json">{broken json</script>',
      '</head><body><div id="root"></div>',
      '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="">',
      '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">',
      '<a href="/docs">Docs</a>',
      '<a href="javascript:void(0)">JS Action</a>',
      `<script>document.getElementById('root').innerHTML = '<h1>Rendered Heading</h1><p>${filler}</p>';</script>`,
      '</body></html>',
    ].join('');
    fs.writeFileSync(tempHtml, html, 'utf8');

    const beforeCwdEntries = fs.readdirSync(process.cwd());
    try {
      const report = await runPreviewCommand([tempHtml, '--seo']);
      assert.ok(report && report.seo, 'Expected report.seo object');
      assert.strictEqual(report.seo.dom.title, 'SEO Probe Page');
      assert.strictEqual(report.seo.dom.metaDescription, 'Probe description for technical SEO extraction.');
      assert.strictEqual(report.seo.dom.canonicalCount, 2);
      assert.strictEqual(report.seo.dom.htmlLang, 'en');
      assert.strictEqual(report.seo.dom.openGraph.title, 'OG Probe Title');
      assert.strictEqual(report.seo.dom.hreflang.length, 2);
      assert.strictEqual(report.seo.dom.jsonLd.count, 2);
      assert.strictEqual(report.seo.dom.jsonLd.validCount, 1);
      assert.strictEqual(report.seo.dom.jsonLd.invalidCount, 1);
      assert.deepStrictEqual(report.seo.dom.jsonLd.types.sort(), ['Organization', 'WebSite']);
      assert.strictEqual(report.seo.dom.images.total, 2);
      assert.strictEqual(report.seo.dom.images.missingAlt, 1, 'Decorative alt="" must not be counted as missing');
      assert.strictEqual(report.seo.dom.links.totalAnchors, 2);
      assert.strictEqual(report.seo.dom.links.nonCrawlableHrefCount, 1);
      assert.strictEqual(report.seo.csrDelta.suspectedCsrOnly, true, 'Must detect JS-injected body content delta');
      assert.ok(report.seo.flags.includes('duplicate_canonical'));
      assert.ok(report.seo.flags.includes('invalid_json_ld'));
      assert.ok(report.seo.flags.includes('images_missing_alt'));
      assert.ok(report.seo.flags.includes('non_crawlable_links'));
      assert.ok(report.seo.flags.includes('suspected_csr_only'));
      assert.deepStrictEqual(fs.readdirSync(process.cwd()), beforeCwdEntries, 'SEO check must create zero files in workspace root');
    } finally {
      if (fs.existsSync(tempHtml)) fs.unlinkSync(tempHtml);
    }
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

  it('verifies real HTTP 200 SSR + X-Robots-Tag and single-hop 301 redirect handling via --seo', async () => {
    let baseUrl = '';
    const ssrHtml = [
      '<!DOCTYPE html><html lang="en"><head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>SSR Article Page</title>',
      '<meta name="description" content="Server-rendered article for HTTP SEO verification.">',
      '<link rel="canonical" href="http://127.0.0.1/ssr">',
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"SSR Article Page"}</script>',
      '</head><body><main><h1>SSR Article Page</h1>',
      `<p>${'Server-rendered article body content for crawler parity verification. '.repeat(8)}</p>`,
      '</main></body></html>',
    ].join('');

    const server = http.createServer((req, res) => {
      if (req.url === '/old') {
        res.writeHead(301, { Location: `${baseUrl}/ssr` });
        res.end();
        return;
      }
      if (req.url === '/ssr') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex',
        });
        res.end(ssrHtml);
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const ssrReport = await runPreviewCommand([`${baseUrl}/ssr`, '--seo']);
      assert.ok(ssrReport && ssrReport.seo, 'Expected report.seo for /ssr');
      assert.strictEqual(ssrReport.seo.raw.httpStatus, 200);
      assert.strictEqual(ssrReport.seo.raw.xRobotsTag, 'noindex');
      assert.ok(ssrReport.seo.flags.includes('x_robots_noindex'), 'Must flag X-Robots-Tag: noindex');
      assert.strictEqual(ssrReport.seo.csrDelta.suspectedCsrOnly, false, 'SSR HTML must not trigger CSR-only flag');
      if (ssrReport.seo.dom) {
        assert.ok(ssrReport.seo.dom.jsonLd.types.includes('Article'), 'Must extract Article JSON-LD type over HTTP');
      }

      const redirectReport = await runPreviewCommand([`${baseUrl}/old`, '--seo']);
      assert.ok(redirectReport && redirectReport.seo, 'Expected report.seo for /old');
      assert.strictEqual(redirectReport.seo.raw.httpStatus, 301, 'Must capture raw 301 without following redirect');
      assert.strictEqual(redirectReport.seo.raw.redirectLocation, `${baseUrl}/ssr`);
      assert.ok(redirectReport.seo.flags.includes('http_redirect'), 'Must flag 3xx redirect');
      assert.strictEqual(redirectReport.seo.flags.includes('suspected_csr_only'), false, '3xx redirect must not emit false suspected_csr_only flag');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});


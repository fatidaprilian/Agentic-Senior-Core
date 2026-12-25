/**
 * Zero-dependency Multi-Browser Preview & Headless Snapshot Engine.
 * Detects installed browsers (Brave, Edge, Chrome, Firefox, Vivaldi, Arc)
 * and captures a headless snapshot or opens in the OS default browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';

function openInDefaultBrowser(targetPath) {
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/d', '/c', 'start', '', targetPath], {
      detached: true,
      stdio: 'ignore',
      windowsVerbatimArguments: false,
    });
    child.unref();
    return true;
  } else if (process.platform === 'darwin') {
    execFileSync('open', [targetPath], { stdio: 'ignore' });
    return true;
  } else {
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      console.warn('[asc preview] Headless Linux environment (no DISPLAY/WAYLAND_DISPLAY); skipping xdg-open.');
      return false;
    }
    execFileSync('xdg-open', [targetPath], { stdio: 'ignore' });
    return true;
  }
}

export function buildChromiumSnapshotArgs(profileDir, outputPng, width, height, targetUrl) {
  return [
    '--headless=new',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profileDir}`,
    `--screenshot=${outputPng}`,
    `--window-size=${width},${height}`,
    targetUrl,
  ];
}

export function getBrowserCandidates() {
  const platform = process.platform;
  const candidates = [];

  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

    candidates.push(
      {
        name: 'Brave Browser',
        family: 'chromium',
        paths: [
          path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
          path.join(programFilesX86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
          path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        ]
      },
      {
        name: 'Microsoft Edge',
        family: 'chromium',
        paths: [
          path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ]
      },
      {
        name: 'Google Chrome',
        family: 'chromium',
        paths: [
          path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        ]
      },
      {
        name: 'Mozilla Firefox',
        family: 'firefox',
        paths: [
          path.join(programFiles, 'Mozilla Firefox', 'firefox.exe'),
          path.join(programFilesX86, 'Mozilla Firefox', 'firefox.exe'),
        ]
      },
      {
        name: 'Vivaldi',
        family: 'chromium',
        paths: [
          path.join(localAppData, 'Vivaldi', 'Application', 'vivaldi.exe'),
          path.join(programFiles, 'Vivaldi', 'Application', 'vivaldi.exe'),
        ]
      },
      {
        name: 'Arc',
        family: 'chromium',
        paths: [
          path.join(localAppData, 'Arc', 'Arc.exe'),
        ]
      }
    );
  } else if (platform === 'darwin') {
    candidates.push(
      {
        name: 'Google Chrome',
        family: 'chromium',
        paths: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      },
      {
        name: 'Brave Browser',
        family: 'chromium',
        paths: ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser']
      },
      {
        name: 'Microsoft Edge',
        family: 'chromium',
        paths: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      },
      {
        name: 'Mozilla Firefox',
        family: 'firefox',
        paths: ['/Applications/Firefox.app/Contents/MacOS/firefox']
      },
      {
        name: 'Arc',
        family: 'chromium',
        paths: ['/Applications/Arc.app/Contents/MacOS/Arc']
      }
    );
  } else {
    // Linux
    candidates.push(
      { name: 'google-chrome', family: 'chromium', commands: ['google-chrome', 'google-chrome-stable'] },
      { name: 'chromium', family: 'chromium', commands: ['chromium', 'chromium-browser'] },
      { name: 'brave', family: 'chromium', commands: ['brave-browser', 'brave'] },
      { name: 'microsoft-edge', family: 'chromium', commands: ['microsoft-edge', 'microsoft-edge-stable', 'msedge'] },
      { name: 'firefox', family: 'firefox', commands: ['firefox'] }
    );
  }

  return candidates;
}

export function findBrowserExecutable() {
  const candidates = getBrowserCandidates();

  for (const candidate of candidates) {
    if (candidate.paths) {
      for (const p of candidate.paths) {
        if (fs.existsSync(p)) {
          return { name: candidate.name, family: candidate.family, path: p };
        }
      }
    } else if (candidate.commands) {
      for (const cmd of candidate.commands) {
        try {
          const resolved = execFileSync('which', [cmd], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
          }).trim();
          if (resolved) {
            return { name: candidate.name, family: candidate.family, path: resolved };
          }
        } catch {
          // ignore
        }
      }
    }
  }

  return null;
}

export function parsePreviewArgs(args = []) {
  const isMobile = args.includes('--mobile');
  const isDesktop = args.includes('--desktop');
  return {
    target: args.find((a) => !a.startsWith('-')),
    shouldOpen: args.includes('--open'),
    isMobile,
    isDesktop,
    shouldAudit: args.includes('--audit'),
    shouldScroll: args.includes('--scroll'),
    shouldSeo: args.includes('--seo'),
    reducedMotion: args.includes('--reduced-motion'),
    width: isMobile ? 390 : (isDesktop ? 1440 : 1280),
    height: isMobile ? 844 : (isDesktop ? 900 : 800),
  };
}

function readHtmlAttr(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`, 'i');
  const m = tag.match(re);
  if (!m) return null;
  const val = (m[1] ?? m[2] ?? m[3] ?? '').trim();
  return val || null;
}

export function extractRawSeoFromHtml(html = '') {
  const source = String(html || '');
  const titleMatch = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() || null : null;

  let rawCanonical = null;
  const linkTags = source.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const rel = readHtmlAttr(tag, 'rel');
    if (rel && rel.toLowerCase().split(/\s+/).includes('canonical')) {
      const href = readHtmlAttr(tag, 'href');
      if (href) {
        rawCanonical = href;
        break;
      }
    }
  }

  let rawMetaRobots = null;
  const metaTags = source.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const name = readHtmlAttr(tag, 'name');
    if (name && name.toLowerCase() === 'robots') {
      const content = readHtmlAttr(tag, 'content');
      if (content) {
        rawMetaRobots = content;
        break;
      }
    }
  }

  const bodyMatch = source.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const bodySource = bodyMatch ? bodyMatch[1] : source.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ');
  const textOnly = bodySource
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|title)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    rawTitle,
    rawCanonical,
    rawMetaRobots,
    rawTextLength: textOnly.length,
  };
}

async function inspectRawSeoSignals(target, resolvedTarget, isHttpUrl) {
  const emptyRaw = { rawTitle: null, rawCanonical: null, rawMetaRobots: null, rawTextLength: 0 };
  if (!isHttpUrl) {
    const html = fs.readFileSync(resolvedTarget, 'utf8');
    return {
      httpStatus: null,
      redirectLocation: null,
      xRobotsTag: null,
      fetchError: null,
      ...extractRawSeoFromHtml(html),
    };
  }
  try {
    const res = await fetch(target, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: { 'user-agent': 'asc-preview-seo/1.0' },
    });
    const contentType = res.headers.get('content-type') || '';
    const isHtml = contentType.toLowerCase().includes('html') || (!contentType && res.ok);
    const html = isHtml ? (await res.text()).slice(0, 2 * 1024 * 1024) : '';
    return {
      httpStatus: res.status,
      redirectLocation: res.headers.get('location') || null,
      xRobotsTag: res.headers.get('x-robots-tag') || null,
      fetchError: null,
      ...(isHtml ? extractRawSeoFromHtml(html) : emptyRaw),
    };
  } catch (err) {
    return {
      httpStatus: null,
      redirectLocation: null,
      xRobotsTag: null,
      fetchError: err?.message || String(err),
      ...emptyRaw,
    };
  }
}

export function buildSeoReport(rawSignals, domSignals) {
  const raw = rawSignals || {
    httpStatus: null,
    redirectLocation: null,
    xRobotsTag: null,
    fetchError: null,
    rawTitle: null,
    rawCanonical: null,
    rawMetaRobots: null,
    rawTextLength: 0,
  };
  const dom = domSignals || null;

  const rawTextLength = Number(raw.rawTextLength || 0);
  const renderedTextLength = dom ? Number(dom.renderedTextLength || 0) : null;
  const isRedirect = raw.httpStatus !== null && raw.httpStatus >= 300 && raw.httpStatus < 400;
  // Skip CSR-only comparison on 3xx responses because Chromium follows the redirect while raw fetch stays on the 3xx hop.
  const suspectedCsrOnly = Boolean(
    dom
    && !isRedirect
    && rawTextLength < 120
    && renderedTextLength >= 300
    && (renderedTextLength / Math.max(1, rawTextLength)) >= 3
  );

  const csrDelta = {
    rawTitle: raw.rawTitle || null,
    renderedTitle: dom ? (dom.title || null) : null,
    rawCanonical: raw.rawCanonical || null,
    renderedCanonical: dom ? (dom.canonical || null) : null,
    rawTextLength,
    renderedTextLength,
    suspectedCsrOnly,
  };

  const flags = [];
  if (raw.httpStatus !== null && raw.httpStatus >= 300 && raw.httpStatus < 400) {
    flags.push('http_redirect');
  }
  if (raw.httpStatus !== null && raw.httpStatus >= 400) {
    flags.push('http_error_status');
  }
  if (raw.xRobotsTag && /\bnoindex\b/i.test(raw.xRobotsTag)) {
    flags.push('x_robots_noindex');
  }
  const hasMetaNoindex = (raw.rawMetaRobots && /\bnoindex\b/i.test(raw.rawMetaRobots))
    || Boolean(dom && Array.isArray(dom.metaRobots) && dom.metaRobots.some((c) => /\bnoindex\b/i.test(c)));
  if (hasMetaNoindex) {
    flags.push('robots_noindex');
  }

  if (!dom) {
    flags.push('dom_check_skipped');
    if (!raw.rawTitle) flags.push('missing_title');
    if (!raw.rawCanonical) flags.push('missing_canonical');
  } else {
    if (!dom.title) flags.push('missing_title');
    if (!dom.metaDescription) flags.push('missing_meta_description');
    if (dom.canonicalCount === 0) flags.push('missing_canonical');
    if (dom.canonicalCount > 1) flags.push('duplicate_canonical');
    if (!dom.htmlLang) flags.push('missing_html_lang');
    if (!dom.viewport) flags.push('missing_viewport');
    if (dom.jsonLd && dom.jsonLd.invalidCount > 0) flags.push('invalid_json_ld');
    if (suspectedCsrOnly) flags.push('suspected_csr_only');
    if (dom.images && dom.images.missingAlt > 0) flags.push('images_missing_alt');
    if (dom.links && dom.links.nonCrawlableHrefCount > 0) flags.push('non_crawlable_links');
  }

  return { raw, dom, csrDelta, flags };
}

function logSeoSummary(seo) {
  const rawPart = `http=${seo.raw.httpStatus ?? 'file'}`
    + (seo.raw.redirectLocation ? `->${seo.raw.redirectLocation}` : '')
    + (seo.raw.xRobotsTag ? ` | xRobots="${seo.raw.xRobotsTag}"` : '')
    + (seo.raw.fetchError ? ` | fetchError="${seo.raw.fetchError}"` : '');
  if (!seo.dom) {
    console.log(`[asc preview] SEO: ${rawPart} | dom=skipped | flags=${seo.flags.join(',') || 'none'}`);
    return;
  }
  console.log(
    `[asc preview] SEO: ${rawPart}`
    + ` | titleLen=${seo.dom.titleLength}`
    + ` | descLen=${seo.dom.metaDescriptionLength}`
    + ` | canonicals=${seo.dom.canonicalCount}`
    + ` | jsonLd=${seo.dom.jsonLd.validCount}/${seo.dom.jsonLd.count}`
    + ` | hreflang=${seo.dom.hreflang.length}`
    + ` | imgMissingAlt=${seo.dom.images.missingAlt}`
    + ` | nonCrawlable=${seo.dom.links.nonCrawlableHrefCount}`
    + ` | csrOnly=${seo.csrDelta.suspectedCsrOnly}`
    + ` | flags=${seo.flags.join(',') || 'none'}`
  );
}

function createCdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP WebSocket connection timeout')), 8000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(new Error(err?.message || 'CDP WebSocket error'));
    });
  });

  ws.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(new Error(msg.error.message || 'CDP command failed'));
      } else {
        entry.resolve(msg.result || {});
      }
      return;
    }
    if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) {
        fn(msg.params || {});
      }
    }
  });

  function send(method, params = {}, timeoutMs = 10000) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  function on(method, handler) {
    if (!listeners.has(method)) listeners.set(method, new Set());
    listeners.get(method).add(handler);
  }

  function waitForEvent(method, timeoutMs = 10000) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        listeners.get(method)?.delete(once);
        resolve(false);
      }, timeoutMs);
      const once = () => {
        clearTimeout(timer);
        listeners.get(method)?.delete(once);
        resolve(true);
      };
      on(method, once);
    });
  }

  function close() {
    for (const [, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CDP client closed'));
    }
    pending.clear();
    try {
      ws.close();
    } catch {
      // ignore close errors
    }
  }

  return { ready, send, on, waitForEvent, close };
}

function launchChromiumForCdp(browserPath, userDataDir, width, height) {
  const chromeArgs = [
    '--headless=new',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ];

  const child = spawn(browserPath, chromeArgs, {
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  const devToolsPromise = new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for headless browser DevTools port'));
    }, 20000);

    function cleanup() {
      clearTimeout(timer);
      child.stderr.off('data', onData);
      child.off('exit', onExit);
    }

    function onExit(code) {
      cleanup();
      reject(new Error(`Headless browser exited prematurely (${code})`));
    }

    function onData(chunk) {
      stderrBuf += String(chunk);
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/[^\s]+)/);
      if (match) {
        cleanup();
        resolve({ port: Number(match[2]), browserWsUrl: match[1] });
      }
    }

    child.stderr.on('data', onData);
    child.on('exit', onExit);
  });

  return { child, devToolsPromise };
}

async function resolvePageWsUrl(port, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(2000),
      });
      const targets = await res.json();
      const pageTarget = Array.isArray(targets)
        ? targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
        : null;
      if (pageTarget) {
        return pageTarget.webSocketDebuggerUrl;
      }
    } catch {
      // CDP endpoint may still be initializing
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('No inspectable page target exposed by headless browser');
}

const AUDIT_METRICS_EXPRESSION = `(() => {
  const docEl = document.documentElement;
  const body = document.body;
  const scrollWidth = Math.max(docEl ? docEl.scrollWidth : 0, body ? body.scrollWidth : 0);
  const scrollHeight = Math.max(docEl ? docEl.scrollHeight : 0, body ? body.scrollHeight : 0);
  const horizontalOverflowPx = Math.max(0, Math.round(scrollWidth - window.innerWidth));
  const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  const headingOrderIssues = [];
  let prevLevel = 0;
  for (const h of headings) {
    const level = Number(h.tagName.slice(1));
    if (prevLevel > 0 && level - prevLevel > 1) {
      headingOrderIssues.push('h' + prevLevel + ' -> h' + level);
    }
    prevLevel = level;
  }
  const controls = Array.from(document.querySelectorAll('button, a, input, select, textarea'));
  let clippedControls = 0;
  for (const el of controls) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && (rect.right > window.innerWidth + 1 || rect.left < -1)) {
      clippedControls++;
    }
  }
  return {
    scrollWidth,
    innerWidth: window.innerWidth,
    horizontalOverflowPx,
    hasHorizontalOverflow: horizontalOverflowPx > 0,
    scrollHeight,
    innerHeight: window.innerHeight,
    fontsCount: document.fonts ? document.fonts.size : 0,
    headingOrderIssues,
    clippedControls,
  };
})()`;

const SEO_METRICS_EXPRESSION = `(() => {
  const rawTitle = (document.title || '').replace(/\\s+/g, ' ').trim();
  const descEl = document.querySelector('meta[name="description" i]');
  const metaDescription = descEl ? (descEl.getAttribute('content') || '').trim() : '';
  const canonicals = Array.from(document.querySelectorAll('link[rel~="canonical" i]'))
    .map((el) => (el.getAttribute('href') || '').trim())
    .filter(Boolean);
  const metaRobots = Array.from(document.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]'))
    .map((el) => (el.getAttribute('content') || '').trim())
    .filter(Boolean);
  const htmlLang = (document.documentElement?.getAttribute('lang') || '').trim() || null;
  const viewportEl = document.querySelector('meta[name="viewport" i]');
  const viewport = viewportEl ? ((viewportEl.getAttribute('content') || '').trim() || null) : null;
  const h1Els = Array.from(document.querySelectorAll('h1'));
  const h1Texts = h1Els.slice(0, 3).map((el) => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120));
  const readOg = (prop) => {
    const el = document.querySelector('meta[property="' + prop + '" i]');
    return el ? ((el.getAttribute('content') || '').trim() || null) : null;
  };
  const openGraph = {
    title: readOg('og:title'),
    description: readOg('og:description'),
    image: readOg('og:image'),
    url: readOg('og:url'),
  };
  const hreflang = Array.from(document.querySelectorAll('link[rel~="alternate" i][hreflang]'))
    .map((el) => ({
      lang: (el.getAttribute('hreflang') || '').trim(),
      href: (el.getAttribute('href') || '').trim(),
    }))
    .filter((item) => item.lang && item.href);
  const ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json" i]'));
  let validCount = 0;
  let invalidCount = 0;
  const typesSet = new Set();
  const collectTypes = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) collectTypes(item);
      return;
    }
    const t = node['@type'];
    if (typeof t === 'string' && t.trim()) typesSet.add(t.trim());
    else if (Array.isArray(t)) {
      for (const entry of t) {
        if (typeof entry === 'string' && entry.trim()) typesSet.add(entry.trim());
      }
    }
    if (Array.isArray(node['@graph'])) collectTypes(node['@graph']);
  };
  for (const s of ldScripts) {
    try {
      const parsed = JSON.parse(s.textContent || '');
      validCount++;
      collectTypes(parsed);
    } catch {
      invalidCount++;
    }
  }
  const imgs = Array.from(document.querySelectorAll('img'));
  let missingAlt = 0;
  for (const img of imgs) {
    if (!img.hasAttribute('alt')) missingAlt++;
  }
  const anchors = Array.from(document.querySelectorAll('a'));
  let nonCrawlableHrefCount = 0;
  for (const a of anchors) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || href === '#' || /^javascript:/i.test(href)) {
      nonCrawlableHrefCount++;
    }
  }
  const renderedText = ((document.body && document.body.innerText) || '').replace(/\\s+/g, ' ').trim();
  return {
    title: rawTitle || null,
    titleLength: rawTitle.length,
    metaDescription: metaDescription || null,
    metaDescriptionLength: metaDescription.length,
    canonicals,
    canonical: canonicals[0] || null,
    canonicalCount: canonicals.length,
    metaRobots,
    htmlLang,
    viewport,
    h1Count: h1Els.length,
    h1Texts,
    openGraph,
    hreflang,
    jsonLd: {
      count: ldScripts.length,
      validCount,
      invalidCount,
      types: Array.from(typesSet),
    },
    images: {
      total: imgs.length,
      missingAlt,
    },
    links: {
      totalAnchors: anchors.length,
      nonCrawlableHrefCount,
    },
    renderedTextLength: renderedText.length,
  };
})()`;

export async function runChromiumCdpAudit({
  browserPath,
  targetUrl,
  width,
  height,
  outputPng,
  collectMetrics = true,
  collectSeo = false,
  shouldScroll = false,
  reducedMotion = false,
  tempDir = os.tmpdir(),
}) {
  const userDataDir = fs.mkdtempSync(path.join(tempDir, 'asc-preview-profile-'));
  const { child, devToolsPromise } = launchChromiumForCdp(browserPath, userDataDir, width, height);
  let cdp = null;

  try {
    const { port } = await devToolsPromise;
    const pageWsUrl = await resolvePageWsUrl(port);
    cdp = createCdpClient(pageWsUrl);
    await cdp.ready;

    const consoleErrors = [];
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type !== 'error') return;
      const text = (params.args || [])
        .map((a) => (a.value !== undefined ? String(a.value) : (a.description || '')))
        .join(' ')
        .trim();
      if (text) consoleErrors.push(text);
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      const msg = params.exceptionDetails?.exception?.description || params.exceptionDetails?.text;
      if (msg) consoleErrors.push(msg);
    });
    cdp.on('Log.entryAdded', (params) => {
      if (params.entry?.level === 'error' && params.entry.text) {
        consoleErrors.push(params.entry.text);
      }
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width <= 480,
    });
    if (reducedMotion) {
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
    }

    const loadDone = cdp.waitForEvent('Page.loadEventFired', 10000);
    await cdp.send('Page.navigate', { url: targetUrl });
    await loadDone;

    await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        if (document.fonts && document.fonts.ready) {
          await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]);
        }
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return true;
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });

    let metrics = null;
    if (collectMetrics || shouldScroll) {
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: AUDIT_METRICS_EXPRESSION,
        returnByValue: true,
      });
      metrics = evalRes.result?.value || {
        scrollWidth: width,
        innerWidth: width,
        horizontalOverflowPx: 0,
        hasHorizontalOverflow: false,
        scrollHeight: height,
        innerHeight: height,
        fontsCount: 0,
        headingOrderIssues: [],
        clippedControls: 0,
      };
    }

    let seoDom = null;
    if (collectSeo) {
      const seoRes = await cdp.send('Runtime.evaluate', {
        expression: SEO_METRICS_EXPRESSION,
        returnByValue: true,
      });
      seoDom = seoRes.result?.value || null;
    }

    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outputPng, Buffer.from(shot.data, 'base64'));

    const scrollShots = [];
    if (shouldScroll && metrics && metrics.scrollHeight > metrics.innerHeight * 1.15) {
      const maxScroll = Math.max(0, metrics.scrollHeight - metrics.innerHeight);
      const stops = [
        { label: 'top', y: 0 },
        { label: 'mid', y: Math.floor(maxScroll / 2) },
        { label: 'bottom', y: maxScroll },
      ];
      for (const stop of stops) {
        await cdp.send('Runtime.evaluate', {
          expression: `(async () => {
            window.scrollTo(0, ${stop.y});
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            return true;
          })()`,
          awaitPromise: true,
          returnByValue: true,
        });
        const stepShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        const stepPath = path.join(tempDir, `asc-preview-scroll-${stop.label}.png`);
        fs.writeFileSync(stepPath, Buffer.from(stepShot.data, 'base64'));
        scrollShots.push({ label: stop.label, y: stop.y, path: stepPath });
      }
    }

    return { outputPng, metrics, seoDom, consoleErrors, scrollShots };
  } finally {
    if (cdp) cdp.close();
    if (child.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 1500);
        child.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
        try {
          child.kill();
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of temp Chrome profile on Windows
    }
  }
}

export async function runPreviewCommand(args = []) {
  const {
    target,
    shouldOpen,
    isMobile,
    shouldAudit,
    shouldScroll,
    shouldSeo,
    reducedMotion,
    width,
    height,
  } = parsePreviewArgs(args);

  if (!target) {
    console.error('Usage: asc preview <html-file-or-url> [--open] [--mobile] [--desktop] [--audit] [--scroll] [--seo] [--reduced-motion]');
    process.exit(1);
  }

  const isHttpUrl = /^https?:\/\//i.test(target);
  let resolvedTarget = target;
  if (!isHttpUrl) {
    resolvedTarget = path.resolve(process.cwd(), target);
    if (!fs.existsSync(resolvedTarget)) {
      console.error(`File not found: ${resolvedTarget}`);
      process.exit(1);
    }
  }

  // Single fixed reusable slot in OS temp directory (never pollutes target repository)
  const tempDir = os.tmpdir();
  const outputPng = path.join(tempDir, isMobile ? 'asc-preview-mobile.png' : 'asc-preview-active.png');

  if (shouldOpen) {
    try {
      openInDefaultBrowser(resolvedTarget);
      console.log(`[asc preview] Opened in default browser: ${resolvedTarget}`);
      return null;
    } catch (err) {
      console.error(`Failed to open default browser: ${err.message}`);
    }
  }

  const rawSeoSignals = shouldSeo
    ? await inspectRawSeoSignals(target, resolvedTarget, isHttpUrl)
    : null;

  const browser = findBrowserExecutable();
  if (!browser) {
    console.warn('[asc preview] No supported headless browser detected (Brave, Edge, Chrome, Firefox). Falling back to OS opener.');
    if (shouldSeo) {
      const seo = buildSeoReport(rawSeoSignals, null);
      console.warn('[asc preview] Rendered DOM SEO check skipped (no Chromium browser detected).');
      logSeoSummary(seo);
      return { outputPng: null, metrics: null, consoleErrors: [], scrollShots: [], seo };
    }
    openInDefaultBrowser(resolvedTarget);
    return null;
  }

  const targetUrl = isHttpUrl ? target : pathToFileURL(resolvedTarget).href;

  if (browser.family === 'chromium' && typeof WebSocket === 'function') {
    try {
      const report = await runChromiumCdpAudit({
        browserPath: browser.path,
        targetUrl,
        width,
        height,
        outputPng,
        collectMetrics: shouldAudit,
        collectSeo: shouldSeo,
        shouldScroll,
        reducedMotion,
        tempDir,
      });
      const stat = fs.statSync(outputPng);
      console.log(`[asc preview] Captured via ${browser.name} (${width}x${height}, ${stat.size} bytes)`);
      if (shouldAudit || shouldScroll || shouldSeo) {
        if (report.metrics) {
          console.log(
            `[asc preview] Audit: overflow=${report.metrics.horizontalOverflowPx}px`
            + ` | consoleErrors=${report.consoleErrors.length}`
            + ` | headingIssues=${report.metrics.headingOrderIssues.length}`
            + ` | clippedControls=${report.metrics.clippedControls}`
          );
        }
        const seo = shouldSeo ? buildSeoReport(rawSeoSignals, report.seoDom) : null;
        if (seo) logSeoSummary(seo);
        console.log(`Output: ${outputPng}`);
        for (const shot of report.scrollShots) {
          console.log(`Scroll (${shot.label}@${shot.y}px): ${shot.path}`);
        }
        const result = {
          outputPng: report.outputPng,
          metrics: report.metrics,
          consoleErrors: report.consoleErrors,
          scrollShots: report.scrollShots,
        };
        if (seo) result.seo = seo;
        return result;
      }
      console.log(`Output: ${outputPng}`);
      return { outputPng, metrics: null, consoleErrors: [], scrollShots: [] };
    } catch (err) {
      console.warn(`[asc preview] Headless audit failed: ${err.message}. Falling back to static snapshot.`);
    }
  } else if (shouldAudit || shouldScroll || shouldSeo) {
    console.warn(`[asc preview] DOM audit requires Chromium + Node WebSocket; running static snapshot via ${browser.name}.`);
  }

  try {
    if (browser.family === 'chromium') {
      const snapProfileDir = fs.mkdtempSync(path.join(tempDir, 'asc-preview-snap-'));
      try {
        execFileSync(
          browser.path,
          buildChromiumSnapshotArgs(snapProfileDir, outputPng, width, height, targetUrl),
          { stdio: 'ignore', timeout: 30000 }
        );
      } finally {
        fs.rmSync(snapProfileDir, { recursive: true, force: true });
      }
    } else if (browser.family === 'firefox') {
      execFileSync(
        browser.path,
        ['-headless', '-screenshot', outputPng, '-window-size', `${width},${height}`, targetUrl],
        { stdio: 'ignore', timeout: 30000 }
      );
    }

    if (fs.existsSync(outputPng)) {
      const stat = fs.statSync(outputPng);
      console.log(`[asc preview] Captured via ${browser.name} (${width}x${height}, ${stat.size} bytes)`);
      if (shouldSeo) {
        const seo = buildSeoReport(rawSeoSignals, null);
        console.warn('[asc preview] Rendered DOM SEO check skipped; reporting raw HTML/HTTP signals only.');
        logSeoSummary(seo);
        console.log(`Output: ${outputPng}`);
        return { outputPng, metrics: null, consoleErrors: [], scrollShots: [], seo };
      }
      console.log(`Output: ${outputPng}`);
      return { outputPng, metrics: null, consoleErrors: [], scrollShots: [] };
    }
    throw new Error('Screenshot file was not generated');
  } catch (err) {
    console.warn(`[asc preview] Headless snapshot failed: ${err.message}. Falling back to OS opener.`);
    if (shouldSeo) {
      const seo = buildSeoReport(rawSeoSignals, null);
      logSeoSummary(seo);
      return { outputPng: null, metrics: null, consoleErrors: [], scrollShots: [], seo };
    }
    openInDefaultBrowser(resolvedTarget);
    return null;
  }
}


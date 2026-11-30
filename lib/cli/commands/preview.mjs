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
    reducedMotion: args.includes('--reduced-motion'),
    width: isMobile ? 390 : (isDesktop ? 1440 : 1280),
    height: isMobile ? 844 : (isDesktop ? 900 : 800),
  };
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

export async function runChromiumCdpAudit({
  browserPath,
  targetUrl,
  width,
  height,
  outputPng,
  collectMetrics = true,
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

    return { outputPng, metrics, consoleErrors, scrollShots };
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
    reducedMotion,
    width,
    height,
  } = parsePreviewArgs(args);

  if (!target) {
    console.error('Usage: asc preview <html-file-or-url> [--open] [--mobile] [--desktop] [--audit] [--scroll] [--reduced-motion]');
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

  const browser = findBrowserExecutable();
  if (!browser) {
    console.warn('[asc preview] No supported headless browser detected (Brave, Edge, Chrome, Firefox). Falling back to OS opener.');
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
        shouldScroll,
        reducedMotion,
        tempDir,
      });
      const stat = fs.statSync(outputPng);
      console.log(`[asc preview] Captured via ${browser.name} (${width}x${height}, ${stat.size} bytes)`);
      if (shouldAudit || shouldScroll) {
        if (report.metrics) {
          console.log(
            `[asc preview] Audit: overflow=${report.metrics.horizontalOverflowPx}px`
            + ` | consoleErrors=${report.consoleErrors.length}`
            + ` | headingIssues=${report.metrics.headingOrderIssues.length}`
            + ` | clippedControls=${report.metrics.clippedControls}`
          );
        }
        console.log(`Output: ${outputPng}`);
        for (const shot of report.scrollShots) {
          console.log(`Scroll (${shot.label}@${shot.y}px): ${shot.path}`);
        }
        return report;
      }
      console.log(`Output: ${outputPng}`);
      return { outputPng, metrics: null, consoleErrors: [], scrollShots: [] };
    } catch (err) {
      console.warn(`[asc preview] Headless audit failed: ${err.message}. Falling back to static snapshot.`);
    }
  } else if (shouldAudit || shouldScroll) {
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
      console.log(`Output: ${outputPng}`);
      return { outputPng, metrics: null, consoleErrors: [], scrollShots: [] };
    }
    throw new Error('Screenshot file was not generated');
  } catch (err) {
    console.warn(`[asc preview] Headless snapshot failed: ${err.message}. Falling back to OS opener.`);
    openInDefaultBrowser(resolvedTarget);
    return null;
  }
}


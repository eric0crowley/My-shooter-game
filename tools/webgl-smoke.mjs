// F4 runtime smoke runner.
//
// Serves the real source tree to a headless Chromium page and renders isolated
// 64x64 WebGL scenes. It checks shader compilation/linking, page/console errors,
// WebGL context loss, map sky configuration, and low-tier atmosphere draw counts.
// It is deliberately NOT a device FPS, visual-quality, thermal, or mobile-GPU test.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC_ROOT = resolve(ROOT, 'public');
const PAGE_PATH = '/tools/webgl-smoke.html';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

function safeFile(base, urlPath) {
  const pathname = decodeURIComponent(new URL(urlPath, 'http://smoke.local').pathname);
  const full = resolve(base, `.${pathname}`);
  if (full !== base && !full.startsWith(base + sep)) return null;
  return full;
}

async function existingFile(base, urlPath) {
  const candidate = safeFile(base, urlPath);
  if (!candidate) return null;
  try {
    const info = await stat(candidate);
    return info.isFile() ? candidate : null;
  } catch {
    return null;
  }
}

async function startServer() {
  const server = createServer(async (req, res) => {
    try {
      // Vite serves public/ at the site root in dev/build. Mirror that here so
      // the source-tree smoke sees the same /openstrike, /assets, and textures.
      const file = await existingFile(ROOT, req.url || '/')
        || await existingFile(PUBLIC_ROOT, req.url || '/');
      if (!file) { res.writeHead(404); res.end('Not found'); return; }
      const body = await readFile(file);
      res.writeHead(200, {
        'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '0.0.0.0', resolveListen);
  });
  return server;
}

function argValue(name, fallback = null) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

export async function runWebglSmoke({ timeoutMs = 120000, outputPath = null } = {}) {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch (error) {
    return {
      mode: 'webgl-runtime',
      status: 'FAIL',
      error: `PLAYWRIGHT_NOT_INSTALLED: ${error.message}`,
    };
  }

  const server = await startServer();
  const port = server.address().port;
  const consoleErrors = [];
  const pageErrors = [];
  const requestFailures = [];
  const httpErrors = [];
  let browser = null;
  let report;
  try {
    const launch = {
      headless: true,
      timeout: timeoutMs,
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--enable-unsafe-swiftshader',
      ],
    };
    if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
    browser = await playwright.chromium.launch(launch);
    const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    page.on('requestfailed', (request) => {
      requestFailures.push({ url: request.url(), failure: request.failure()?.errorText || 'unknown' });
    });
    page.on('response', (response) => {
      if (response.status() >= 400) httpErrors.push({ url: response.url(), status: response.status() });
    });

    await page.goto(`http://127.0.0.1:${port}${PAGE_PATH}`, {
      waitUntil: 'domcontentloaded',
      timeout: timeoutMs,
    });
    const deadline = Date.now() + timeoutMs;
    let done = false;
    while (Date.now() < deadline) {
      if (pageErrors.length) break;
      done = await page.evaluate(() => window.__WEBGL_SMOKE_DONE__ === true);
      if (done) break;
      await page.waitForTimeout(250);
    }
    if (!done && !pageErrors.length) throw new Error(`Timed out waiting for runtime smoke after ${timeoutMs}ms`);
    const runtime = done
      ? JSON.parse(await page.locator('#result').textContent())
      : { ok: false, mode: 'webgl-runtime', cases: [], shaderErrors: [], contextLost: false, fatal: 'page error before smoke completed' };
    const ok = runtime.ok
      && consoleErrors.length === 0
      && pageErrors.length === 0
      && requestFailures.length === 0
      && httpErrors.length === 0;
    report = {
      ...runtime,
      status: ok ? 'PASS' : 'FAIL',
      consoleErrors,
      pageErrors,
      requestFailures,
      httpErrors,
      browser: 'chromium',
      executable: process.env.CHROMIUM_PATH || playwright.chromium.executablePath(),
    };
  } catch (error) {
    report = {
      mode: 'webgl-runtime',
      status: 'FAIL',
      fatal: String(error?.stack || error),
      consoleErrors,
      pageErrors,
      requestFailures,
      httpErrors,
    };
  } finally {
    try { await browser?.close(); } catch { /* browser already closed */ }
    await new Promise((resolveClose) => server.close(resolveClose));
  }

  if (outputPath) {
    const { writeFile, mkdir } = await import('node:fs/promises');
    const { dirname } = await import('node:path');
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, JSON.stringify(report, null, 2));
  }
  return report;
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCli) {
  const timeoutMs = Number(argValue('--timeout-ms', '120000'));
  const outputPath = argValue('--output', null);
  const report = await runWebglSmoke({ timeoutMs, outputPath });
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'PASS') process.exitCode = 1;
}

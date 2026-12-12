// End-to-end production-bundle boot smoke test.
//
// Serves the built `dist/` bundle (the exact web payload packaged into the Android
// APK) in headless Chromium with SwiftShader WebGL and asserts that module
// evaluation, loading readiness, and menu initialization complete with zero
// pageerrors, zero TDZ/ReferenceError/TypeError crashes, and an interactive menu.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST_ROOT = resolve(ROOT, 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

function safeFile(base, urlPath) {
  const pathname = decodeURIComponent(new URL(urlPath, 'http://smoke.local').pathname);
  const target = pathname === '/' ? '/index.html' : pathname;
  const full = resolve(base, `.${target}`);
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

async function startDistServer() {
  const server = createServer(async (req, res) => {
    try {
      const file = await existingFile(DIST_ROOT, req.url || '/');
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

export async function runBootSmoke({ timeoutMs = 45000 } = {}) {
  const indexCheck = await existingFile(DIST_ROOT, '/index.html');
  if (!indexCheck) {
    throw new Error('dist/index.html missing — run "npm run build" before "npm run smoke:boot"');
  }
  const playwright = await import('playwright');
  const server = await startDistServer();
  const port = server.address().port;
  const pageErrors = [];
  const consoleErrors = [];
  const readPixelsWarnings = [];
  let browser = null;
  try {
    const launch = {
      headless: true,
      timeout: timeoutMs,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
    };
    if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
    browser = await playwright.chromium.launch(launch);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
      else if (msg.type() === 'warning' && /readpixels/i.test(msg.text())) readPixelsWarnings.push(msg.text());
    });

    await page.goto(`http://127.0.0.1:${port}/?boottrace=1`, { waitUntil: 'domcontentloaded', timeout: timeoutMs });

    await page.waitForFunction(() => {
      const err = document.getElementById('error');
      if (err && getComputedStyle(err).display !== 'none' && err.textContent.trim()) {
        throw new Error(`Boot #error banner visible: ${err.textContent.trim()}`);
      }
      const loading = document.getElementById('loading-screen');
      const startBtn = document.getElementById('start-training-btn');
      return (!loading || loading.classList.contains('done')) && !!startBtn && !startBtn.disabled;
    }, null, { timeout: timeoutMs });

    const diag = await page.evaluate(() => ({
      boot: typeof window.__rofBootDiagnostics === 'function' ? window.__rofBootDiagnostics() : null,
      graphicsTier: document.body?.dataset?.graphicsTier || '',
      errorText: document.getElementById('error')?.textContent?.trim() || '',
      menuButtons: ['#start-training-btn', '#start-br-btn', '#start-zombie-btn']
        .map((sel) => ({ sel, ok: !!document.querySelector(sel) })),
    }));

    if (pageErrors.length) {
      throw new Error(`Uncaught pageerror during boot: ${pageErrors.join(' | ')}`);
    }
    if (readPixelsWarnings.length > 3) {
      throw new Error(`Unexpected ReadPixels stall storm during boot (${readPixelsWarnings.length}): ${readPixelsWarnings.slice(0, 3).join(' | ')}`);
    }
    if (!diag.graphicsTier) {
      throw new Error('Missing document.body.dataset.graphicsTier after boot');
    }
    if (diag.errorText) {
      throw new Error(`Unexpected #error text during boot: ${diag.errorText}`);
    }
    for (const b of diag.menuButtons) {
      if (!b.ok) throw new Error(`Missing menu button after boot: ${b.sel}`);
    }
    return { status: 'PASS', pageErrors, consoleErrors, readPixelsWarnings, diag };
  } finally {
    await browser?.close();
    server?.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runBootSmoke()
    .then((res) => {
      console.log(`Boot smoke PASS (tier=${res.diag.graphicsTier}, pageErrors=${res.pageErrors.length}, consoleErrors=${res.consoleErrors.length}, readPixels=${res.readPixelsWarnings.length})`);
    })
    .catch((err) => {
      const msg = err?.message || String(err);
      if (process.env.GITHUB_ACTIONS) console.log(`::error::Boot smoke FAIL: ${msg}`);
      console.error('Boot smoke FAIL:', msg);
      process.exitCode = 1;
    });
}

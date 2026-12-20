import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  // Simulate a menu whose very first frame has not rendered yet: the sentinel is armed.
  await p.evaluate(() => localStorage.setItem('rof-boot-sentinel-v1', JSON.stringify({ mapId: 'range', mode: null, phase: 'boot-start', ts: Date.now() })));
  await p.tap('#start-snd-btn'); await p.waitForTimeout(400);
  const selected = await p.evaluate(() => document.querySelector('[data-play-mode]')?.textContent);
  await p.tap('#start-snd-btn');
  await p.waitForSelector('body.playing', { timeout: 90000 }).catch(async () => {
    console.log('NOT PLAYING', JSON.stringify(await p.evaluate(() => ({ url: location.search, err: document.getElementById('error')?.innerText, loading: document.getElementById('loading-screen')?.className, body: document.body.className }))));
    await p.screenshot({ path: '/tmp/handoff-fail.jpg', quality: 80 });
  });
  const state = await p.evaluate(() => ({
    mode: document.getElementById('mode-label')?.innerText,
    map: document.getElementById('map-current-label')?.textContent,
    error: document.getElementById('error')?.offsetWidth ? document.getElementById('error').textContent : '',
    url: location.search,
  }));
  console.log('selected:', selected, '| after handoff:', JSON.stringify(state));
  await p.screenshot({ path: 'docs/evidence/team29/handoff-snd.jpg', quality: 86 });
} finally { await b.close(); await s.close(); }

import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-snd-btn'); await p.waitForTimeout(350); await p.tap('#start-snd-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.evaluate(() => {
    const el = document.getElementById('center-banner');
    el.className = 'show wave';
    el.replaceChildren(Object.assign(document.createElement('strong'), { textContent: 'تست بنر' }));
    const chain = [];
    let n = el;
    while (n && n !== document.documentElement) { const cs = getComputedStyle(n); chain.push({ id: n.id || n.tagName, op: cs.opacity, vis: cs.visibility, disp: cs.display, z: cs.zIndex, of: cs.overflow, tf: cs.transform.slice(0, 24), pos: cs.position }); n = n.parentElement; }
    window.__chain = chain;
    el.style.setProperty('opacity', '1', 'important');
  });
  console.log(JSON.stringify(await p.evaluate(() => window.__chain), null, 0).replace(/\},\{/g, '},\n{'));
  await p.screenshot({ path: '/tmp/banner-test.jpg', quality: 90 });
} finally { await b.close(); await s.close(); }

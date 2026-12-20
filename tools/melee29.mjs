import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(350); await p.tap('#start-tdm-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.waitForTimeout(2500);
  const info = await p.evaluate(() => {
    const el = document.getElementById('touch-melee'); const r = el.getBoundingClientRect();
    const cx = Math.round(r.x + r.width / 2), cy = Math.round(r.y + r.height / 2);
    const top = document.elementFromPoint(cx, cy);
    const cs = getComputedStyle(el);
    return { cx, cy, topId: top?.id || top?.tagName, pe: cs.pointerEvents, ta: cs.touchAction, disabled: el.disabled, opacity: cs.opacity };
  });
  console.log('melee hit-test:', JSON.stringify(info));
  const t0 = Date.now();
  try { await p.tap('#touch-melee', { timeout: 12000 }); console.log('tap ok in', Date.now() - t0, 'ms'); }
  catch (e) { console.log('tap failed after', Date.now() - t0, 'ms:', e.message.split('\n')[0]); }
} finally { await b.close(); await s.close(); }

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
  const c = await p.context().newCDPSession(p); const pad = await p.locator('#move-pad').boundingBox();
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }] });
  await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 - 40 }] });
  await p.waitForTimeout(4000);
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const read = () => p.evaluate(() => { const el = document.getElementById('flash-overlay'); const cs = el ? getComputedStyle(el) : null; return { cls: el?.className || '', op: cs?.opacity, hp: document.getElementById('health-value')?.innerText }; });
  const peak = [];
  for (let i = 0; i < 60; i++) {
    await p.waitForTimeout(500);
    const r = await read();
    if (Number(r.op) > 0.02) { peak.push(i * 0.5); if (peak.length === 1) await p.screenshot({ path: 'docs/evidence/team29/flash-onset.jpg', quality: 82 }); }
    if (peak.length && Number(r.op) <= 0.02) { console.log('flash cleared after', i * 0.5, 's; samples', peak.join(',')); break; }
  }
  if (!peak.length) console.log('no flash overlay observed in 30s');
  await p.screenshot({ path: 'docs/evidence/team29/flash-after.jpg', quality: 82 });
} finally { await b.close(); await s.close(); }

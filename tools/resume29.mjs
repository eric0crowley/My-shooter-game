import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const title = () => p.locator('[data-tut-title]').innerText().catch(() => 'hidden');
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-training-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  const c = await p.context().newCDPSession(p);
  const pad = await p.locator('#move-pad').boundingBox();
  for (const [type, dy] of [['touchStart', 0], ['touchMove', -44], ['touchEnd', 0]]) {
    await c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 + dy }] });
    if (type === 'touchMove') await p.waitForTimeout(900);
  }
  await p.tap('#touch-fire'); await p.waitForTimeout(300);
  console.log('before reload:', await title());
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-training-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  console.log('after reload:', await title());
  await p.screenshot({ path: 'docs/evidence/first29/resume-result.jpg', quality: 88 });
} finally { await b.close(); await s.close(); }

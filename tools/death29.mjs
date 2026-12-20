import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const hpNum = () => p.evaluate(() => Number((document.getElementById('health-value')?.innerText || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(350); await p.tap('#start-tdm-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  const c = await p.context().newCDPSession(p); const pad = await p.locator('#move-pad').boundingBox();
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }] });
  await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 - 44 }] });
  await p.waitForTimeout(4500);
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(800);
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }] });
  await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 - 44 }] });
  await p.waitForTimeout(4500);
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  let died = false;
  for (let i = 0; i < 75 && !died; i++) {
    await p.waitForTimeout(800);
    const hp = await hpNum();
    if (hp === 0) {
      died = true;
      await p.screenshot({ path: 'docs/evidence/team29/death.jpg', quality: 86 });
      const info = await p.evaluate(() => ({
        banner: document.getElementById('center-banner')?.innerText?.replace(/\s+/g, ' ').trim(),
        feed: document.getElementById('kill-feed')?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 120),
        body: document.body.className,
      }));
      console.log('died:', JSON.stringify(info));
    }
  }
  if (!died) console.log('survived the 20s exposure window');
  await p.waitForTimeout(1600);
  console.log('hp after respawn window:', await hpNum());
  await p.screenshot({ path: 'docs/evidence/team29/respawned.jpg', quality: 86 });
} finally { await b.close(); await s.close(); }

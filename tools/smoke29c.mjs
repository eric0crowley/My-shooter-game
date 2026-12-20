import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const contrast = async () => {
  const buf = await p.screenshot({ type: 'jpeg', quality: 60, clip: { x: 120, y: 100, width: 600, height: 190 } });
  return p.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/jpeg;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = 80; c.height = 25; const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, 80, 25);
    const d = ctx.getImageData(0, 0, 80, 25).data; const l = [];
    for (let i = 0; i < d.length; i += 4) l.push((d[i] + d[i + 1] + d[i + 2]) / 3);
    const mean = l.reduce((a, x) => a + x, 0) / l.length;
    const sd = Math.sqrt(l.reduce((a, x) => a + (x - mean) ** 2, 0) / l.length);
    return { mean: Math.round(mean), sd: Math.round(sd) };
  }, buf.toString('base64'));
};
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(350); await p.tap('#start-tdm-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.waitForTimeout(1200);
  const c = await p.context().newCDPSession(p); const pad = await p.locator('#move-pad').boundingBox();
  const start = async () => { await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }] }); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 - 42 }] }); };
  const stop = async () => { await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  console.log('baseline', JSON.stringify(await contrast()));
  await p.tap('#touch-tactical');       // smoke, fuses in 1.35 s
  await p.waitForTimeout(1500);
  await start();
  for (let i = 0; i < 9; i++) {
    await p.waitForTimeout(1000);
    const m = await contrast();
    console.log((i + 1) + 's walk', JSON.stringify(m));
    if (m.sd < 22) { await p.screenshot({ path: `docs/evidence/team29/in-smoke-${i}.jpg`, quality: 85 }); }
  }
  await stop();
  await p.screenshot({ path: 'docs/evidence/team29/in-smoke-final.jpg', quality: 85 });
} finally { await b.close(); await s.close(); }

import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const bright = async () => {
  const buf = await p.screenshot({ type: 'jpeg', quality: 55, clip: { x: 120, y: 110, width: 600, height: 170 } });
  return p.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/jpeg;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = 60; c.height = 20; const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, 60, 20);
    const d = ctx.getImageData(0, 0, 60, 20).data; let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
    return Math.round(sum / (d.length / 4));
  }, buf.toString('base64'));
};
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(350); await p.tap('#start-tdm-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.waitForTimeout(2500);
  console.log('before tactical b=', await bright(), 'button=', await p.locator('#touch-tactical').innerText());
  await p.screenshot({ path: 'docs/evidence/team29/smoke-before.jpg', quality: 85 });
  await p.tap('#touch-tactical');
  for (const t of [1500, 900, 900, 1200]) {
    await p.waitForTimeout(t);
    console.log('after +', t, 'b=', await bright());
  }
  await p.screenshot({ path: 'docs/evidence/team29/smoke-after.jpg', quality: 85 });
  console.log('tactical now', await p.locator('#touch-tactical').innerText());
} finally { await b.close(); await s.close(); }

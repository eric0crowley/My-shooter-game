import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const overlay = () => p.evaluate(() => {
  const op = (id) => Number(getComputedStyle(document.getElementById(id) || document.body).opacity);
  return { flash: op('flash-overlay'), vignette: op('damage-vignette'), hp: document.getElementById('health-value')?.innerText, smokeSprites: document.querySelectorAll('.smoke, #smoke').length };
});
const brightness = async () => {
  const buf = await p.screenshot({ type: 'jpeg', quality: 55, clip: { x: 120, y: 110, width: 600, height: 170 } });
  return p.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/jpeg;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = 60; c.height = 20;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, 60, 20);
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
  const c = await p.context().newCDPSession(p); const pad = await p.locator('#move-pad').boundingBox();
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }] });
  await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 - 40 }] });
  await p.waitForTimeout(3500);
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  let peak = { b: 0, t: 0 };
  const rows = [];
  for (let i = 0; i < 55; i++) {
    const [br, ov] = [await brightness(), await overlay()];
    rows.push(`${(i * 1.2).toFixed(1)}s b=${br} flash=${ov.flash.toFixed(2)} vig=${ov.vignette.toFixed(2)} hp=${ov.hp}`);
    if (br > peak.b) peak = { b: br, t: i * 1.2 };
    if (br > 175) await p.screenshot({ path: `docs/evidence/team29/veil-${i}.jpg`, quality: 80 });
    await p.waitForTimeout(1200);
  }
  console.log(rows.join('\n'));
  console.log('peak brightness', peak.b, 'at', peak.t + 's');
} finally { await b.close(); await s.close(); }

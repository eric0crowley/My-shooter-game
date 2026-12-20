import { preview } from 'vite';
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const tag = process.argv[2] || 'before';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(350); await p.tap('#start-tdm-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.waitForTimeout(3000);
  const box = await p.evaluate(() => { const r = document.getElementById('radar').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; });
  const shot = await p.screenshot({ clip: box, type: 'png' });
  writeFileSync(`docs/evidence/team29/radar-${tag}.png`, shot);
  const stat = await p.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const lum = [];
    const cx = c.width / 2, cy = c.height / 2, rad = Math.min(cx, cy) - 3;
    for (let yy = 1; yy < c.height - 1; yy++) for (let xx = 1; xx < c.width - 1; xx++) {
      if (Math.hypot(xx - cx, yy - cy) > rad) continue;
      const i = (yy * c.width + xx) * 4;
      lum.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    }
    lum.sort((a, b) => a - b);
    const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
    const sd = Math.sqrt(lum.reduce((a, v) => a + (v - mean) ** 2, 0) / lum.length);
    const q = (f) => lum[Math.floor(f * (lum.length - 1))];
    return { n: lum.length, mean: +mean.toFixed(1), sd: +sd.toFixed(1), p05: +q(0.05).toFixed(1), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), spread: +(q(0.95) - q(0.05)).toFixed(1), brightPx: +(lum.filter(v => v > q(0.05) + 18).length / lum.length * 100).toFixed(1) };
  }, shot.toString('base64'));
  console.log(tag, JSON.stringify(box), JSON.stringify(stat));
} finally { await b.close(); await s.close(); }

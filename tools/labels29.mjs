import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
for (const [w, h] of [[844, 390], [740, 360]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(350); await p.tap('#start-tdm-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.waitForTimeout(2500);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#touch-controls button, .fire-button')].filter(b => b.offsetWidth).map(b => {
    const small = b.querySelector('small'); const r = b.getBoundingClientRect(); const cs = small && getComputedStyle(small);
    return { id: b.id || 'fire', label: small ? small.textContent.trim() : '', fs: cs ? cs.fontSize : '', color: cs ? cs.color : '', w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
  }));
  console.log(w + 'x' + h, JSON.stringify(rows));
  await p.close();
}
await b.close(); await s.close();

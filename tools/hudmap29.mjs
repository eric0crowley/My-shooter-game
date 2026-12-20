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
  await p.waitForTimeout(3000);
  const rows = await p.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 6 || r.width > 800 || r.top < 200) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
      const txt = el.children.length ? '' : (el.textContent || '').trim();
      if (!txt && !el.className) continue;
      out.push({ id: el.id, cls: String(el.className).slice(0, 26), txt: txt.slice(0, 20), fs: cs.fontSize, color: cs.color, top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) });
    }
    return out;
  });
  console.log(JSON.stringify(rows, null, 0).replace(/\},\{/g, '},\n{'));
} finally { await b.close(); await s.close(); }

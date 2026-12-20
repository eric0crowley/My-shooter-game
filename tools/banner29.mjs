import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const modes = [['tdm', '#start-tdm-btn'], ['ffa', '#start-ffa-btn'], ['snd', '#start-snd-btn']];
for (const [w, h] of [[844, 390], [740, 360]]) {
  for (const [name, btn] of modes) {
    const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
    await p.tap(btn); await p.waitForTimeout(350); await p.tap(btn);
    await p.waitForSelector('body.playing', { timeout: 60000 });
    await p.waitForTimeout(700);
    const r = await p.evaluate(() => {
      const rect = (id) => { const el = document.getElementById(id); if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), op: +Number(cs.opacity).toFixed(2), z: cs.zIndex, txt: el.innerText.replace(/\s+/g, ' ').trim().slice(0, 34) }; };
      const bn = rect('center-banner'), us = rect('snd-us'), them = rect('snd-them');
      const stripTop = us ? us.top : null, stripBottom = us ? Math.max(us.bottom, them.bottom) : null;
      const overlap = bn && us ? Math.max(0, Math.min(bn.bottom, stripBottom) - Math.max(bn.top, stripTop)) : null;
      return { banner: bn, strip: us ? { top: stripTop, bottom: stripBottom } : null, overlap, chip: rect('snd-bomb-chip') };
    });
    console.log(`${w}x${h} ${name}`, JSON.stringify(r));
    await p.screenshot({ path: `docs/evidence/team29/banner-${name}-${w}.jpg`, quality: 88 });
    await p.close();
  }
}
await b.close(); await s.close();

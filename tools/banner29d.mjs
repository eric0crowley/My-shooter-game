// Real banners, real code path — only the 2.2s auto-fade timer is stretched so a
// SwiftShader screenshot (300-800ms) can still catch the painted frame.
import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const modes = [['snd', '#start-snd-btn'], ['tdm', '#start-tdm-btn']];
for (const [name, btn] of modes) {
  const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.addInitScript(() => {
    const st = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms, ...rest) => st(fn, ms === 2200 ? 30000 : ms, ...rest);
  });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap(btn); await p.waitForTimeout(350); await p.tap(btn);
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.waitForTimeout(1200);
  const st = await p.evaluate(() => { const el = document.getElementById('center-banner'); const r = el.getBoundingClientRect(); return { op: getComputedStyle(el).opacity, txt: el.innerText.replace(/\s+/g, ' ').trim(), top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
  await p.screenshot({ path: `docs/evidence/team29/banner-${name}-real.jpg`, quality: 90 });
  console.log(name, JSON.stringify(st));
  await p.close();
}
await b.close(); await s.close();

import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
for (const [w, h] of [[844, 390], [740, 360], [915, 412]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-ffa-btn'); await p.waitForTimeout(350); await p.tap('#start-ffa-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.waitForTimeout(2200);
  const r = await p.evaluate(() => {
    document.body.classList.add('gg-dead');
    const banner = document.getElementById('center-banner');
    banner.innerHTML = '<strong>کشته شدی</strong><small>بازگشت تا ۳ ثانیه</small>'; banner.classList.add('show');
    const bb = banner.getBoundingClientRect();
    const panel = document.getElementById('snd-us').closest('[class]');
    const pu = document.getElementById('snd-us').getBoundingClientRect(), pt = document.getElementById('snd-them').getBoundingClientRect();
    const top = Math.min(pu.top, pt.top), bottom = Math.max(pu.bottom, pt.bottom);
    return { banner: [Math.round(bb.top), Math.round(bb.bottom)], score: [Math.round(top), Math.round(bottom)], overlapPx: Math.round(Math.max(0, Math.min(bb.bottom, bottom) - Math.max(bb.top, top))) };
  });
  console.log(w + 'x' + h, JSON.stringify(r));
  await p.screenshot({ path: `docs/evidence/team29/deadui-${w}x${h}.jpg`, quality: 86 });
  await p.close();
}
await b.close(); await s.close();

import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const modes = [['snd', '#start-snd-btn'], ['ffa', '#start-ffa-btn']];
for (const [name, btn] of modes) {
  const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap(btn); await p.waitForTimeout(350); await p.tap(btn);
  await p.waitForSelector('body.playing', { timeout: 60000 });
  let best = null;
  for (let i = 0; i < 60; i++) {
    const st = await p.evaluate(() => { const el = document.getElementById('center-banner'); const cs = getComputedStyle(el); return { op: Number(cs.opacity), t: el.innerText.replace(/\s+/g, ' ').trim().slice(0, 40) }; });
    if (st.op > 0.9) { best = st; await p.screenshot({ path: `docs/evidence/team29/banner-${name}-visible.jpg`, quality: 90 }); break; }
    await p.waitForTimeout(60);
  }
  console.log(name, 'banner visible capture:', JSON.stringify(best));
  await p.close();
}
await b.close(); await s.close();

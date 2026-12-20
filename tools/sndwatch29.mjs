// Watches one S&D match: round counter, timer, round-end banners, what the player is told.
import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-snd-btn'); await p.waitForTimeout(350); await p.tap('#start-snd-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  const read = () => p.evaluate(() => {
    const t = (id) => document.getElementById(id)?.innerText?.replace(/\s+/g, ' ').trim() || '';
    return { round: t('snd-round'), hint: t('snd-hint'), us: t('snd-us'), them: t('snd-them'), banner: t('center-banner'), op: +Number(getComputedStyle(document.getElementById('center-banner')).opacity).toFixed(2), hp: t('health-value'), alive: t('snd-alive'), cls: document.body.className.replace('touch-device has-zone ', '') };
  });
  let prev = '';
  const t0 = Date.now();
  for (let i = 0; i < 300; i++) {
    const r = await read();
    const key = [r.round, r.us, r.them, r.banner, r.cls].join('|');
    if (key !== prev) {
      console.log('t+' + ((Date.now() - t0) / 1000).toFixed(0) + 's', JSON.stringify(r));
      prev = key;
      if (r.op > 0.5 && r.banner) await p.screenshot({ path: `docs/evidence/team29/snd-event-${Math.round((Date.now() - t0) / 1000)}s.jpg`, quality: 82 });
    }
    if (/game-over|results/.test(r.cls)) { console.log('match ended'); break; }
    await p.waitForTimeout(1200);
  }
  await p.screenshot({ path: 'docs/evidence/team29/snd-end.jpg', quality: 85 });
} finally { await b.close(); await s.close(); }

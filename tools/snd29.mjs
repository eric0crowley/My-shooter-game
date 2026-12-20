import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const fa = (x) => (x || '').replace(/\s+/g, ' ').trim();
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-snd-btn'); await p.waitForTimeout(400); await p.tap('#start-snd-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  console.log('map/mode:', await p.evaluate(() => document.getElementById('mode-label')?.textContent + ' | ' + document.getElementById('map-label')?.textContent));
  await p.waitForTimeout(1200);
  const snap = () => p.evaluate(() => {
    const g = (id) => { const el = document.getElementById(id); if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { t: el.innerText?.replace(/\s+/g, ' ').trim().slice(0, 40), fs: cs.fontSize, vis: cs.display !== 'none' && Number(cs.opacity) > 0.05, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    return { banner: g('center-banner'), panel: g('snd-panel'), round: g('snd-round'), hint: g('snd-hint'), us: g('snd-us'), them: g('snd-them'), chip: g('snd-bomb-chip'), action: g('snd-action'), alive: g('snd-alive') };
  });
  console.log('t+1.2s:', JSON.stringify(await snap()));
  await p.screenshot({ path: 'docs/evidence/team29/snd-start.jpg', quality: 88 });
  await p.waitForTimeout(9000);
  console.log('t+10s:', JSON.stringify(await snap()));
  await p.screenshot({ path: 'docs/evidence/team29/snd-live.jpg', quality: 88 });
} finally { await b.close(); await s.close(); }

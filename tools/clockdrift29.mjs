// Does in-game time track wall time on this renderer? Samples the S&D round clock every 5s.
import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const secs = (t) => { const m = (t || '').match(/(\d+):(\d+)/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-snd-btn'); await p.waitForTimeout(350); await p.tap('#start-snd-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  // wait for the live clock
  let start = null;
  for (let i = 0; i < 40 && start === null; i++) { await p.waitForTimeout(500); start = secs(await p.evaluate(() => document.getElementById('snd-hint')?.textContent)); }
  const t0 = Date.now();
  const samples = [];
  for (let i = 0; i < 7; i++) {
    await p.waitForTimeout(5000);
    const v = secs(await p.evaluate(() => document.getElementById('snd-hint')?.textContent));
    samples.push({ wall: +((Date.now() - t0) / 1000).toFixed(0), clock: v });
  }
  const fps = await p.evaluate(() => new Promise((res) => { let n = 0; const t = performance.now(); const tick = () => { n++; if (performance.now() - t < 3000) requestAnimationFrame(tick); else res((n / ((performance.now() - t) / 1000)).toFixed(1)); }; requestAnimationFrame(tick); }));
  console.log('clock samples:', JSON.stringify(samples), '| rAF fps', fps);
  const first = samples[0], last = samples[samples.length - 1];
  if (first.clock != null && last.clock != null) console.log('in-game seconds elapsed', first.clock - last.clock, 'over wall', last.wall - first.wall, 's → ratio', ((first.clock - last.clock) / (last.wall - first.wall)).toFixed(2));
} finally { await b.close(); await s.close(); }

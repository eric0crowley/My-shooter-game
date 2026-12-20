import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
async function run(mode, btn, w, h) {
  const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  try {
    await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
    await p.tap(btn); await p.waitForTimeout(350); await p.tap(btn);
    await p.waitForSelector('body.playing', { timeout: 60000 });
    await p.waitForTimeout(4000);
    const m = await p.evaluate(() => {
      const r = (sel) => { const el = document.querySelector(sel); if (!el || el.hidden || !el.offsetWidth) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
      const hit = (a, c) => a && c && a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
      const boxes = { top: r('#top-bar'), snd: r('#snd-panel'), flags: r('#dom-flags'), pause: r('#pause-btn'), radar: r('#radar') };
      const overlaps = []; for (const [k1, v1] of Object.entries(boxes)) for (const [k2, v2] of Object.entries(boxes)) if (k1 < k2 && hit(v1, v2)) overlaps.push(`${k1}×${k2}`);
      const round = document.getElementById('snd-round');
      return { round: { text: round.innerText, fs: getComputedStyle(round).fontSize, w: Math.round(round.getBoundingClientRect().width), scroll: round.scrollWidth, clipped: round.scrollWidth > Math.ceil(round.getBoundingClientRect().width) + 1 }, boxes, overlaps, vw: innerWidth };
    });
    console.log(mode, w + 'x' + h, JSON.stringify(m));
    await p.screenshot({ path: `docs/evidence/team29/${mode}-${w}x${h}.jpg`, quality: 86 });
  } finally { await p.close(); }
}
try {
  await run('tdm', '#start-tdm-btn', 844, 390);
  await run('dom', '#start-dom-btn', 844, 390);
  await run('hp', '#start-hp-btn', 844, 390);
  await run('dom', '#start-dom-btn', 740, 360);
} finally { await b.close(); await s.close(); }

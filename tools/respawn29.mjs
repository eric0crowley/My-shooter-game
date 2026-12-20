import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.evaluate(() => {
    window.__marks = [];
    const t = () => Math.round(performance.now());
    let dead = document.body.classList.contains('gg-dead');
    new MutationObserver(() => {
      const now = document.body.classList.contains('gg-dead');
      if (now !== dead) { window.__marks.push([now ? 'gg-dead-on' : 'gg-dead-off', t()]); dead = now; }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    let last = null;
    setInterval(() => {
      const v = document.getElementById('health-value')?.textContent?.trim();
      if (v !== last) { window.__marks.push(['hp:' + v, t()]); last = v; }
    }, 20);
  });
  await p.evaluate(() => { const el = document.getElementById('bot-difficulty'); if (el) { el.value = 'hard'; el.dispatchEvent(new Event('change', { bubbles: true })); } });
  await p.tap('#start-ffa-btn'); await p.waitForTimeout(350); await p.tap('#start-ffa-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  const t0 = Date.now();
  for (let i = 0; i < 700; i++) {
    await p.waitForTimeout(300);
    const dead = await p.evaluate(() => document.body.classList.contains('gg-dead'));
    if (dead) { console.log('died at ~' + ((Date.now() - t0) / 1000).toFixed(0) + 's'); break; }
  }
  await p.waitForTimeout(6000);
  const marks = await p.evaluate(() => window.__marks.filter(m => m[0].startsWith('gg') || m[0] === 'hp:۰' || m[0] === 'hp:۱۰۰' || m[0] === 'hp:۸۵' || m[0] === 'hp:۷۰' || m[0] === 'hp:۸۸'));
  const by = marks.filter(m => /gg-dead|hp/.test(m[0]));
  console.log('marks:', JSON.stringify(by.slice(-14)));
  const on = by.filter(m => m[0] === 'gg-dead-on').pop(), off = by.filter(m => m[0] === 'gg-dead-off').pop();
  if (on && off) console.log('gg-dead visible for', (off[1] - on[1]) + 'ms');
  const zero = by.findIndex(m => m[0] === 'gg-dead-on');
  console.log('banner text now:', JSON.stringify(await p.evaluate(() => document.getElementById('center-banner')?.innerText?.replace(/\s+/g, ' ').trim())));
} finally { await b.close(); await s.close(); }

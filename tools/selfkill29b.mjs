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
    let dead = false;
    new MutationObserver(() => {
      const now = document.body.classList.contains('gg-dead');
      if (now !== dead) { window.__marks.push([now ? 'dead-on' : 'dead-off', t()]); dead = now; }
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
  await p.waitForTimeout(2500);
  const c = await p.context().newCDPSession(p);
  const pad = await p.locator('#move-pad').boundingBox();
  const walk = async (ms) => {
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }] });
    await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 - 44 }] });
    await p.waitForTimeout(ms);
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await walk(5000);
  const t0 = Date.now();
  let deadAt = null;
  for (let i = 0; i < 900 && !deadAt; i++) {
    await p.waitForTimeout(300);
    const m = await p.evaluate(() => window.__marks.filter(x => x[0] === 'dead-on').length);
    if (m > 0) deadAt = Date.now();
  }
  if (!deadAt) { console.log('no death in 270s'); }
  else {
    console.log('first death at ~' + ((deadAt - t0) / 1000).toFixed(0) + 's after the walk');
    await p.waitForTimeout(5000);
    const marks = await p.evaluate(() => window.__marks);
    const on = marks.find(m => m[0] === 'dead-on');
    const off = on && marks.find(m => m[0] === 'dead-off' && m[1] > on[1]);
    const hp0 = on && marks.filter(m => m[0] === 'hp:۰').find(m => m[1] >= on[1]);
    const back = hp0 && marks.find(m => m[1] > hp0[1] && m[0].startsWith('hp:') && m[0] !== 'hp:۰');
    console.log('dead-on', on[1], '| dead-off', off ? off[1] + ' (' + (off[1] - on[1]) + 'ms)' : 'none');
    if (hp0 && back) console.log('hp ۰ -> ' + back[0] + ' in ' + (back[1] - hp0[1]) + 'ms; dead-on -> hp back ' + (back[1] - on[1]) + 'ms');
  }
  console.log('marks tail:', JSON.stringify((await p.evaluate(() => window.__marks)).slice(-8)));
} finally { await b.close(); await s.close(); }

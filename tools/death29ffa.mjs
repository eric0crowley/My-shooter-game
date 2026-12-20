import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
const fa = (s) => Number((s || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const hp = async () => fa(await p.evaluate(() => document.getElementById('health-value')?.innerText));
const walk = async (ms) => { const c = await p.context().newCDPSession(p); const pad = await p.locator('#move-pad').boundingBox();
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }] });
  await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 - 44 }] });
  await p.waitForTimeout(ms);
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-ffa-btn'); await p.waitForTimeout(350);
  const picked = await p.evaluate(() => document.querySelector('[data-play-mode]')?.textContent);
  await p.tap('#start-ffa-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  console.log('mode picked:', picked, '| label:', await p.evaluate(() => document.getElementById('mode-label')?.innerText));
  await p.waitForTimeout(2500);
  await walk(3500);
  const trace = [];
  let died = false;
  for (let i = 0; i < 100 && !died; i++) {
    await p.waitForTimeout(700);
    const v = await hp();
    trace.push(v);
    if (v === 0) {
      died = true;
      const info = await p.evaluate(() => ({
        banner: document.getElementById('center-banner')?.innerText?.replace(/\s+/g, ' ').trim(),
        feed: document.getElementById('kill-feed')?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 160),
        body: document.body.className,
      }));
      console.log('DEATH at ~' + ((i + 1) * 0.7).toFixed(1) + 's:', JSON.stringify(info));
      await p.screenshot({ path: 'docs/evidence/team29/ffa-death.jpg', quality: 86 });
    }
  }
  if (!died) console.log('no death in 70s; hp trace tail', trace.slice(-8).join(','));
  await p.waitForTimeout(4000);
  const after = await p.evaluate(() => ({ hp: document.getElementById('health-value')?.innerText, playing: document.body.classList.contains('playing'), results: document.getElementById('game-over')?.offsetWidth > 0 }));
  console.log('after respawn window:', JSON.stringify(after));
  await p.screenshot({ path: 'docs/evidence/team29/ffa-respawn.jpg', quality: 86 });
} finally { await b.close(); await s.close(); }

import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const hp = () => p.evaluate(() => document.getElementById('health-value')?.innerText || '');
const ctl = async (dy) => { const c = await p.context().newCDPSession(p); const pad = await p.locator('#move-pad').boundingBox();
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }] });
  await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 + dy }] });
  await p.waitForTimeout(2500);
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(350); await p.tap('#start-tdm-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  console.log('spawn hp', await hp());
  await p.waitForTimeout(3000);
  await ctl(-40); await ctl(-40);
  const seen = [];
  for (let i = 0; i < 10; i++) { await p.waitForTimeout(4000); seen.push(await hp()); if (i === 4) await p.screenshot({ path: 'docs/evidence/team29/advance.jpg', quality: 84 }); }
  console.log('hp trace after advancing:', seen.join(' → '));
  const dead = await p.isVisible('#game-over');
  console.log('results screen:', dead);
  await p.screenshot({ path: 'docs/evidence/team29/advanced.jpg', quality: 84 });
} finally { await b.close(); await s.close(); }

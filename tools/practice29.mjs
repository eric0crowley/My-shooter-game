import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
const mmr = () => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('rof-profile-v1') || '{}')?.stats?.mmr ?? null; } catch { return null; } });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-training-btn', { timeout: 8000 });
  await p.waitForSelector('body.playing', { timeout: 60000 });
  const before = await mmr();
  console.log('tutorial safety visible:', await p.locator('[data-tut-safe]').isVisible());
  await p.tap('#tutorial-skip-btn');
  await p.waitForTimeout(400);
  console.log('safety after skip:', await p.locator('[data-tut-safe]').isVisible());
  const died = await p.waitForSelector('#game-over', { state: 'visible', timeout: 150000 }).then(() => true).catch(() => false);
  console.log('died to bots after skip:', died, '| mmr before/after:', before, await mmr());
  if (died) {
    await p.waitForTimeout(600);
    const board = await p.locator('#final-board').innerText().catch(() => '');
    console.log('breakdown:', board.replace(/\s+/g, ' ').slice(0, 200));
    await p.screenshot({ path: 'docs/evidence/first29/practice-result.jpg', quality: 88 });
  }
  console.log('mmr unchanged:', before === await mmr());
} finally { await b.close(); await s.close(); }

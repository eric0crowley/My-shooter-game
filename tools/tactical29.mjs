import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(350); await p.tap('#start-tdm-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  await p.waitForTimeout(2500);
  const read = () => p.evaluate(() => { const b = document.getElementById('touch-tactical'); return { text: b.innerText.replace(/\s+/g, ' ').trim(), span: b.querySelector('span')?.textContent, small: b.querySelector('small')?.textContent, disabled: b.disabled }; });
  console.log('before', JSON.stringify(await read()));
  const box = await p.evaluate(() => { const r = document.getElementById('touch-tactical').getBoundingClientRect(); return { x: Math.round(r.x) - 6, y: Math.round(r.y) - 6, width: Math.round(r.width) + 12, height: Math.round(r.height) + 14 }; });
  await p.screenshot({ path: 'docs/evidence/team29/tactical-before.jpg', quality: 92, clip: box });
  await p.tap('#touch-tactical');
  await p.waitForTimeout(600);
  console.log('after tap', JSON.stringify(await read()));
  await p.screenshot({ path: 'docs/evidence/team29/tactical-after.jpg', quality: 92, clip: box });
} finally { await b.close(); await s.close(); }

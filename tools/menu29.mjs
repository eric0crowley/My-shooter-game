import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  const look = () => p.evaluate(() => [...document.querySelectorAll('.mode-card')].map(el => { const cs = getComputedStyle(el); return { id: el.id, sel: el.classList.contains('selected'), border: cs.borderColor, shadow: cs.boxShadow.slice(0, 40), opacity: cs.opacity }; }));
  console.log('before', JSON.stringify(await look()));
  await p.screenshot({ path: 'docs/evidence/team29/menu-before.jpg', quality: 88 });
  await p.tap('#start-tdm-btn'); await p.waitForTimeout(500);
  console.log('after', JSON.stringify(await look()));
  await p.screenshot({ path: 'docs/evidence/team29/menu-selected.jpg', quality: 88 });
} finally { await b.close(); await s.close(); }

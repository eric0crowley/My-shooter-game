import { preview } from 'vite';
import { chromium } from 'playwright';
const s = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const fa = (x) => Number((x || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const hp = async () => fa(await p.evaluate(() => document.getElementById('health-value')?.innerText));
try {
  await p.goto(s.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 60000 });
  await p.evaluate(() => { const el = document.getElementById('bot-difficulty'); if (el) { el.value = 'hard'; el.dispatchEvent(new Event('change', { bubbles: true })); } });
  console.log('difficulty:', await p.evaluate(() => document.getElementById('bot-difficulty')?.value));
  await p.tap('#start-ffa-btn'); await p.waitForTimeout(350); await p.tap('#start-ffa-btn');
  await p.waitForSelector('body.playing', { timeout: 60000 });
  console.log('mode:', await p.evaluate(() => document.getElementById('mode-label')?.innerText), '| difficulty in game:', await p.evaluate(() => window.__rofDifficulty || 'n/a'));
  let died = false; const trace = [];
  for (let i = 0; i < 340 && !died; i++) {
    await p.waitForTimeout(i < 0 ? 700 : 50);
    const v = await hp(); trace.push(v);
    if (v === 0) {
      died = true;
      const info = await p.evaluate(() => ({ banner: document.getElementById('center-banner')?.innerText?.replace(/\s+/g, ' ').trim(), feed: document.getElementById('kill-feed')?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 160), body: document.body.className }));
      console.log('DEATH at ~' + ((i + 1) * 0.05).toFixed(1) + 's:', JSON.stringify(info));
      await p.screenshot({ path: 'docs/evidence/team29/ffa-death.jpg', quality: 86 });
    }
  }
  if (!died) console.log('no death in 238s; trace:', trace.filter((v, i) => i % 10 === 0).join(','));
  if (died) {
    const t0 = Date.now();
    let back = null;
    for (let j = 0; j < 200; j++) { await p.waitForTimeout(50); const v = await hp(); if (v > 0) { back = v; console.log('respawn after ' + ((Date.now() - t0) / 1000).toFixed(2) + 's, hp ' + v); break; } }
    if (!back) console.log('still dead after 10s');
    console.log('post-respawn banner:', JSON.stringify(await p.evaluate(() => document.getElementById('center-banner')?.innerText?.replace(/\s+/g, ' ').trim())));
    await p.screenshot({ path: 'docs/evidence/team29/ffa-respawn.jpg', quality: 86 });
  }
  await p.waitForTimeout(3500);
  console.log('after wait:', await p.evaluate(() => ({ hp: document.getElementById('health-value')?.innerText, playing: document.body.classList.contains('playing'), results: document.getElementById('game-over')?.offsetWidth > 0 })));
  await p.screenshot({ path: 'docs/evidence/team29/ffa-after.jpg', quality: 86 });
} finally { await b.close(); await s.close(); }

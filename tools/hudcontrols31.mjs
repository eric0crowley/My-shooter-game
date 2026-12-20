// HUD control probe for pause / view-toggle / emote (TASK-ENG-02).
//
// Boots the app on a Vite dev server, enters a live TDM match and reports, per
// viewport: the rendered box of each control, its neighbours, and what
// document.elementFromPoint() actually returns at the centre and at four axial
// points 2 px inside each edge — i.e. real hit routing, not just bounding boxes.
//
// Usage: node tools/hudcontrols31.mjs <tag> [640x360,740x360,...]
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium as pw } from 'playwright-core';

const tag = process.argv[2] || 'before';
const VIEWPORTS = [...new Set((process.argv[3] || '640x360,740x360').split(','))]
  .map((s) => s.split('x').map(Number)).filter(([w, h]) => w > 0 && h > 0);
const CONTROLS = ['pause-btn', 'view-toggle', 'emote-btn'];
const NEIGHBOURS = ['top-bar', 'radar', 'kill-feed', 'touch-ping', 'bottom-left', 'bottom-right', 'streak-btn'];

let executablePath = process.env.CHROMIUM_PATH || null;
let args = ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'];
if (!executablePath) {
  const { default: sparticuz } = await import('@sparticuz/chromium');
  executablePath = await sparticuz.executablePath();
  args = [...sparticuz.args, ...args];
}
const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await pw.launch({ executablePath, args });
mkdirSync('docs/evidence/team31', { recursive: true });
const results = [];

for (const [w, h] of VIEWPORTS) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#loading-screen:not(.done)', { state: 'hidden', timeout: 180000 });
  await page.tap('#start-tdm-btn');
  await page.waitForTimeout(500);
  await page.tap('#start-tdm-btn');
  await page.waitForSelector('body.playing', { timeout: 180000 });
  await page.waitForTimeout(4000);

  const data = await page.evaluate(({ controls, neighbours }) => {
    const box = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2), display: cs.display, visibility: cs.visibility, opacity: cs.opacity, top: cs.top, right: cs.right, zIndex: cs.zIndex, shown: cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > .05 && !el.hidden }; };
    const read = (id) => { const el = document.getElementById(id); if (!el) return { id, missing: true }; return { id, hiddenAttr: el.hidden, ...box(el) }; };
    const hit = (x, y) => {
      const el = document.elementFromPoint(x, y);
      if (!el) return null;
      const owner = el.closest('button, [id]');
      return { id: el.id || null, tag: el.tagName.toLowerCase(), owner: owner ? (owner.id || owner.className) : null };
    };
    const controlsOut = controls.map((id) => {
      const b = read(id);
      if (b.missing) return b;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2, inset = 2;
      return { ...b,
        center: hit(cx, cy),
        points: [
          ['left', b.x + inset, cy], ['right', b.x + b.w - inset, cy],
          ['top', cx, b.y + inset], ['bottom', cx, b.y + b.h - inset],
        ].map(([name, px, py]) => ({ name, px: +px.toFixed(1), py: +py.toFixed(1), hit: hit(px, py) })),
      };
    });
    const neighboursOut = neighbours.map(read);
    const all = [...controlsOut.filter((c) => !c.missing && c.shown), ...neighboursOut.filter((n) => !n.missing && n.shown)];
    const overlaps = [];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const ow = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ow > 0.5 && oh > 0.5) overlaps.push({ ids: [a.id, b.id], ow: +ow.toFixed(1), oh: +oh.toFixed(1) });
    }
    const gate = (async () => { const m = await import('/src/ui/HudSafety.js'); return m.auditHudBoxes(m.collectHudBoxes(document), { width: innerWidth, height: innerHeight, insets: {}, minTarget: 44 }); })();
    return { w: innerWidth, h: innerHeight, controls: controlsOut, neighbours: neighboursOut, overlaps, gate };
  }, { controls: CONTROLS, neighbours: NEIGHBOURS });
  data.gate = await page.evaluate(async () => {
    const m = await import('/src/ui/HudSafety.js');
    return m.auditHudBoxes(m.collectHudBoxes(document), { width: innerWidth, height: innerHeight, insets: {}, minTarget: 44 });
  });
  await page.screenshot({ path: `docs/evidence/team31/${tag}-${w}x${h}.png` });
  // Functional proof that both controls still do their job after the move/resize.
  const before = await page.getAttribute('#view-toggle', 'aria-pressed');
  await page.tap('#view-toggle'); await page.waitForTimeout(400);
  const after = await page.getAttribute('#view-toggle', 'aria-pressed');
  const functional = { viewToggleToggles: before !== after, before, after };
  await page.tap('#emote-btn'); await page.waitForTimeout(400);
  functional.emotePanelVisible = await page.isVisible('.emote-panel');
  if (functional.emotePanelVisible) { await page.tap('#emote-btn'); await page.waitForTimeout(300); }
  await page.tap('#pause-btn'); await page.waitForTimeout(600);
  functional.pauseScreenVisible = await page.isVisible('#pause-screen');
  data.functional = functional;
  data.tag = tag; data.viewport = `${w}x${h}`; data.errors = errors;
  results.push(data);
  console.log(`\n=== ${tag} ${w}x${h}  errors=${errors.length}`);
  for (const c of data.controls) {
    if (c.missing) { console.log(`  ${c.id} MISSING`); continue; }
    console.log(`  ${c.id.padEnd(12)} ${c.w}x${c.h} at (${c.x},${c.y}) shown=${c.shown} z=${c.zIndex} center->${c.center && (c.center.owner || c.center.id || c.center.tag)}`);
    console.log(`     points: ${c.points.map((p) => `${p.name}:${p.hit && (p.hit.owner || p.hit.tag)}`).join(' ')}`);
  }
  for (const n of data.neighbours) if (!n.missing && n.shown) console.log(`  ${n.id.padEnd(12)} ${n.w}x${n.h} at (${n.x},${n.y})`);
  console.log('  overlaps:', data.overlaps.length ? JSON.stringify(data.overlaps) : 'none');
  console.log('  functional:', JSON.stringify(data.functional));
  console.log('  gate:', data.gate.length ? data.gate.map((i) => `${i.type}:${i.ids.join('~')}`).join(' | ') : 'clean');
  await context.close();
}
writeFileSync(`docs/evidence/team31/${tag}.json`, JSON.stringify(results, null, 2));
await browser.close();
await server.close();

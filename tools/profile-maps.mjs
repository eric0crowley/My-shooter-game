// Profiles real Three.js renderer.info telemetry across maps using the opt-in ?test=1 hook.
// Usage: node tools/profile-maps.mjs [map1,map2,...]
// Outputs a Markdown table with calls, triangles, geometries, and textures per map.

import { startDevServer, launchBrowser, openMatch } from './hud-geometry.mjs';

const DEFAULT_MAPS = ['range', 'bazaar', 'metro', 'harbor', 'alcatraz'];
const maps = (process.argv[2] ? process.argv[2].split(',') : DEFAULT_MAPS).map((m) => m.trim()).filter(Boolean);

const server = await startDevServer({ port: 5395 });
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();

const results = [];
try {
  for (const map of maps) {
    try {
      await openMatch(page, server.url, {
        settleMs: 1200,
        query: `?map=${encodeURIComponent(map)}&autostart=tdm&touch&fastload&nohdri&test=1`,
      });
      const state = await page.evaluate(() => (typeof window.gameState === 'function' ? window.gameState() : null));
      results.push({ map, ok: Boolean(state?.renderer), state });
      console.log(`profiled ${map}:`, JSON.stringify(state?.renderer || null));
    } catch (err) {
      results.push({ map, ok: false, error: err.message });
      console.log(`failed ${map}: ${err.message}`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}

console.log('\n| Map | Calls | Triangles | Geometries | Textures |');
console.log('|---|---|---|---|---|');
for (const r of results) {
  if (r.ok && r.state?.renderer) {
    const x = r.state.renderer;
    console.log(`| ${r.map} | ${x.calls} | ${x.triangles} | ${x.geometries} | ${x.textures} |`);
  } else {
    console.log(`| ${r.map} | ERROR | - | - | - |`);
  }
}

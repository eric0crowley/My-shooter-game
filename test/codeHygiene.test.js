import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// v1.9.4: the 1.9.1 audit found a duplicate key in the material map (it had been sitting there for
// several versions because nothing checked). A duplicate key is invisible at runtime — the last one
// wins — so the only way to test it is to read the table itself.
test('v1.9.4: the collider material table has no duplicate keys', async () => {
  const source = await readFile(new URL('../src/combat/Materials.js', import.meta.url), 'utf8');
  const start = source.indexOf('const ');
  const open = source.indexOf('{', start);
  const close = source.indexOf('\n};', open);
  assert.ok(open > 0 && close > open, 'the table literal is where this test expects it');
  const body = source.slice(open + 1, close)
    .replace(/\/\/[^\n]*/g, '')          // comments may mention keys
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const keys = [...body.matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map(m => m[1]);
  const seen = new Map();
  const duplicates = [];
  for (const key of keys) {
    if (seen.has(key)) duplicates.push(key);
    seen.set(key, true);
  }
  assert.deepEqual(duplicates, [], `duplicate material keys: ${duplicates.join(', ')}`);
  assert.ok(keys.length > 40, `the scan actually read the table (${keys.length} keys)`);
});

test('v1.9.4: no DOM lookup or layout read in the per-frame path', async () => {
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const frame = main.slice(main.indexOf('function animateFrame('));
  const loop = frame.slice(0, frame.indexOf('\n  if (running && !gameOver) {\n    controls.pointerSpeed'));
  assert.ok(loop.length > 2000, 'the frame body was found');
  assert.equal(/document\.getElementById/.test(loop), false, 'the frame must not look elements up');
  assert.equal(/document\.querySelector/.test(loop), false);
  assert.equal(/getBoundingClientRect/.test(loop), false, 'nor force a layout read');
  // and the thumb stick caches its rect for the length of a drag
  assert.ok(main.includes('let movePadRect = null'), 'the pad rect is cached');
  assert.ok(/movePadRect \|\| \(movePadRect = movePad\.getBoundingClientRect\(\)\)/.test(main),
    'the cache is read before measuring');
  assert.ok(main.includes('invalidateMovePadRect();'), 'and dropped when the layout changes');
});

test('v1.9.4: every dev logging hook sits inside its query flag', async () => {
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const guards = [
    { flag: "location.search.includes('memlog')", label: '?memlog' },
    { flag: "debugFlags.has('layoutaudit')", label: '?layoutaudit' },
    { flag: "debugFlags.has('shots')", label: '?shots' },
  ];
  for (const guard of guards) {
    assert.ok(main.includes(guard.flag), `${guard.label} guard exists`);
  }
  // Each /__log POST must have one of those guards somewhere above it (the 1.9.1 audit claimed these
  // were unconditional; they are not, and this test now pins the real behaviour).
  const sites = [...main.matchAll(/fetch\('\/__log'/g)].map(m => m.index);
  assert.equal(sites.length, 3, `expected three dev log call sites, found ${sites.length}`);
  for (const site of sites) {
    const before = main.slice(0, site);
    const nearest = Math.max(...guards.map(g => before.lastIndexOf(g.flag)));
    assert.ok(nearest > 0 && site - nearest < 3000, `a /__log call at ${site} is not behind a guard`);
  }
});

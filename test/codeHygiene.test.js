import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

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
  const inputBinder = await readFile(new URL('../src/match/InputAndMobileBinder.js', import.meta.url), 'utf8');
  const frameLoop = await readFile(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  const frame = main.slice(main.indexOf('function animateFrame('));
  const loop = frame.slice(0, frame.indexOf('\nloadingReadiness.complete('));
  const perFrame = `${loop}\n${frameLoop}`;
  assert.ok(loop.length > 500 && frameLoop.length > 2000, 'the frame body was found');
  assert.equal(/document\.getElementById/.test(perFrame), false, 'the frame must not look elements up');
  assert.equal(/document\.querySelector/.test(perFrame), false);
  assert.equal(/getBoundingClientRect/.test(perFrame), false, 'nor force a layout read');
  // and the thumb stick caches its rect for the length of a drag
  assert.ok(inputBinder.includes('let movePadRect = null'), 'the pad rect is cached');
  assert.ok(/movePadRect \|\| \(movePadRect = movePad\.getBoundingClientRect\(\)\)/.test(inputBinder),
    'the cache is read before measuring');
  assert.ok(main.includes('invalidateMovePadRect();'), 'and dropped when the layout changes');
});

test('v1.9.4: every dev logging hook sits inside its query flag', async () => {
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const devProbes = await readFile(new URL('../src/dev/DevProbes.js', import.meta.url), 'utf8');
  assert.equal([...main.matchAll(/fetch\('\/__log'/g)].length, 0, 'main.js delegates dev /__log probes to DevProbes.js');
  const guards = [
    { flag: "String(search).includes('memlog')", label: '?memlog' },
    { flag: "debugFlags?.has?.('layoutaudit')", label: '?layoutaudit' },
    { flag: "debugFlags?.has?.('shots')", label: '?shots' },
  ];
  for (const guard of guards) {
    assert.ok(devProbes.includes(guard.flag), `${guard.label} guard exists in DevProbes.js`);
  }
  const sites = [...devProbes.matchAll(/fetchFn\?\.\('\/__log'/g)].map(m => m.index);
  assert.equal(sites.length, 3, `expected three dev log call sites in DevProbes.js, found ${sites.length}`);
  for (const site of sites) {
    const before = devProbes.slice(0, site);
    const nearest = Math.max(...guards.map(g => before.lastIndexOf(g.flag)));
    assert.ok(nearest > 0 && site - nearest < 3000, `a /__log call at ${site} is not behind a guard`);
  }
});

test('source files do not introduce trailing blank lines at EOF', () => {
  const srcRoot = fileURLToPath(new URL('../src/', import.meta.url));
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}${entry.name}`;
      if (entry.isDirectory()) walk(`${full}/`);
      else if (entry.name.endsWith('.js')) files.push(full);
    }
  };
  walk(srcRoot);
  assert.ok(files.length > 50);
  const offenders = files.filter((f) => readFileSync(f, 'utf8').endsWith('\n\n'));
  assert.deepEqual(offenders, [], `trailing blank line at EOF in: ${offenders.join(', ')}`);
});

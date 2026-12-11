// v1.9.5 — a ratchet on main.js.
//
// main.js is 13% of the codebase and every one of its big functions closes over the
// whole game state, which is why it cannot be split in one afternoon (see
// docs/MAIN-SPLIT-FA.md). What it *can* stop doing is growing: from this version on
// the cap only moves down. A feature that needs 40 more lines in main.js has to win
// them back somewhere else, or move to a module.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = p => readFileSync(root + p, 'utf8');
const CAP = 2520;
const lines = read('src/main.js').split('\n').length;

test(`main.js stays under the ${CAP}-line cap (currently ${lines - 1} code lines)`, () => {
  // The file ends with a newline, so split() yields one empty trailing entry.
  assert.ok(lines - 1 <= CAP, `main.js grew to ${lines - 1} lines; extract instead of adding (docs/MAIN-SPLIT-FA.md)`);
});

test('the extracted modules exist, and main.js imports them', () => {
  assert.ok(read('src/ui/HoldButton.js').includes('export function bindHoldButton'));
  assert.match(read('src/main.js'), /from '\.\/ui\/HoldButton\.js'/);
  assert.ok(read('src/dev/DevProbes.js').includes('export function installMemLogProbe'));
  assert.match(read('src/main.js'), /from '\.\/dev\/DevProbes\.js'/);
  assert.ok(read('src/match/Lifecycle.js').includes('export function createMatchLifecycle'));
  assert.match(read('src/main.js'), /from '\.\/match\/Lifecycle\.js'/);
  assert.ok(read('src/hud/FrameHud.js').includes('export function createRadarUpdater'));
  assert.match(read('src/main.js'), /from '\.\/hud\/FrameHud\.js'/);
  assert.ok(read('src/lan/Glue.js').includes('export function createLanGlue'));
  assert.match(read('src/main.js'), /from '\.\/lan\/Glue\.js'/);
  assert.ok(read('src/match/FrameLoop.js').includes('export function createFrameRunner'));
  assert.match(read('src/main.js'), /from '\.\/match\/FrameLoop\.js'/);
  // The damage model came out of Weapon.js the same way.
  assert.ok(read('src/combat/DamageModel.js').includes('export function shotDamage'));
  assert.match(read('src/player/Weapon.js'), /from '\.\.\/combat\/DamageModel\.js'/);
});

test('the split plan is written down, not remembered', () => {
  const doc = read('docs/MAIN-SPLIT-FA.md');
  assert.match(doc, /۵۳/);            // the number of tests that read main.js as text
  for (const step of ['src/dev/DevProbes.js', 'src/match/Lifecycle.js', 'src/hud/FrameHud.js', 'src/lan/Glue.js']) {
    assert.ok(doc.includes(step), `${step} is in the ordered plan`);
  }
});

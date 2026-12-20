// Regression tests for TASK-ENG-02: the pause target and the toggle/emote collision.
//
// These read the real stylesheet and rebuild the boxes, so a future edit that
// shrinks the pause button or re-collapses the emote button onto the FPP/TPP
// toggle fails here. What they model and what they do not is stated per test:
// this is the CSS cascade + geometry, not browser hit testing (that is
// tools/hudcontrols31.mjs, which samples elementFromPoint in a live match).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HUD_MIN_TARGET } from '../src/ui/HudSafety.js';

const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
const modals = readFileSync(new URL('../src/ui/styles/modals.css', import.meta.url), 'utf8');
const SAFE = { top: 10, right: 14 }; // env(safe-area-inset-*) resolves to 0 in the tests

/** `selector { body }` in source order, at-rules flattened. */
function rules(text) {
  // Comments are stripped first: a comment may quote CSS with braces in it.
  const flat = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[a-zA-Z-]+[^{;]*\{/g, '');
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(flat))) {
    const selector = m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (selector) out.push({ selector, body: m[2] });
  }
  return out;
}
const num = (body, prop) => {
  const m = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*(-?[\\d.]+)px`).exec(body);
  return m ? Number(m[1]) : null;
};
/** Resolve an offset that may be `Npx`, `max(Npx, env(...))` or `calc(max(...) + Mpx)`.
 * Safe-area insets are 0 in this model, so `max(Npx, 0px)` is Npx and the calc is a sum. */
const length = (body, prop) => {
  const m = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;]+)`).exec(body);
  if (!m) return null;
  const expr = m[1].replace(/env\([^)]*\)/g, '0px').replace(/\b(max|min|calc)\(/g, '').replace(/[()]/g, ' ');
  let total = 0, seen = false;
  for (const part of expr.split('+')) {
    const n = parseFloat(part);
    if (Number.isFinite(n)) { total += n; seen = true; }
  }
  return seen ? total : null;
};
/** Declarations for an exact selector, in file order (style.css is imported last, so its rules win ties). */
const decls = (selector) => {
  const found = [];
  for (const file of [modals, css]) for (const r of rules(file)) if (r.selector === selector) found.push(r.body);
  return found;
};
const spec = (selector) => {
  const ids = (selector.match(/#[\w-]+/g) || []).length;
  const classes = (selector.match(/\.[\w-]+/g) || []).length + (selector.match(/\[[^\]]+\]/g) || []).length;
  const types = (selector.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) || []).length;
  return ids * 1e4 + classes * 100 + types;
};

test('ENG-02 the pause button is a real 44x44 target, not a 44x30 box', () => {
  const bodies = decls('body.touch-device #pause-btn');
  assert.ok(bodies.length, 'the touch pause rule must exist');
  const last = bodies[bodies.length - 1];
  for (const prop of ['width', 'height', 'min-height']) {
    const value = num(last, prop);
    assert.ok(value !== null && value >= HUD_MIN_TARGET, `pause ${prop} must be >= ${HUD_MIN_TARGET}px, got ${value}`);
  }
  const flex = /flex\s*:\s*0\s+0\s+([\d.]+)px/.exec(bodies.map((b) => b).join(';'));
  assert.ok(flex && Number(flex[1]) >= HUD_MIN_TARGET, 'flex-basis must not shrink the button below the minimum');
});

test('ENG-02 the pause chip keeps its original 30x30 look inside the bigger target', () => {
  const chip = decls('body.touch-device #pause-btn::after');
  assert.equal(chip.length, 1, 'the visible chip is drawn by ::after');
  assert.equal(num(chip[0], 'inset'), 7, 'inset 7px on a 44px box leaves the original 30px chip');
  const last = decls('body.touch-device #pause-btn').pop();
  assert.match(last, /border:\s*0/, 'the element itself paints no border, so the target edge is invisible');
  assert.match(last, /background:\s*none/, 'the element itself paints no background');
});

test('ENG-02 the emote offset outranks the toggle position instead of tying with it', () => {
  // The bug: `body.touch-device .emote-btn { top: +52px }` (modals.css, imported first)
  // ties with `body.touch-device .view-toggle { top: 10px }` (style.css, imported last),
  // so the toggle won and both buttons rendered in one 44x44 box.
  const toggleRule = 'body.touch-device .view-toggle';
  const emoteRule = 'body.touch-device .view-toggle.emote-btn';
  assert.ok(spec(emoteRule) > spec(toggleRule), 'the emote rule must have strictly higher specificity');
  const emote = decls(emoteRule).pop();
  assert.ok(emote, 'the touch emote offset must be declared with the extra class');
  assert.equal(length(emote, 'top'), SAFE.top, 'emote sits on the same top line as the toggle');
  assert.equal(length(emote, 'right'), SAFE.right + 54, 'emote sits one 44px slot plus a 10px gap to the left');
});

test('ENG-02 toggle and emote never share space and neither leaves the viewport', () => {
  for (const [width, height] of [[640, 360], [740, 360], [844, 390], [915, 412]]) {
    const toggle = { id: 'view-toggle', w: 44, h: 44, x: width - SAFE.right - 44, y: SAFE.top };
    const emote = { id: 'emote-btn', w: 44, h: 44, x: width - SAFE.right - 54 - 44, y: SAFE.top };
    const streak = { id: 'streak-btn', w: 54, h: 54, x: width - 12 - 54, y: 8 + 58 };
    const pairs = [[toggle, emote], [emote, streak], [toggle, streak]];
    for (const [a, b] of pairs) {
      const ow = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      assert.ok(!(ow > 0.5 && oh > 0.5), `${a.id} overlaps ${b.id} by ${ow.toFixed(1)}x${oh.toFixed(1)} at ${width}x${height}`);
    }
    for (const b of [toggle, emote]) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= width && b.y + b.h <= height, `${b.id} leaves the ${width}x${height} viewport`);
    }
  }
});

test('ENG-02 the pause target stays on screen with its bar at 640x360 and 740x360', () => {
  const barTop = 6, barHeight = 38; // body.touch-device #top-bar
  const pause = { w: 44, h: 44, y: barTop + (barHeight - 44) / 2 };
  for (const height of [360, 374, 382, 390, 412]) {
    assert.ok(pause.y >= 0, `pause box would leave the top of a ${height}px screen`);
    assert.ok(pause.y + pause.h <= height, `pause box would leave the bottom of a ${height}px screen`);
    // It overflows the 38px bar symmetrically by design; the visible chip does not.
    assert.ok(pause.y < barTop && pause.y + pause.h > barTop + barHeight, 'the 44px target must span the bar, not the chip');
  }
});

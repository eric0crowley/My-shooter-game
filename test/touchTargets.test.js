// Regression test for TASK-ENG-01 / audit finding ENG-01.
//
// The touch cluster used to be tightened on short phones with
// `transform: scale(.9)` on `body.touch-device .touch-actions`, which scaled the
// hit areas as well: a designed 46 px control measured 41.4 px and the 42 px
// alt-fire 37.8 px at 640×360 and 740×360 — under the 44 px minimum every other
// touch control keeps. These tests read the real stylesheet and rebuild the arc
// geometry, so a future "make it smaller on small screens" edit fails here
// instead of on a phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HUD_MIN_TARGET, auditHudBoxes } from '../src/ui/HudSafety.js';

const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
// The short-screen arc block is the last rule set that positions the cluster, so
// reading every matching declaration top-to-bottom and keeping the last one is
// the same cascade the browser applies (the media block sits at the end of the file).
const ARC_IDS = ['touch-fire', 'touch-aim', 'touch-reload', 'touch-jump', 'touch-grenade',
  'touch-tactical', 'touch-melee', 'touch-ping', 'touch-crouch', 'touch-altfire', 'touch-switch'];
const ANCHOR = { right: 6, bottom: 4 }; // .touch-actions: max(6px, safe-area) / max(4px, safe-area)

/** All `selector { ... }` rules in source order, with media blocks flattened. */
function rules(text) {
  const out = [];
  // Drop at-rule openers so the rules inside a media query are read like top-level
  // rules; their extra closing brace is harmless to the pattern below.
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[a-zA-Z-]+[^{;]*\{/g, '')))) {
    const selector = m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!selector || selector.startsWith('@')) continue;
    out.push({ selector, body: m[2] });
  }
  return out;
}
const px = (body, prop) => {
  const m = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([\\d.]+)px`).exec(body);
  return m ? Number(m[1]) : null;
};
const ALL_RULES = rules(css); // parsed once: the file is ~50 KB and read per assertion otherwise

/** Last declaration wins, matching the file order of the cascade. */
function lastValue(id, prop, fallbackSelector) {
  let value = null;
  for (const rule of ALL_RULES) {
    const sel = rule.selector;
    const hit = sel.split(',').map((s) => s.trim()).some((s) => s === `body.touch-device #${id}`
      || (fallbackSelector && s === fallbackSelector));
    if (!hit) continue;
    const v = px(rule.body, prop);
    if (v !== null) value = v;
  }
  return value;
}
const fallbackFor = (id) => (id === 'touch-fire' ? 'body.touch-device .fire-button' : 'body.touch-device .touch-action');
const sizeOf = (id) => {
  const fallback = fallbackFor(id);
  return { w: lastValue(id, 'width', fallback), h: lastValue(id, 'height', fallback) };
};
const geometry = (id, width, height) => {
  const { w, h } = sizeOf(id);
  const right = lastValue(id, 'right', fallbackFor(id));
  const bottom = lastValue(id, 'bottom', fallbackFor(id));
  assert.ok([w, h, right, bottom].every(Number.isFinite), `${id} geometry must be declared in px`);
  const cx = width - ANCHOR.right - right;
  const cy = height - ANCHOR.bottom - bottom;
  return { id, x: cx - w / 2, y: cy - h / 2, w, h };
};

test('ENG-01 the short-phone cluster is never scaled (scale shrinks real hit areas)', () => {
  const start = css.indexOf('@media (max-height: 380px)');
  assert.ok(start > 0, 'the short-screen media block must still exist');
  let depth = 0, end = start;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) { end = i; break; }
  }
  const block = css.slice(start, end);
  const clusterRules = rules(block).filter((r) => /\.touch-actions/.test(r.selector));
  for (const rule of clusterRules) {
    assert.ok(!/transform\s*:/.test(rule.body), 'no transform on .touch-actions: it scales the buttons');
    assert.ok(!/zoom\s*:/.test(rule.body), 'no zoom on .touch-actions: it scales the buttons');
    assert.ok(!/scale\s*:/.test(rule.body), 'no scale on .touch-actions: it scales the buttons');
  }
});

test('ENG-01 every modelled arc control is at least HUD_MIN_TARGET at 360 px tall', () => {
  for (const [width, height] of [[640, 360], [740, 360]]) {
    for (const id of ARC_IDS) {
      const b = geometry(id, width, height);
      assert.ok(b.w >= HUD_MIN_TARGET && b.h >= HUD_MIN_TARGET,
        `${id} at ${width}x${height} is ${b.w}x${b.h}, under ${HUD_MIN_TARGET}px`);
    }
  }
});

test('ENG-01 the modelled arc boxes stay inside the screen and never self-overlap', () => {
  for (const [width, height] of [[640, 360], [740, 360]]) {
    const boxes = ARC_IDS.map((id) => geometry(id, width, height));
    for (const b of boxes) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= width && b.y + b.h <= height,
        `${b.id} leaves the ${width}x${height} viewport`);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const ow = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      assert.ok(!(ow > 0.5 && oh > 0.5), `${a.id} overlaps ${b.id} by ${ow.toFixed(1)}x${oh.toFixed(1)} at ${width}x${height}`);
    }
  }
});

test('ENG-01 the modelled arc geometry passes the project gate unchanged', () => {
  const boxes = ARC_IDS.map((id) => ({ ...geometry(id, 640, 360), interactive: true }));
  assert.deepEqual(auditHudBoxes(boxes, { width: 640, height: 360, insets: {} }), []);
  // A full pixel under the minimum must still be caught, or the gate is toothless.
  const shrunk = boxes.map((b) => (b.id === 'touch-altfire' ? { ...b, w: HUD_MIN_TARGET - 1, h: HUD_MIN_TARGET - 1 } : b));
  assert.deepEqual(auditHudBoxes(shrunk, { width: 640, height: 360, insets: {} }).map((i) => i.type), ['small-target']);
});

test('ENG-01 the 44 px minimum is a single exported constant', () => {
  assert.equal(HUD_MIN_TARGET, 44);
  const source = readFileSync(new URL('../src/ui/HudSafety.js', import.meta.url), 'utf8');
  assert.match(source, /minTarget = HUD_MIN_TARGET/);
  const layout = readFileSync(new URL('../src/ui/HudLayout.js', import.meta.url), 'utf8');
  assert.match(layout, /this\.isTouch \? HUD_MIN_TARGET : 0/);
});

// v1.9.5 — behaviour tests for the hold-button helper.
//
// Before this module the same logic lived inline in main.js, closed over `running`
// and `applyTouchLook`, so the only way to test it was to boot the whole game. Now
// it takes its dependencies as arguments, which is why these tests can exist.

import test from 'node:test';
import assert from 'node:assert/strict';
import { bindHoldButton } from '../src/ui/HoldButton.js';

function fakeButton() {
  const listeners = new Map();
  const el = {
    captures: [],
    released: [],
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    setPointerCapture(id) { this.captures.push(id); },
    hasPointerCapture(id) { return this.captures.includes(id) && !this.released.includes(id); },
    releasePointerCapture(id) { this.released.push(id); },
    fire(type, event = {}) { for (const fn of listeners.get(type) || []) fn(event); },
  };
  return el;
}

test('pointerdown presses once; a second finger is ignored while held', () => {
  const button = fakeButton();
  let presses = 0, releases = 0;
  bindHoldButton(button, { onPress: () => presses++, onRelease: () => releases++ });
  button.fire('pointerdown', { pointerId: 1, clientX: 10, clientY: 10, preventDefault() {} });
  button.fire('pointerdown', { pointerId: 2, clientX: 60, clientY: 60, preventDefault() {} });
  assert.equal(presses, 1, 'the second pointer must not re-press');
  assert.deepEqual(button.captures, [1], 'the first pointer is captured for dragging');
  button.fire('pointerup', { pointerId: 2 });
  assert.equal(releases, 0, 'someone else lifting a finger does not release the shot');
  button.fire('pointerup', { pointerId: 1 });
  assert.equal(releases, 1);
});

test('pointercancel and lostpointercapture release as well (Android WebView drops both)', () => {
  for (const type of ['pointercancel', 'lostpointercapture']) {
    const button = fakeButton();
    let held = false;
    bindHoldButton(button, { onPress: () => { held = true; }, onRelease: () => { held = false; } });
    button.fire('pointerdown', { pointerId: 7, preventDefault() {} });
    assert.equal(held, true);
    button.fire(type, { pointerId: 7 });
    assert.equal(held, false, `${type} must release the button`);
  }
});

test('nothing presses while the game is not running, and the external reset frees a stuck pointer', () => {
  const button = fakeButton();
  const resets = [];
  let running = false, presses = 0, releases = 0;
  const bound = bindHoldButton(button, {
    onPress: () => presses++, onRelease: () => releases++, isRunning: () => running, resets,
  });
  button.fire('pointerdown', { pointerId: 1, preventDefault() {} });
  assert.equal(presses, 0, 'a paused game ignores touches');

  running = true;
  button.fire('pointerdown', { pointerId: 1, preventDefault() {} });
  assert.equal(presses, 1);
  assert.equal(bound.pressed(), true);
  assert.equal(resets.length, 1, 'the pause path can release every held button');

  running = false;
  resets[0]();                       // e.g. pause / death / focus loss
  assert.equal(releases, 1);
  assert.equal(bound.pressed(), false);
  assert.deepEqual(button.released, [1], 'the pointer is handed back');

  // A pointerup for the already-released pointer must not fire a second release.
  button.fire('pointerup', { pointerId: 1 });
  assert.equal(releases, 1);
});

test('dragToLook only turns the camera while that pointer is down', () => {
  const button = fakeButton();
  const drags = [];
  bindHoldButton(button, {
    onPress() {}, onRelease() {}, dragToLook: true,
    onDrag: (dx, dy) => drags.push([dx, dy]),
  });
  button.fire('pointermove', { pointerId: 1, clientX: 50, clientY: 50 });
  assert.deepEqual(drags, [], 'moving over an unpressed button does nothing');

  button.fire('pointerdown', { pointerId: 1, clientX: 10, clientY: 10, preventDefault() {} });
  button.fire('pointermove', { pointerId: 1, clientX: 14, clientY: 6 });
  button.fire('pointermove', { pointerId: 9, clientX: 80, clientY: 80 });
  button.fire('pointermove', { pointerId: 1, clientX: 20, clientY: 16 });
  assert.deepEqual(drags, [[4, -4], [6, 10]], 'deltas are incremental and only for the held pointer');
});

test('dragToLook off means the camera never moves from the button', () => {
  const button = fakeButton();
  let drags = 0;
  bindHoldButton(button, { onPress() {}, onRelease() {}, onDrag: () => drags++ });
  button.fire('pointerdown', { pointerId: 1, clientX: 10, clientY: 10, preventDefault() {} });
  button.fire('pointermove', { pointerId: 1, clientX: 40, clientY: 40 });
  assert.equal(drags, 0);
});

test('main.js still wires fire and jump through the shared helper', async () => {
  const { readFile } = await import('node:fs/promises');
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const inputSrc = await readFile(new URL('../src/match/InputAndMobileBinder.js', import.meta.url), 'utf8');
  assert.match(main, /import \{ bindHoldButton as bindHoldButtonRaw \} from '\.\/ui\/HoldButton\.js';/);
  assert.equal(/function bindHoldButton\(button, onPress, onRelease[\s\S]{0,400}addEventListener\('pointerdown'/.test(main), false,
    'the pointer plumbing is no longer duplicated in main.js');
  assert.match(inputSrc, /bindHoldButton\(\s*document\.getElementById\('touch-fire'\)/);
  assert.match(inputSrc, /bindHoldButton\(\s*document\.getElementById\('touch-jump'\)/);
});

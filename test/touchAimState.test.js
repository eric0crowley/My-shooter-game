import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Weapon } from '../src/player/Weapon.js';

// Exercise the production touch binding and Gun Game equip function, together
// with Weapon's real tier transition. The DOM and sound/UI observers are fake.
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const inputSrc = readFileSync(new URL('../src/match/InputAndMobileBinder.js', import.meta.url), 'utf8');
function sliceBetween(src, start, end) {
  const a = src.indexOf(start), b = src.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`Production function not found: ${start}`);
  return src.slice(a, b);
}
const binding = sliceBetween(inputSrc, '  function onTap(el, fn) {', "\n  onTap(document.getElementById('touch-reload')").replace(/\bstate\./g, '');
const equip = sliceBetween(main, 'function ggEquip() {', '\n// ---------- v1.3 zone name');
const helperStart = inputSrc.indexOf('  function syncTouchAimButton() {');
const helper = helperStart < 0 ? '' : sliceBetween(inputSrc, '  function syncTouchAimButton() {', '\n  function onTap(el, fn) {');

function fixture() {
  const attrs = { 'aria-pressed': 'false' }, handlers = {};
  const button = {
    getAttribute: key => attrs[key] ?? null,
    setAttribute: (key, value) => { attrs[key] = String(value); },
    addEventListener: (type, cb) => { handlers[type] = cb; },
    tap() { handlers.pointerdown({ currentTarget: button, preventDefault() {}, stopPropagation() {} }); },
  };
  const document = { getElementById: id => id === 'touch-aim' ? button : null };
  const gun = Object.create(Weapon.prototype);
  Object.assign(gun, {
    weapons: [{ id: 'rifle', ammo: 12, mag: 30, cooldown: 1, reloadRemaining: 0, reloading: false, draw: 0 }],
    index: 0, aimHeld: false, triggerDown: false, lockedSlot: null, inspectT: 0,
    setLoadout() {},
  });
  const make = new Function('document', 'weapon', 'gunGame', 'tierLoadout', 'mainMenu', 'updateHud', 'running',
    `let ggLoadoutDirty = false;\n${helper}\n${binding}\n${equip}\nreturn { equip: ggEquip };`);
  const app = make(document, gun, { tier: { slot: 'rifle', model: 'default' } }, () => ({}), { loadout: {} }, () => {}, true);
  return { gun, button, equip: app.equip };
}

test('touch aim toggles from the actual weapon state, not stale aria state', () => {
  const { gun, button } = fixture();
  button.setAttribute('aria-pressed', 'true'); // e.g. another flow reset the weapon
  assert.equal(gun.aimHeld, false);
  button.tap();
  assert.equal(gun.aimHeld, true);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  button.tap();
  assert.equal(gun.aimHeld, false);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
});

test('actual Gun Game equip clears touch aim indicator and next tap aims again', () => {
  const { gun, button, equip } = fixture();
  button.tap();
  assert.equal(gun.aimHeld, true);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  equip();
  assert.equal(gun.aimHeld, false);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  button.tap();
  assert.equal(gun.aimHeld, true);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
});

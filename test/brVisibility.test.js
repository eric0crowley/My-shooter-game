import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { updateMapCompatibility } from '../src/ui/MapMenu.js';
import { MENU_MAPS } from '../src/maps/index.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('Battle Royale is prominently surfaced in Play tab without top spotlight banner, and touch row arrows stay visible', () => {
  assert.doesNotMatch(html, /id="br-quick-btn"/, 'P0 4.2: spotlight banner removed');
  assert.doesNotMatch(html, /class="br-spotlight"/, 'P0 4.2: spotlight wrapper removed');
  const grid = html.slice(html.indexOf('<div class="mode-grid"'), html.indexOf('id="map-label-row"'));
  const brPos = grid.indexOf('id="start-br-btn"');
  const domPos = grid.indexOf('id="start-dom-btn"');
  assert.ok(brPos > 0 && brPos < domPos, 'BR card promoted near front of mode grid');
  assert.match(css, /\.row-arrow\s*\{[^}]*display:\s*block/, 'row scroll arrows visible on touch too');
  assert.match(css, /body\.br-mode\s+#radar\s*\{[^}]*pointer-events:\s*auto/);
  assert.match(main, /radarEl\?\.addEventListener\('click'/);
});

test('updateMapCompatibility highlights BR maps when mode is br', () => {
  const cards = MENU_MAPS.map((m) => {
    const state = { textContent: '' };
    const classes = new Set();
    return {
      dataset: { map: m.id },
      getAttribute: (k) => (k === 'aria-pressed' ? (m.id === 'qayen' ? 'true' : 'false') : null),
      querySelector: (sel) => (sel === '.map-state' ? state : null),
      classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
      _state: state,
      _classes: classes,
    };
  });
  const container = { querySelectorAll: () => cards };
  updateMapCompatibility(container, MENU_MAPS, 'br', 'fa');
  const qayen = cards.find((c) => c.dataset.map === 'qayen');
  const other = cards.find((c) => c.dataset.map === 'lenj') || cards.find((c) => !MENU_MAPS.find((m) => m.id === c.dataset.map)?.br);
  assert.ok(qayen._classes.has('map-br-featured'));
  assert.match(qayen._state.textContent, /بتل رویال/);
  assert.equal(other._classes.has('map-br-featured'), false);
});

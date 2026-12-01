import test from 'node:test';
import assert from 'node:assert/strict';
import { mapSupportsMode } from '../src/maps/MapCompatibility.js';
import { updateMapCompatibility } from '../src/ui/MapMenu.js';
import { MAPS, MENU_MAPS } from '../src/maps/index.js';

const mkCard = (map, selected) => {
  const classes = new Set(); const state = { textContent: '' };
  return { dataset: { map: map.id }, state, classes,
    getAttribute: key => key === 'aria-pressed' ? String(selected) : null,
    querySelector: selector => selector === '.map-state' ? state : null,
    classList: { toggle: (key, on) => on ? classes.add(key) : classes.delete(key) },
  };
};

test('S&D eligibility tracks authored map metadata; other modes retain all menu maps', () => {
  for (const map of MENU_MAPS) {
    assert.equal(mapSupportsMode('snd', map), map.snd === true, map.id);
    for (const mode of ['training', 'tdm', 'gungame', 'zombie', 'dom', 'hp']) assert.equal(mapSupportsMode(mode, map), true, `${mode}/${map.id}`);
  }
  assert.equal(mapSupportsMode('snd', undefined), false);
  assert.equal(mapSupportsMode('tdm', undefined), false);
  assert.deepEqual(MAPS.filter(m => m.snd).map(m => m.id), ['bazaar','persepolis','metro','lenj','outpost']);
});

test('picker reflects incompatible and supported maps, mode switches and English without altering selection', () => {
  const cards = MENU_MAPS.map(m => mkCard(m, m.id === 'range'));
  const container = { querySelectorAll: () => cards };
  updateMapCompatibility(container, MENU_MAPS, 'snd', 'fa');
  const range = cards.find(c => c.dataset.map === 'range'); const bazaar = cards.find(c => c.dataset.map === 'bazaar');
  assert.match(range.state.textContent, /انتخاب‌شده.*بدون سایت بمب/);
  assert.match(bazaar.state.textContent, /دارای سایت بمب/);
  assert.equal(range.classes.has('map-unsupported'), true); assert.equal(bazaar.classes.has('map-unsupported'), false);
  assert.equal(range.getAttribute('aria-pressed'), 'true'); assert.equal(bazaar.getAttribute('aria-pressed'), 'false');
  updateMapCompatibility(container, MENU_MAPS, 'snd', 'en');
  assert.equal(range.state.textContent, 'Selected · no bomb sites'); assert.equal(bazaar.state.textContent, 'Bomb sites');
  updateMapCompatibility(container, MENU_MAPS, 'tdm', 'en');
  assert.equal(range.state.textContent, 'Selected ✓'); assert.equal(bazaar.state.textContent, 'Select map');
  assert.equal(range.classes.has('map-unsupported'), false); assert.equal(range.classes.has('map-snd'), false);
  assert.doesNotThrow(() => updateMapCompatibility(null, MENU_MAPS, 'snd'));
});

test('selected map alignment works within the row and ignores unlaid-out menus', async () => {
  const { alignSelectedMap } = await import('../src/ui/MapMenu.js');
  const grid = { clientWidth: 400, scrollLeft: 0, getBoundingClientRect: () => ({left: 100}), querySelector: () => ({ getBoundingClientRect: () => ({left: -1100}) }) };
  assert.equal(alignSelectedMap(grid), true); assert.equal(grid.scrollLeft, -1200);
  grid.clientWidth = 0; assert.equal(alignSelectedMap(grid), false); assert.equal(grid.scrollLeft, -1200);
  assert.equal(alignSelectedMap(null), false);
});

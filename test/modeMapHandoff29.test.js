import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compatibleMapsForMode, mapSupportsMode } from '../src/maps/MapCompatibility.js';
import { MAPS, MENU_MAPS } from '../src/maps/index.js';

const app = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const launch = app.slice(app.indexOf('function launchMode('), app.indexOf('function launchMode(') + 1200);

test('C29 picking a mode the current map cannot host moves the map, not the player', () => {
  const range = MAPS.find(m => m.id === 'range');
  assert.equal(mapSupportsMode('snd', range), false);
  const fallback = compatibleMapsForMode('snd', MENU_MAPS)[0];
  assert.ok(fallback && fallback.snd === true, 'a bomb-site map exists to switch to');
  assert.match(launch, /compatibleMapsForMode\(mode, MENU_MAPS\)\[0\]/, 'launchMode picks the first compatible map');
  assert.match(launch, /saveMapId\(fallback\.id, mapStorage\)/, 'and remembers the switch');
  assert.match(launch, /showIncompatibleMapError\(mode\)/, 'the error survives for modes with no host map');
});

test('C29 battle royale and S&D never point at a map that cannot host them', () => {
  for (const mode of ['snd', 'br']) {
    const picks = compatibleMapsForMode(mode, MENU_MAPS);
    assert.ok(picks.length > 0, `${mode} has at least one map`);
    assert.ok(picks.every(m => mapSupportsMode(mode, m)), `${mode} picks only compatible maps`);
  }
});

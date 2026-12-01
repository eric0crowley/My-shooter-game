import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutDevOverrides } from '../src/core/DevOverrides.js';

test('dev URL overrides (?lang, ?colorblind) are never saved, but a real Settings choice is', () => {
  const overrides = { lang: { dev: 'en', stored: 'fa' }, colorblind: { dev: 'deutan', stored: 'off' } };
  const prefs = { lang: 'en', colorblind: 'deutan', fov: 80 };
  assert.deepEqual(withoutDevOverrides(prefs, overrides), { lang: 'fa', colorblind: 'off', fov: 80 });
  assert.equal(prefs.lang, 'en', 'the page keeps the dev value');
  prefs.colorblind = 'tritan'; // the player changes it in Settings
  assert.deepEqual(withoutDevOverrides(prefs, overrides), { lang: 'fa', colorblind: 'tritan', fov: 80 });
  assert.equal(overrides.colorblind, undefined, 'override dropped after a real choice');
  prefs.colorblind = 'deutan'; // …and picking the old dev value later is a real choice too
  assert.equal(withoutDevOverrides(prefs, overrides).colorblind, 'deutan');
});

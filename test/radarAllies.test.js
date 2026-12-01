import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('radar: main frame never appends the living allied bot list twice', () => {
  const s = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const frame = s.slice(s.indexOf('if (preferences.showRadar) radar.update('));
  const allies = frame.slice(frame.indexOf('allies:'), frame.indexOf('grenades:'));
  assert.ok((allies.match(/enemyMgr\.enemies\.filter/g) || []).length <= 1, 'same allied bots appended twice');
});

import { radarAllies } from '../src/ui/RadarActors.js';
const bot = (team = 'ally', alive = true) => ({ team, alive, group: { position: { x: 1, z: 2 } } });
test('radar: three living allied bots produce three markers, never six', () => {
  const bots = [bot(), bot(), bot(), bot('enemy'), bot('ally', false)];
  assert.equal(radarAllies([], bots, true).length, 3);
});
test('radar: remote teammates appear once and dead players are excluded', () => {
  const remotes = new Map([['a', { alive: true, x: 5, z: 6 }], ['b', { alive: false, x: 7, z: 8 }]]);
  assert.deepEqual(radarAllies(remotes.values(), [bot()], true), [{ x: 5, z: 6 }, { x: 1, z: 2 }]);
});
test('radar: bots do not leak into non-team modes, but LAN teammates remain', () => {
  assert.deepEqual(radarAllies([{ alive: true, x: 2, z: 3 }], [bot()], false), [{ x: 2, z: 3 }]);
});
test('radar: colocated actors remain separate and input collections are not modified', () => {
  const bots = [bot(), bot()], original = JSON.stringify(bots);
  assert.equal(radarAllies([], bots, true).length, 2);
  assert.equal(JSON.stringify(bots), original);
});

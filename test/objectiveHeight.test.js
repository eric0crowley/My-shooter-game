import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TeamDirector } from '../src/ai/TeamBots.js';
import { TeamMatchState } from '../src/modes/TeamModes.js';
import { SITES as METRO_SITES, CONC_Y } from '../src/maps/MetroLayout.js';
import { DECK_Y } from '../src/maps/LenjLayout.js';

const playerAt = (feetY, eye = 1.7) => ({ alive: true, camera: { position: new THREE.Vector3(0, feetY + eye, 0) }, eyeNow: () => eye });
function presence(state, player, bots = []) {
  return TeamDirector.prototype.presence.call({ state, bots }, player);
}
for (const mode of ['dom', 'hp']) {
  for (const height of [CONC_Y, DECK_Y]) {
    test(`C03 ${mode} at ${height}m: same XZ on another floor never counts`, () => {
      const flag = { name: 'A', x: 0, y: height, z: 0, r: 3.6 };
      const state = new TeamMatchState(mode, [flag]);
      if (mode === 'hp') state.setHillSpots([flag]);
      const name = state.flags[0].name;
      const bots = [{ alive: true, team: 'enemy', group: { position: new THREE.Vector3(0, 0, 0) } }];
      assert.equal(state.flags[0].y, height, 'reset preserves the objective height');
      assert.deepEqual(presence(state, playerAt(0), bots)[name], { ally: 0, enemy: 0 });
      bots[0].group.position.y = height;
      assert.deepEqual(presence(state, playerAt(height), bots)[name], { ally: 1, enemy: 1 });
    });
  }
  test(`C03 ${mode}: crouched and sliding players use their actual eye offset`, () => {
    const flag = { name: 'A', x: 0, y: 2.5, z: 0, r: 3.6 };
    const state = new TeamMatchState(mode, [flag]);
    if (mode === 'hp') state.setHillSpots([flag]);
    for (const eye of [1.7, 1.12, .8]) assert.equal(presence(state, playerAt(2.5, eye))[state.flags[0].name].ally, 1);
  });
}
test('C03 flagAt applies the same height gate used for capture rewards', () => {
  const state = new TeamMatchState('dom', [{ name: 'A', x: 0, y: 3.5, z: 0, r: 3 }]);
  assert.equal(state.flagAt(0, 0, 0), null);
  assert.equal(state.flagAt(0, 0, 3.5)?.name, 'A');
  assert.equal(state.flagAt(10, 0, 3.5), null);
});
test('C03 ground-level compatibility, dead actors and radius are preserved', () => {
  const state = new TeamMatchState('dom', [{ name: 'A', x: 0, z: 0, r: 3 }]);
  const p = playerAt(0), bots = [{ alive: false, team: 'enemy', group: { position: new THREE.Vector3() } }];
  assert.deepEqual(presence(state, p, bots).A, { ally: 1, enemy: 0 });
  p.alive = false; assert.equal(presence(state, p).A.ally, 0);
  p.alive = true; p.camera.position.x = 4; assert.equal(presence(state, p).A.ally, 0);
});
test('C03 jumping far above the point is not standing on its floor', () => {
  const state = new TeamMatchState('dom', [{ name: 'A', x: 0, y: 0, z: 0, r: 3 }]);
  assert.equal(presence(state, playerAt(1.5)).A.ally, 0);
});

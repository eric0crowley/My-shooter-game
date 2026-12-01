import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SearchDestroyState, SND } from '../src/modes/SearchDestroy.js';
import { SndDirector } from '../src/ai/SndBots.js';
import { SITES as METRO_SITES, PLAT_Y, CONC_Y } from '../src/maps/MetroLayout.js';
import { DECK_Y } from '../src/maps/LenjLayout.js';
import { playerFeetPosition } from '../src/modes/ObjectiveSpace.js';

function live(sites = { A: { name: 'A', x: 0, z: 0, y: 3.5, r: 3 } }) {
  const s = new SearchDestroyState(sites); s.phase = 'live'; s.giveBomb('player'); return s;
}
for (const y of [CONC_Y, DECK_Y]) {
  test(`C04 plant at ${y}m: cannot plant from another floor; planted Y survives`, () => {
    const s = live({ A: { name: 'A', x: 0, z: 0, y, r: 3 } });
    assert.equal(s.canPlant('player', { x: 0, y: 0, z: 0 }), false);
    assert.equal(s.plantTick('player', 4, { x: 0, y: 0, z: 0 }), null);
    assert.equal(s.canPlant('player', { x: 0, y, z: 0 }), true);
    assert.equal(s.plantTick('player', SND.plantTime, { x: 0, y, z: 0 })?.done, true);
    assert.deepEqual(s.bomb.pos, { x: 0, y, z: 0 });
  });
  test(`C04 dropped bomb at ${y}m: Y survives death/pickup/replant`, () => {
    const s = live({ A: { name: 'A', x: 0, z: 0, y, r: 3 } });
    s.actorDied('player', { x: 0, y, z: 0 });
    assert.equal(s.bomb.pos.y, y);
    assert.equal(s.tryPickup(2, { x: 0, y: 0, z: 0 }), false);
    assert.equal(s.tryPickup(2, { x: 0, y, z: 0 }), true);
    assert.equal(s.plantTick(2, SND.plantTime, { x: 0, y, z: 0 }).done, true);
    assert.equal(s.bomb.pos.y, y);
  });
  test(`C04 bomb at ${y}m: no defuse through the floor, valid same-level defuse`, () => {
    const s = live(); s.phase = 'planted'; s.bomb = { state: 'planted', pos: { x: 0, y, z: 0 }, site: 'A', fuse: 30 };
    assert.equal(s.canDefuse({ x: 0, y: 0, z: 0 }), false);
    assert.equal(s.defuseTick(4, .5, { x: 0, y: 0, z: 0 }), null);
    assert.equal(s.canDefuse({ x: 0, y, z: 0 }), true);
    assert.equal(s.defuseTick(4, SND.defuseTime, { x: 0, y, z: 0 }).done, true);
  });
}
test('C04 leaving the bomb floor resets ongoing plant and defuse', () => {
  const s = live(); s.plantTick('player', 1, { x: 0, y: 3.5, z: 0 });
  s.plantTick('player', .1, { x: 0, y: 0, z: 0 }); assert.equal(s.plant.t, 0);
  s.plantTick('player', 3, { x: 0, y: 3.5, z: 0 });
  s.defuseTick(3, 1, { x: 0, y: 3.5, z: 0 });
  s.defuseTick(3, .1, { x: 0, y: 0, z: 0 }); assert.equal(s.defuse.t, 0);
});
test('C04 Metro sites declare their real platform and concourse levels', () => {
  assert.equal(METRO_SITES.A.y, PLAT_Y); assert.equal(METRO_SITES.B.y, CONC_Y);
  const s = live(METRO_SITES);
  for (const [key, y] of [['A', PLAT_Y], ['B', CONC_Y]]) {
    const site = METRO_SITES[key];
    assert.equal(s.canPlant('player', { x: site.x, y, z: site.z }), true);
    assert.equal(s.canPlant('player', { x: site.x, y: y + 3, z: site.z }), false);
  }
});
test('C04 bomb rendering uses stored Y, not whichever floor is highest at that XZ', () => {
  const dir = Object.create(SndDirector.prototype);
  dir.bombMesh = new THREE.Group(); dir.m = { colliders: [{ minX: -2, maxX: 2, minZ: -2, maxZ: 2, minY: 2, maxY: 2.5, floor: true }] };
  for (const state of ['dropped', 'planted']) for (const y of [0, 2.5, 3.5]) {
    dir.state = { bomb: { state, pos: { x: 0, y, z: 0 } } }; dir.syncBombMesh();
    assert.equal(dir.bombMesh.position.y, y);
  }
});
test('C04 standing/crouching/sliding camera inputs convert to the same physical feet', () => {
  for (const eye of [1.7, 1.12, .8]) {
    const p = { camera: { position: { x: 0, y: 3.5 + eye, z: 0 } }, eyeNow: () => eye };
    const pos = playerFeetPosition(p); assert.ok(Math.abs(pos.y - 3.5) < 1e-9);
    assert.equal(live().canPlant('player', pos), true);
  }
});
test('C04 legacy ground-level positions still work, but pickup radius is respected', () => {
  const s = live({ A: { name: 'A', x: 0, z: 0, r: 3 } });
  s.actorDied('player', { x: 0, z: 0 });
  assert.equal(s.tryPickup(2, { x: 9, z: 0 }), false);
  assert.equal(s.tryPickup(2, { x: .5, z: 0 }), true);
  assert.equal(s.plantTick(2, 3, { x: 0, z: 0 }).done, true);
  assert.equal(s.canDefuse({ x: 0, z: 0 }), true);
});

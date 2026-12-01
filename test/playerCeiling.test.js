import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Player } from '../src/player/Player.js';

const roof = (y = 2.4) => ({ minX: -5, maxX: 5, minZ: -5, maxZ: 5, minY: y, maxY: y + .3 });
function player(colliders) {
  const camera = new THREE.PerspectiveCamera();
  const p = new Player(camera, colliders, new THREE.Vector3()); p.reset(new THREE.Vector3(0, 1.7, 0));
  return p;
}
for (const fps of [30, 60, 120]) {
  test(`C05 jumping into a ceiling stops the head, not XZ ejection (${fps} FPS)`, () => {
    const p = player([roof()]); let highest = 0;
    for (let i = 0; i < fps * 2; i++) {
      p.update(1/fps, { jump: i === 0 }, 30);
      highest = Math.max(highest, p.camera.position.y);
      assert.ok(p.camera.position.y + .15 <= 2.4 + 1e-8, `head crossed ceiling: ${p.camera.position.y}`);
      assert.ok(Math.abs(p.camera.position.x) < .001 && Math.abs(p.camera.position.z) < .001, 'ceiling must not eject player sideways');
    }
    assert.ok(highest > 1.9); assert.ok(Math.abs(p.camera.position.y - 1.7) < 1e-6); assert.equal(p.onGround, true);
  });
}
test('C05 a slow rising step cannot tunnel through a thin slab', () => {
  const p = player([roof(2)]); p.update(.05, { jump: true }, 30);
  assert.ok(p.camera.position.y + .15 <= 2 + 1e-8);
  assert.equal(p.vel.y, 0);
});
test('C05 crouch release stays low under a roof and stands after leaving', () => {
  const p = player([roof(1.45)]);
  p.crouchBlend = 1; p.camera.position.y = p.crouchHeight;
  for (let i = 0; i < 120; i++) p.update(1/60, {}, 30);
  assert.ok(p.camera.position.y + .15 <= 1.45 + 1e-8);
  assert.ok(p.crouchBlend > .5);
  assert.ok(Math.abs(p.camera.position.x) < 1e-8 && Math.abs(p.camera.position.z) < 1e-8);
  p.colliders = [];
  for (let i = 0; i < 120; i++) p.update(1/60, {}, 30);
  assert.ok(Math.abs(p.camera.position.y - p.eyeHeight) < 1e-6);
  assert.ok(p.crouchBlend < .001);
});
test('C05 slide expiry cannot force the player upright into a low beam', () => {
  const p = player([roof(1.15)]);
  p.crouchBlend = 1; p.slideBlend = 1; p.slideTime = .01; p.camera.position.y = p.eyeNow();
  for (let i = 0; i < 60; i++) p.update(1/60, {}, 30);
  assert.ok(p.camera.position.y + .15 <= 1.15 + 1e-8);
  assert.ok(Math.abs(p.camera.position.x) < 1e-8 && Math.abs(p.camera.position.z) < 1e-8);
});
test('C05 nearby but non-overlapping roof never suppresses a clear jump', () => {
  const p = player([{ ...roof(), minX: 2, maxX: 5 }]); let highest = 0;
  for (let i = 0; i < 120; i++) { p.update(1/120, { jump: i === 0 }, 30); highest = Math.max(highest, p.camera.position.y); }
  assert.ok(highest > 3);
});
test('C05 standing on a raised floor is not mistaken for hitting its underside', () => {
  const p = player([{ ...roof(), minY: 0, maxY: 1, floor: true }]);
  p.reset(new THREE.Vector3(0, 2.7, 0));
  for (let i = 0; i < 120; i++) p.update(1/60, {}, 30);
  assert.ok(Math.abs(p.camera.position.y - 2.7) < 1e-8); assert.equal(p.onGround, true);
});

test('C05 crouch transitions keep feet on the floor instead of lifting/falling', () => {
  const p = player([]);
  for (let i = 0; i < 120; i++) {
    p.update(1/60, { crouch: i < 60 }, 30);
    assert.ok(Math.abs(p.camera.position.y - p.eyeNow()) < 1e-8);
    assert.equal(p.onGround, true);
  }
});
test('C05 a crouched player can move under low overhead cover without sideways ejection', () => {
  const p = player([roof(1.45)]); p.crouchBlend = 1; p.camera.position.y = p.eyeNow();
  p.update(1/60, { crouch: true, forward: true }, 30);
  assert.ok(p.camera.position.z < 0 && p.camera.position.z > -.2);
  assert.ok(Math.abs(p.camera.position.x) < 1e-8);
});
test('C05 a step with insufficient headroom cannot lift the player through its roof', () => {
  const p = player([{ minX: -2, maxX: 2, minZ: -4, maxZ: -.51, minY: 0, maxY: .5, floor: true }, roof(2.05)]);
  for (let i = 0; i < 60; i++) {
    p.update(1/60, { forward: true }, 30);
    assert.ok(p.camera.position.y + .15 <= 2.05 + 1e-8);
  }
  assert.ok(p.camera.position.z >= -.51);
});
test('C05 respawn clears the old slide stance and its blocked-standing state', () => {
  const p = player([]); p.slideBlend = 1; p.standBlocked = true;
  p.reset(new THREE.Vector3(0, 1.7, 0));
  assert.equal(p.eyeNow(), p.eyeHeight); assert.equal(p.standBlocked, false);
});

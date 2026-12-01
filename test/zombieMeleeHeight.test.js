import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Enemy } from '../src/ai/EnemyManager.js';
import { Player } from '../src/player/Player.js';

function swing({ botFeet=0, playerFeet=0, crouch=0, slide=0, playerZ=1, colliders=[] } = {}) {
  const m = { useRealZombies:false, useStylizedZombies:false, onZombieDodged() {} };
  const z = new Enemy(new THREE.Scene(), new THREE.Vector3(), m, 'zombie');
  z.floorY = botFeet; z.group.position.y = botFeet; z.windup = .01;
  const cam = new THREE.PerspectiveCamera(); const p = new Player(cam, [], new THREE.Vector3());
  p.crouchBlend = crouch; p.slideBlend = slide; cam.position.set(0, playerFeet + p.eyeNow(), playerZ);
  z.update(.02, p, colliders, 50);
  return 100 - p.health;
}
for (const [label, crouch, slide] of [['standing',0,0], ['crouching',1,0], ['sliding',1,1]]) {
  test(`zombie melee compares actual feet height while target is ${label}`, () => {
    assert.ok(swing({botFeet:1,playerFeet:0,crouch,slide}) > 0, 'within vertical reach');
    assert.equal(swing({botFeet:0,playerFeet:1.5,crouch,slide}), 0, 'outside vertical reach');
  });
}
test('zombie melee still respects horizontal reach and cover', () => {
  assert.equal(swing({playerZ:5}),0);
  const box={minX:-1,maxX:1,minY:0,maxY:3,minZ:.4,maxZ:.6};
  assert.equal(swing({colliders:[box]}),0);
});

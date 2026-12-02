// v1.9.6 — the jump buffer's mirror: coyote time.
//
// The buffer lets a press land early; coyote time lets it land late. Walking off the last
// centimetre of a platform used to eat the jump entirely, which on a phone (where the thumb
// presses a round button, not a keyboard) reads as "the game dropped my input". Now the jump
// stays available for 100 ms after the feet leave the ground — and only 100 ms, so there is
// no double jump.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Player } from '../src/player/Player.js';

function ledgePlayer() {
  const camera = new THREE.PerspectiveCamera(70, 1, .1, 100);
  // A 4 x 4 platform with its top at y = 3; past its edge the ground drops to y = 0.
  const colliders = [{ minX: -2, maxX: 2, minZ: -2, maxZ: 2, minY: 0, maxY: 3, floor: true }];
  const p = new Player(camera, colliders, new THREE.Vector3(0, 3, 0));
  p.reset(new THREE.Vector3(0, 3, 0), 0);
  return p;
}

const idle = { forward: false, back: false, left: false, right: false, jump: false, crouch: false, sprint: false };
const walk = { ...idle, moveY: 1, sprint: true };
const press = { ...idle, jump: true };
const STEP = 1 / 60;

function walkOff(p) {
  for (let i = 0; i < 600; i++) {
    p.update(STEP, walk, 60);
    if (!p.onGround) return i;
  }
  throw new Error('the player never left the platform');
}

test('walking off a ledge keeps the jump for 100 ms', () => {
  const p = ledgePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  walkOff(p);
  assert.ok(p.coyote > 0, 'the window opened when the feet left the ground');
  p.update(STEP, press, 60);               // press one frame after the edge
  assert.equal(jumps, 1, 'the late press still jumps');
  assert.ok(p.vel.y > 0, 'and it is a real jump, not a nudge');
});

test('the window is short: a press two tenths of a second later does nothing', () => {
  const p = ledgePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  walkOff(p);
  for (let i = 0; i < 12; i++) p.update(STEP, idle, 60);   // 200 ms of falling
  assert.equal(p.coyote, 0);
  p.update(STEP, press, 60);
  assert.equal(jumps, 0, 'no jump after the window closed');
  assert.ok(p.vel.y < 0, 'still falling');
});

test('coyote time is not a second jump', () => {
  const p = ledgePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  for (let i = 0; i < 8; i++) p.update(STEP, idle, 60);
  p.update(STEP, press, 60);               // normal jump from the ground
  assert.equal(jumps, 1);
  for (let i = 0; i < 6; i++) p.update(STEP, idle, 60);
  p.update(STEP, press, 60);               // a second press in mid-air
  p.update(STEP, idle, 60);
  p.update(STEP, press, 60);               // and a third
  assert.equal(jumps, 1, 'air presses must not stack into extra jumps');
});

test('landing refreshes the window so the next edge has a jump again', () => {
  const p = ledgePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  walkOff(p);
  for (let i = 0; i < 400 && !p.onGround; i++) p.update(STEP, idle, 60);   // fall to the floor below
  p.reset(new THREE.Vector3(0, 3, 0), 0);
  assert.equal(p.coyote, 0, 'a respawn starts with no stale window');
  p.update(STEP, idle, 60);
  assert.equal(p.coyote, p.coyoteTime, 'standing on the platform re-arms it');
});

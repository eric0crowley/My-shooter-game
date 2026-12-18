// v1.9.6 — jump is a press, not a held button (1.9.1 audit item 6).
//
// `input.jump` is a level flag: the touch button stays true for as long as a thumb is
// down, and the keyboard's Space too. The old check (`input.jump && onGround`) therefore
// re-fired on every touchdown — holding the button bunny-hopped across the whole map, which
// on a phone is usually a stuck button rather than a movement tech. Now a press is latched
// for 120 ms and spent on the first grounded frame, so tapping just before landing still
// jumps and holding does not.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Player } from '../src/player/Player.js';

function makePlayer() {
  const camera = new THREE.PerspectiveCamera(70, 1, .1, 100);
  const colliders = [{ min: new THREE.Vector3(-50, -2, -50), max: new THREE.Vector3(50, 0, 50), floor: true }];
  const p = new Player(camera, colliders, new THREE.Vector3(0, 0, 0));
  p.reset(new THREE.Vector3(0, 0, 0), 0);
  return p;
}

const idle = { forward: false, back: false, left: false, right: false, jump: false, crouch: false, sprint: false };
const jumpOn = { ...idle, jump: true };

function run(p, input, seconds, extra) {
  const step = 1 / 60;
  for (let t = 0; t < seconds; t += step) p.update(step, extra || input, 60);
}

test('holding jump jumps once, not every landing', () => {
  const p = makePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  run(p, jumpOn, 4);                       // four seconds of a stuck button
  assert.equal(jumps, 1, `the button was held for 4 s and fired ${jumps} jumps`);
  assert.ok(p.onGround, 'the player is standing again');
});

test('release and press again jumps again', () => {
  const p = makePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  run(p, jumpOn, .1); run(p, idle, 1.5);
  assert.equal(jumps, 1);
  run(p, jumpOn, .1);
  assert.equal(jumps, 2, 'a fresh press is a fresh jump');
});

test('a press a few frames before landing still jumps (120 ms buffer)', () => {
  const p = makePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  run(p, jumpOn, .05);                     // first jump
  const step = 1 / 60;
  let frames = 0;
  while (!(p.vel.y < 0 && p.camera.position.y < p.floorY + p.eyeHeight + .45) && frames++ < 400) p.update(step, idle, 60);
  assert.ok(frames < 400, 'found the approach to the ground');
  p.update(step, jumpOn, 60);              // press in the air, ~0.1 s before touchdown
  p.update(step, idle, 60);                // let go immediately
  for (let i = 0; i < 20; i++) p.update(step, idle, 60);
  assert.equal(jumps, 2, 'the latched press was spent on landing');
});

test('a press long before landing is dropped, not queued forever', () => {
  const p = makePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  run(p, jumpOn, .05);
  const step = 1 / 60;
  p.update(step, jumpOn, 60);              // press right after take-off ≈ 0.7 s before landing
  for (let i = 0; i < 120; i++) p.update(step, idle, 60);
  assert.equal(jumps, 1, 'a press that expired must not fire on touchdown');
  assert.ok(p.onGround);
});

test('a jump blocked by a ceiling is not retried while the button stays down', () => {
  const camera = new THREE.PerspectiveCamera(70, 1, .1, 100);
  const colliders = [
    { min: new THREE.Vector3(-50, -2, -50), max: new THREE.Vector3(50, 0, 50), floor: true },
    { min: new THREE.Vector3(-50, 2.05, -50), max: new THREE.Vector3(50, 3, 50) }, // low roof
  ];
  const p = new Player(camera, colliders, new THREE.Vector3(0, 0, 0));
  p.reset(new THREE.Vector3(0, 0, 0), 0);
  let jumps = 0;
  p.onJump = () => jumps++;
  run(p, jumpOn, 3);
  assert.equal(jumps, 1, 'one press, one jump, even under a roof');
});

test('reset clears the latch so a held button does not carry into a respawn', () => {
  const p = makePlayer();
  run(p, jumpOn, .05);                     // press and keep holding
  p.reset(new THREE.Vector3(0, 0, 0), 0);
  assert.equal(p.jumpBuffer, 0);
  assert.equal(p.prevJumpHeld, false);
  let jumps = 0;
  p.onJump = () => jumps++;
  run(p, jumpOn, .5);
  assert.equal(jumps, 1, 'the still-held button counts as a new press after the respawn');
});

test('jump tap released before the simulation tick still jumps once', () => {
  const p = makePlayer();
  let jumps = 0;
  p.onJump = () => jumps++;
  run(p, idle, .2);
  p.update(.05, { ...idle, jumpPressed: true }, 60);
  assert.equal(jumps, 1);
  run(p, idle, 2);
  assert.equal(jumps, 1);
});

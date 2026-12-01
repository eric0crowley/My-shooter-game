import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { tppCameraOffset, aimDirectionFromCamera, ViewModeController, cameraBasis, chooseBodyClip, TPP } from '../src/player/ThirdPerson.js';
import { normalizeLayout, HUD_ELEMENTS } from '../src/ui/HudLayout.js';

const eye = new THREE.Vector3(0, 1.7, 0);

test('v0.9 TPP: camera sits behind the right shoulder in open space', () => {
  const { offset, distance } = tppCameraOffset(eye, 0, 0, []);
  assert.equal(distance, 1);
  assert.ok(offset.z > 2 && offset.z < 2.6, 'behind (camera looks down -Z): ' + offset.z);
  assert.ok(offset.x > .4, 'right shoulder: ' + offset.x);
  assert.ok(offset.y > 0, 'slightly above the eye');
  // yaw 90° (looking down -X): behind = +X, right = -Z
  const o2 = tppCameraOffset(eye, Math.PI / 2, 0, []).offset;
  assert.ok(o2.x > 2 && o2.z < -.4, o2.toArray().join());
});

test('v0.9 TPP: a wall behind the player pulls the camera in, never through it', () => {
  const wall = { minX: -5, maxX: 5, minZ: 1, maxZ: 1.5, minY: 0, maxY: 4 };
  const { offset, distance } = tppCameraOffset(eye, 0, 0, [wall]);
  assert.ok(distance < 1);
  assert.ok(eye.z + offset.z < wall.minZ, 'camera stays in front of the wall: ' + (eye.z + offset.z));
  // looking steeply down: camera never goes under the floor
  const down = tppCameraOffset(eye, 0, 1.2, []).offset;
  assert.ok(eye.y + down.y >= TPP.minFloor - 1e-9);
});

test('v0.9 TPP: bullets from the eye converge on what the shoulder camera aims at', () => {
  const target = { minX: -5, maxX: 5, minZ: -20.5, maxZ: -19.5, minY: 0, maxY: 3 };
  const { offset } = tppCameraOffset(eye, 0, 0, []);
  const cam = eye.clone().add(offset);
  const dir = new THREE.Vector3(0, 0, -1);
  const aim = aimDirectionFromCamera(eye, cam, dir, { colliders: [target], range: 200 });
  // where the camera ray hits:
  const camHit = cam.clone().addScaledVector(dir, cam.z - (-19.5));
  // where the eye ray (bent) crosses z = -19.5:
  const t = (-19.5 - eye.z) / aim.z;
  const eyeHit = eye.clone().addScaledVector(aim, t);
  assert.ok(eyeHit.distanceTo(camHit) < .02, 'converged within 2 cm: ' + eyeHit.distanceTo(camHit));
  // an enemy closer than the wall wins
  const aim2 = aimDirectionFromCamera(eye, cam, dir, { colliders: [target], range: 200, hitDistance: 8 });
  assert.ok(Math.abs(aim2.x) > Math.abs(aim.x), 'closer target = sharper convergence');
  // FPP-like (camera at the eye): direction unchanged
  const same = aimDirectionFromCamera(eye, eye.clone(), dir, { colliders: [target] });
  assert.ok(same.distanceTo(dir) < 1e-6);
});

test('v0.9 TPP: ADS drops to first person, death and FPP have no offset', () => {
  const v = new ViewModeController('tpp');
  const step = (aim, n = 60) => { let o; for (let i = 0; i < n; i++) o = v.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders: [], aim }); return o; };
  assert.ok(step(0).length() > 2);
  assert.equal(v.thirdPerson, true);
  assert.ok(step(1).length() < .01, 'ADS → first person');
  assert.equal(v.thirdPerson, false);
  step(0); assert.equal(v.thirdPerson, true);
  v.toggle(); assert.equal(v.mode, 'fpp');
  assert.ok(step(0).length() < .01);
  const d = new ViewModeController('tpp');
  for (let i = 0; i < 60; i++) d.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders: [], dead: true });
  assert.equal(d.thirdPerson, false);
});

test('v0.9 TPP: boom snaps in at walls and eases back out', () => {
  const v = new ViewModeController('tpp');
  const wall = { minX: -5, maxX: 5, minZ: 1, maxZ: 1.5, minY: 0, maxY: 4 };
  for (let i = 0; i < 60; i++) v.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders: [] });
  const o = v.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders: [wall] });
  assert.ok(eye.z + o.z < wall.minZ, 'no frame inside the wall');
  const back = v.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders: [] });
  assert.ok(back.z < 2, 'does not pop straight back out');
});

test('v0.9 TPP: body clip choice + basis + HUD button is editable', () => {
  assert.equal(chooseBodyClip({ speed: 0 }), 'idle');
  assert.equal(chooseBodyClip({ speed: 0, firing: true }), 'aim');
  assert.equal(chooseBodyClip({ speed: 4 }), 'move');
  assert.equal(chooseBodyClip({ speed: 1.5 }), 'walk');
  assert.equal(chooseBodyClip({ speed: 6, sprint: true }), 'sprint');
  assert.equal(chooseBodyClip({ speed: 2, crouch: true }), 'crouchMove');
  assert.equal(chooseBodyClip({ speed: 0, crouch: true }), 'crouchIdle');
  assert.equal(chooseBodyClip({ onGround: false }), 'jump');
  const cam = new THREE.PerspectiveCamera(); cam.rotation.order = 'YXZ'; cam.rotation.set(.3, 1.1, 0); cam.updateMatrixWorld();
  const f = cam.getWorldDirection(new THREE.Vector3());
  assert.ok(cameraBasis(1.1, .3).f.distanceTo(f) < 1e-6);
  assert.ok(HUD_ELEMENTS.some(e => e.id === 'view-toggle' && !e.touch));
  assert.ok(normalizeLayout({ 'view-toggle': { x: 3, y: 2, s: 1.2, o: .8 } })['view-toggle']);
});

test('v0.9 TPP: blocked marker when cover is between the eye and the shoulder-camera aim point', async () => {
  const THREE = await import('three');
  const { tppAimBlocked } = await import('../src/player/ThirdPerson.js');
  const eye = new THREE.Vector3(0, 1.7, 0);
  const cam = new THREE.Vector3(.6, 1.9, 2.1);
  const dir = new THREE.Vector3(0, 0, -1);
  // a thin wall right in front of the eye but left of the camera ray
  const wall = { minX: -.5, maxX: .3, minY: 0, maxY: 3, minZ: -1.2, maxZ: -1 };
  assert.equal(tppAimBlocked(eye, cam, dir, [wall], 100), true);
  // open field: nothing blocks
  assert.equal(tppAimBlocked(eye, cam, dir, [], 100), false);
  // aiming straight at a wall both rays hit: not "blocked" (that IS the target)
  const far = { minX: -5, maxX: 5, minY: 0, maxY: 3, minZ: -10.2, maxZ: -10 };
  assert.equal(tppAimBlocked(eye, cam, dir, [far], 100), false);
});

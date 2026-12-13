import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Player, MANTLE, standSurfaces } from '../src/player/Player.js';

const box = (minX, maxX, minZ, maxZ, maxY, extra = {}) => ({ minX, maxX, minZ, maxZ, minY: 0, maxY, ...extra });
// a shipping container (2.56 m) whose near face is at z = -2; the player faces -z
const container = () => box(-1.2, 1.2, -8, -2, 2.56, { tag: 'container' });
function makePlayer(colliders, z = 0) {
  const cam = new THREE.PerspectiveCamera();
  cam.rotation.order = 'YXZ';
  const p = new Player(cam, colliders, new THREE.Vector3(0, 0, z));
  p.reset(new THREE.Vector3(0, 0, z), 0);
  return { p, cam };
}
const step = (p, input, secs, bounds = 30) => { for (let t = 0; t < secs; t += 1 / 60) p.update(1 / 60, input, bounds); };
const feetY = p => p.camera.position.y - p.eyeNow();

test('mantle: jump at a container while pushing forward → catch the ledge and stand on top', () => {
  const { p } = makePlayer([container()]);
  step(p, { moveY: 1 }, .6); // walk up to the face
  assert.ok(p.camera.position.z > -2 + p.radius - .05 && p.camera.position.z < -1, `at the wall (${p.camera.position.z})`);
  let started = 0, ended = 0; p.onMantle = () => started++; p.onMantleEnd = () => ended++;
  p.update(1 / 60, { moveY: 1, jump: true }, 30);
  step(p, { moveY: 1 }, .3);
  assert.equal(started, 1, 'ledge caught'); assert.ok(p.mantling || ended === 1);
  step(p, { moveY: 1 }, .5);
  assert.equal(ended, 1, 'climb finished'); assert.equal(p.mantling, false);
  assert.ok(p.onGround); assert.ok(Math.abs(feetY(p) - 2.56) < .05, `feet on the roof (${feetY(p)})`);
  assert.ok(p.camera.position.z < -2.1, 'moved over the edge');
  step(p, { moveY: 0 }, 1); // stands up and stays on top
  assert.ok(Math.abs(feetY(p) - 2.56) < .05 && p.onGround, 'stays on the roof');
  assert.ok(Math.abs(p.camera.position.y - (2.56 + p.eyeHeight)) < .05, 'stood up');
});

test('mantle: walk across the roof and drop off the far end', () => {
  const { p } = makePlayer([container()]);
  step(p, { moveY: 1 }, .6); p.update(1 / 60, { moveY: 1, jump: true }, 30); step(p, { moveY: 1 }, .8);
  step(p, { moveY: 1 }, 1.6);
  assert.ok(p.camera.position.z < -8, 'walked off the far end');
  step(p, {}, 1);
  assert.ok(Math.abs(feetY(p)) < .05 && p.onGround, 'back on the ground');
});

test('mantle: needs forward input; too-tall walls, perimeter walls and blocked tops are not climbable', () => {
  // no forward push → a plain jump, no climb
  { const { p } = makePlayer([container()], -1.5); let started = 0; p.onMantle = () => started++;
    p.update(1 / 60, { jump: true }, 30); step(p, {}, 1); assert.equal(started, 0); assert.ok(feetY(p) < .05); }
  // a 3.4 m shed is out of reach
  { const { p } = makePlayer([box(-2, 2, -8, -2, 3.4)]); let started = 0; p.onMantle = () => started++;
    step(p, { moveY: 1 }, .6); p.update(1 / 60, { moveY: 1, jump: true }, 30); step(p, { moveY: 1 }, 1.2); assert.equal(started, 0); assert.ok(feetY(p) < .05); }
  // a container under a low roof (no headroom on top) is not climbable
  { const { p } = makePlayer([container(), box(-3, 3, -9, -1.9, 5, { minY: 3.5 })]); let started = 0; p.onMantle = () => started++;
    step(p, { moveY: 1 }, .6); p.update(1 / 60, { moveY: 1, jump: true }, 30); step(p, { moveY: 1 }, 1.2); assert.equal(started, 0); }
  // surface filter
  const s = standSurfaces([
    container(), box(-30.5, 30.5, -30.5, -29.5, 2.33), box(0, .4, 0, 4, 1.07), box(5, 9, 5, 9, 3.4), box(5, 6, 0, 1, 1, { minY: .5 }),
    box(10, 11, 10, 11, .4), box(12, 13, 12, 13, Infinity), box(14, 16, 14, 16, 1.2, { floor: true }),
  ], 30);
  assert.deepEqual(s.map(b => b.maxY), [2.56, 1.2], 'only the container top and the floor slab');
  assert.ok(s[0].climb && s[0].floor && !s[1].climb);
  assert.ok(MANTLE.maxHeight >= 3.05, 'outpost block stack (3.05 m) is climbable');
});

test('mantle: low cover (1.1 m crates) is climbed straight from a jump; ledge reach is limited mid-air', () => {
  const { p } = makePlayer([box(-1, 1, -4, -2, 1.1)]);
  step(p, { moveY: 1, sprint: true }, .5);
  p.update(1 / 60, { moveY: 1, sprint: true, jump: true }, 30); step(p, { moveY: 1 }, .7);
  assert.ok(Math.abs(feetY(p) - 1.1) < .05, `on the crate (${feetY(p)})`);
});

test('slide v1.6.2: faster and lower than the v1.1.1 slide, ends standing when sprint is still on', () => {
  const { p, cam } = makePlayer([]);
  step(p, { moveY: 1, sprint: true }, 1.5, 500);
  const sprint = Math.hypot(p.vel.x, p.vel.z);
  p.update(1 / 60, { moveY: 1, sprint: true, crouch: true }, 500);
  assert.ok(p.sliding);
  assert.ok(Math.hypot(p.vel.x, p.vel.z) >= 13, 'slide burst ≥ 13 m/s');
  const z0 = cam.position.z;
  step(p, { moveY: 1, sprint: true, crouch: true }, .4, 500);
  assert.ok(cam.position.y < p.crouchHeight - .1, `eye below crouch height while sliding (${cam.position.y})`);
  step(p, { moveY: 1, sprint: true, crouch: true }, .6, 500);
  assert.equal(p.sliding, false);
  assert.ok(z0 - cam.position.z > 7, `slid far (${(z0 - cam.position.z).toFixed(1)} m in ~1 s vs sprint ${sprint.toFixed(1)} m/s)`);
});

test('touch action buttons fire on pointerdown (second finger while the stick is held)', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const inputSrc = readFileSync(new URL('../src/match/InputAndMobileBinder.js', import.meta.url), 'utf8');
  for (const id of ['touch-crouch', 'touch-aim', 'touch-reload', 'touch-switch', 'touch-grenade']) {
    assert.match(inputSrc, new RegExp(`onTap\\(document\\.getElementById\\('${id}'\\)`), id);
    assert.doesNotMatch(inputSrc, new RegExp(`getElementById\\('${id}'\\)\\??\\.addEventListener\\('click'`), `${id} no click`);
  }
  assert.match(inputSrc, /onTap\(sprintBtn/);
  assert.match(main, /player\.onMantle = /);
});

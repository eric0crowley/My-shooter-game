// GP1 repeatable Range gunplay & movement verification:
// recoil/ADS, sprint-out + AutoFire gating, sliding/downed aim-assist targeting,
// cover penetration on Range, hitmarker visual/audio states, and Player collision.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';

import { RecoilState, RECOIL_PROFILES } from '../src/player/WeaponFeel.js';
import { SprintOut, sprintOutFor } from '../src/player/SprintOut.js';
import {
  AutoFire,
  assistTargetForEnemy,
  pickAssistTarget,
  assistPull,
} from '../src/player/AimAssist.js';
import { traceAimRay } from '../src/player/AimSolution.js';
import { penetrationFor } from '../src/combat/Penetration.js';
import { Player } from '../src/player/Player.js';
import { rangeColliders } from '../src/maps/RangeLayout.js';

test('GP1-1: ADS attenuates recoil kick while preserving pattern recovery', () => {
  const hip = new RecoilState();
  const ads = new RecoilState();
  const prof = RECOIL_PROFILES.rifle;
  let hipKickY = 0;
  let adsKickY = 0;

  for (let i = 0; i < 6; i++) {
    const h = hip.shot(prof, { ads: 0 });
    const a = ads.shot(prof, { ads: 1 });
    hipKickY += h.y;
    adsKickY += a.y;
  }
  assert.ok(adsKickY > 0 && adsKickY < hipKickY, `ADS kick (${adsKickY}) < hip (${hipKickY})`);

  for (let i = 0; i < 90; i++) ads.update(1 / 60, prof);
  assert.ok(Math.abs(ads.y) < 0.01 && Math.abs(ads.x) < 0.01, 'recoil recovers cleanly');
});

test('GP1-2: SprintOut + AutoFire stay gated across the sprint-out raise window', () => {
  const tracker = new SprintOut();
  const autoFire = new AutoFire({ delay: 0.1, grace: 0.12 });
  const rifle = { id: 'rifle' };

  // Sprint for 0.3s -> release sprint.
  for (let i = 0; i < 18; i++) tracker.update(1 / 60, true, rifle);
  tracker.update(1 / 60, false, rifle);
  assert.equal(tracker.locked, true);

  // During sprint-out (220ms for rifle), AutoFire receives blocked=true and cannot fire.
  for (let i = 0; i < 8; i++) {
    tracker.update(1 / 60, false, rifle);
    const fire = autoFire.update(1 / 60, true, { blocked: tracker.locked });
    assert.equal(fire, false, 'AutoFire must stay blocked while sprintOut is locked');
  }

  // Finish sprint-out, then hold on target past delay (0.1s).
  const totalWait = sprintOutFor(rifle) + 0.15;
  let fired = false;
  for (let t = 0; t < totalWait; t += 1 / 60) {
    tracker.update(1 / 60, false, rifle);
    fired = autoFire.update(1 / 60, true, { blocked: tracker.locked });
  }
  assert.equal(tracker.locked, false);
  assert.equal(fired, true, 'AutoFire opens once sprintOut unlocks and delay elapses');
});

test('GP1-3: assistTargetForEnemy lowers chest aim for sliding, crouching, and downed enemies', () => {
  const standing = assistTargetForEnemy({ group: { position: { x: 0, y: 0, z: -15 } } });
  const crouching = assistTargetForEnemy({ group: { position: { x: 0, y: 0, z: -15 } }, crouching: true });
  const sliding = assistTargetForEnemy({ group: { position: { x: 0, y: 0, z: -15 } }, slide: { active: true } });
  const downed = assistTargetForEnemy({ group: { position: { x: 0, y: 0, z: -15 } }, brDowned: true });

  assert.equal(standing.chest, 1.25);
  assert.ok(crouching.chest < standing.chest);
  assert.ok(sliding.chest < crouching.chest);
  assert.ok(downed.chest < sliding.chest);

  const pick = pickAssistTarget({
    eye: { x: 0, y: 1.7, z: 0 },
    yaw: 0,
    pitch: -0.06,
    targets: [sliding],
    ads: 1,
    range: 80,
  });
  assert.ok(pick, 'aim assist acquires sliding enemy');
  const pull = assistPull(pick, 1 / 60, { ads: 1, active: true });
  assert.ok(Math.abs(pull.pitch) >= 0);
});

test('GP1-4: Range colliders allow thin plywood wallbangs and block thick concrete cover', () => {
  const plywoodWall = { minX: -2, maxX: 2, minY: 0, maxY: 2.2, minZ: -10.3, maxZ: -10.0, material: 'plywood' };
  const concreteWall = { minX: -2, maxX: 2, minY: 0, maxY: 2.2, minZ: -10.8, maxZ: -10.0, material: 'concrete' };
  const origin = new THREE.Vector3(0, 1.4, 0);
  const dir = new THREE.Vector3(0, 0, -1);
  const targetHit = { distance: 16, point: new THREE.Vector3(0, 1.4, -16), object: {} };

  const pierced = traceAimRay(origin, dir, 60, {
    colliders: [plywoodWall],
    targetHit,
    penetration: penetrationFor({ id: 'rifle' }),
  });
  assert.equal(pierced.kind, 'target');
  assert.equal(pierced.pierced, 1);
  assert.ok(pierced.damageMul > 0 && pierced.damageMul < 1);

  const blocked = traceAimRay(origin, dir, 60, {
    colliders: [concreteWall],
    targetHit,
    penetration: penetrationFor({ id: 'rifle' }),
  });
  assert.equal(blocked.kind, 'cover');
  assert.equal(blocked.hit, null);
});

test('GP1-5: HUD hitmarker states, SoundEffects tiers, and main.js mobile sprintOut gate are wired', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const css = fs.readFileSync('src/ui/style.css', 'utf8');
  const inputSrc = fs.readFileSync('src/match/InputAndMobileBinder.js', 'utf8');
  const sfxSrc = fs.readFileSync('src/audio/SoundEffects.js', 'utf8');

  assert.match(html, /id="hitmarker"[\s\S]*class="hm-ticks"/);
  assert.match(html, /class="hm-burst"/);
  assert.match(css, /#hitmarker\[data-hit-type="head"\]/);
  assert.match(css, /#hitmarker\[data-hit-type="kill"\]/);
  assert.match(css, /#snd-panel\s*\{[^}]*\+\s*64px/);
  assert.match(sfxSrc, /killConfirm\s*\(/);
  assert.match(inputSrc, /weapon\.sprintOut\?\.locked/);
  assert.match(inputSrc, /assistTargetForEnemy\s*\(/);
});

test('GP1-6: Player movement, slide, and collision stay bounded inside Range colliders', () => {
  const colliders = rangeColliders();
  const bounds = 42;
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 200);
  const player = new Player(camera, colliders, new THREE.Vector3(0, 1.7, 20));
  player.reset(new THREE.Vector3(0, 0, 20), 0);

  // Sprint forward, then trigger a slide and verify clean finite state & bounds.
  for (let i = 0; i < 30; i++) {
    player.update(1 / 60, { forward: true, sprint: true }, bounds);
  }
  assert.ok(Math.hypot(player.vel.x, player.vel.z) > 7.5);
  player.update(1 / 60, { forward: true, sprint: true, crouch: true }, bounds);
  assert.equal(player.sliding, true);
  assert.ok(Number.isFinite(camera.position.x) && Number.isFinite(camera.position.y) && Number.isFinite(camera.position.z));
  assert.ok(Math.abs(camera.position.x) <= bounds && Math.abs(camera.position.z) <= bounds);
});

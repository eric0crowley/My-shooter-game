import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  ViewModeController,
  PlayerBody,
  resolveViewPresentation,
  TPP,
} from '../src/player/ThirdPerson.js';
import { PlayerAim } from '../src/player/PlayerAim.js';
import { RiggedLibrary } from '../src/characters/RiggedCharacters.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';

const eye = new THREE.Vector3(0, 1.7, 0);

test('D3: frame-by-frame TPP <-> ADS/FPP sweep never overlaps body, FPP arms/view, or scope, and never enters head clearance', () => {
  const vm = new ViewModeController('tpp');
  const colliders = [];

  // Settle in open TPP
  for (let i = 0; i < 60; i++) vm.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders, aim: 0 });
  assert.equal(vm.thirdPerson, true);
  assert.equal(vm.fppOpticReady, false);

  // Sweep TPP -> sniper ADS (aim rises 0..1 over 0.30s = 18 frames)
  for (let i = 0; i <= 40; i++) {
    const aim = Math.min(1, i / 18);
    const off = vm.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders, aim });
    const weaponScoped = aim > 0.85;
    const vis = resolveViewPresentation({
      running: true,
      thirdPerson: vm.thirdPerson,
      fppOpticReady: vm.fppOpticReady,
      weaponScoped,
      unarmed: false,
      playerDead: false,
      hasSkinArms: true,
      stockArmsFlag: false,
      bodyLoading: false,
    });

    // Mutual exclusion invariants
    assert.ok(!(vis.showThirdBody && vis.showFppView), `frame ${i}: body and FPP view overlap`);
    assert.ok(!(vis.showThirdBody && vis.showFppSkinArms), `frame ${i}: body and FPP skin arms overlap`);
    assert.ok(!(vis.showThirdBody && vis.scopedOverlay), `frame ${i}: body and scope overlay overlap`);
    assert.ok(!(vis.scopedOverlay && (vis.showFppView || vis.showFppSkinArms)), `frame ${i}: scope overlaps FPP arms/gun`);

    // Head/torso interior safety: whenever TPP body is shown, camera horizontal distance >= ownerClearance
    if (vis.showThirdBody) {
      const horiz = Math.hypot(off.x, off.z);
      assert.ok(horiz >= TPP.ownerClearance - 1e-6, `frame ${i}: camera too close to body (${horiz.toFixed(3)}m)`);
    }

    // Scope never pops open mid-air far behind the head
    if (vis.scopedOverlay) {
      assert.ok(vm.blend < TPP.opticReadyBlend || vm.cameraFallback, `frame ${i}: scope popped open at blend=${vm.blend}`);
    }
  }

  // Must finish fully scoped at eye
  assert.equal(vm.thirdPerson, false);
  assert.equal(vm.fppOpticReady, true);
  assert.ok(vm.offset.length() < 0.05);

  // Release ADS -> return to TPP and then toggle back to FPP: FPP skin arms must re-enable cleanly
  for (let i = 0; i < 45; i++) {
    vm.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders, aim: 0 });
  }
  assert.equal(vm.thirdPerson, true);
  vm.set('fpp');
  for (let i = 0; i < 45; i++) {
    vm.update(1 / 60, { eye, yaw: 0, pitch: 0, colliders, aim: 0 });
  }
  const backFpp = resolveViewPresentation({
    running: true,
    thirdPerson: vm.thirdPerson,
    fppOpticReady: vm.fppOpticReady,
    weaponScoped: false,
    unarmed: false,
    playerDead: false,
    hasSkinArms: true,
    stockArmsFlag: false,
    bodyLoading: false,
  });
  assert.equal(backFpp.showThirdBody, false);
  assert.equal(backFpp.showFppView, true);
  assert.equal(backFpp.showFppSkinArms, true);
});

test('D3: aim direction stays finite and converges cleanly on target across FPP <-> TPP handoff', () => {
  const vm = new ViewModeController('fpp');
  const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300);
  cam.position.copy(eye);
  cam.rotation.order = 'YXZ';
  cam.rotation.set(0, 0, 0);
  const targetBox = { minX: -4, maxX: 4, minY: 0, maxY: 4, minZ: -25.5, maxZ: -24.5 };
  const aim = new PlayerAim({ camera: cam, viewMode: vm, colliders: [targetBox] });

  vm.set('tpp');
  let prevHit = null;
  for (let i = 0; i < 50; i++) {
    aim.prepare(1 / 60);
    const sol = aim.resolve(eye, new THREE.Vector3(0, 0, -1), 150, 'shot');
    assert.ok(sol.direction.toArray().every(Number.isFinite));
    // Project bullet ray from eye onto z = -24.5 plane
    const t = (-24.5 - eye.z) / sol.direction.z;
    const hitX = eye.x + sol.direction.x * t;
    const hitY = eye.y + sol.direction.y * t;
    if (prevHit) {
      const jump = Math.hypot(hitX - prevHit.x, hitY - prevHit.y);
      assert.ok(jump < 0.35, `aim point jumped ${jump.toFixed(3)}m at frame ${i}`);
    }
    prevHit = { x: hitX, y: hitY };
  }
});

test('D3: PlayerBody.snapPose aligns yaw and preserves mid-reload/crouch/sprint state when appearing in TPP', async () => {
  const load = (p) => loadWithoutImages(new URL(`../public/${p}`, import.meta.url));
  const ual = await load('third-party/ual-characters/soldier.glb');
  const anims = await load('third-party/ual-characters/animations.glb');
  const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
  const body = new PlayerBody(lib);

  // Player turned 180 deg while in FPP and is crouching + reloading
  body.yaw = 0;
  body.snapPose(Math.PI, { reloading: true });
  body.update(1 / 60, {
    position: new THREE.Vector3(0, 1.3, 0),
    feetY: 0,
    yaw: Math.PI,
    pitch: 0,
    velocity: new THREE.Vector3(0, 0, 2.0),
    sprint: false,
    crouch: true,
    onGround: true,
    aiming: false,
    reloading: true,
    sliding: false,
    reloadTime: 1.4,
  });

  // Should immediately face yaw ≈ PI without spinning 180° from 0 and select crouchMove
  const yawDiff = Math.abs(Math.atan2(Math.sin(body.yaw - Math.PI), Math.cos(body.yaw - Math.PI)));
  assert.ok(yawDiff < 0.75, `expected snapped body yaw near PI, diff=${yawDiff.toFixed(3)}`);
  assert.equal(body.clip, 'crouchMove');
  assert.equal(body.wasReloading, true);

  // Switch to sprint mid-transition
  body.snapPose(0, { reloading: false });
  body.update(1 / 60, {
    position: new THREE.Vector3(0, 1.7, 0),
    feetY: 0,
    yaw: 0,
    pitch: 0,
    velocity: new THREE.Vector3(0, 0, -9.0),
    sprint: true,
    crouch: false,
    onGround: true,
    aiming: false,
    reloading: false,
    sliding: false,
  });
  assert.equal(body.clip, 'sprint');
  body.actor.dispose();
});

test('D3: FppArmsController explicitly restores fppArms.group.visible via resolveViewPresentation when returning from TPP', () => {
  const fppArmsCtl = readFileSync(new URL('../src/player/FppArmsController.js', import.meta.url), 'utf8');
  const frameLoop = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  assert.match(fppArmsCtl, /fppArms\.group\.visible\s*=\s*vis\.showFppSkinArms/);
  assert.match(frameLoop, /playerBodyCtl\.snapPose\(/);
  assert.match(frameLoop, /const scoped = vis\.scopedOverlay/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  resolveVisibilityContract,
  resolveFppBodyPlacement,
  createFppBodySampleController,
} from '../src/player/OwnerVisibility.js';
import { WallPullbackController } from '../src/player/WallPullback.js';

function makeRig(name = 'rig') {
  const root = new THREE.Group();
  root.name = name;
  const hips = new THREE.Bone(); hips.name = 'Hips';
  const spine = new THREE.Bone(); spine.name = 'Spine';
  const spine1 = new THREE.Bone(); spine1.name = 'Spine1';
  const spine2 = new THREE.Bone(); spine2.name = 'Spine2';
  const neck = new THREE.Bone(); neck.name = 'Neck';
  const head = new THREE.Bone(); head.name = 'Head';
  const lShoulder = new THREE.Bone(); lShoulder.name = 'LeftShoulder';
  const lArm = new THREE.Bone(); lArm.name = 'LeftArm';
  const rArm = new THREE.Bone(); rArm.name = 'RightArm';
  const lUpLeg = new THREE.Bone(); lUpLeg.name = 'LeftUpLeg';
  const lFoot = new THREE.Bone(); lFoot.name = 'LeftFoot';
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
  helmet.name = 'OperatorHelmet';

  hips.add(spine);
  spine.add(spine1);
  spine1.add(spine2);
  spine2.add(neck, lShoulder, rArm);
  neck.add(head, helmet);
  lShoulder.add(lArm);
  hips.add(lUpLeg);
  lUpLeg.add(lFoot);
  root.add(hips);
  return { root, hips, spine, spine1, spine2, neck, head, lShoulder, lArm, rArm, lUpLeg, lFoot, helmet };
}

test('AAA-P1-3 resolveVisibilityContract: FPP lower-body is production-default and respects explicit opt-out / death', () => {
  const prodFpp = resolveVisibilityContract({ role: 'owner', thirdPerson: false, running: true, playerAlive: true });
  assert.equal(prodFpp.head, false);
  assert.equal(prodFpp.tppArms, false);
  assert.equal(prodFpp.tppTorso, true);
  assert.equal(prodFpp.tppLegs, true);
  assert.equal(prodFpp.fppSkinArms, true);

  const optedOut = resolveVisibilityContract({ role: 'owner', thirdPerson: false, running: true, playerAlive: true, fppBodyEnabled: false });
  assert.equal(optedOut.tppLegs, false);

  const dead = resolveVisibilityContract({ role: 'owner', thirdPerson: false, running: true, playerAlive: false });
  assert.equal(dead.tppLegs, false);
});

test('AAA-P1-3 createFppBodySampleController: works across own-rig puppets, skin swaps, headgear props, and stance offsets', () => {
  const baseUal = makeRig('ual-hidden');
  const immortal = makeRig('immortal-puppet');
  const sniper = makeRig('sniper-puppet');
  const gun = new THREE.Group();

  const actor = { model: baseUal.root, puppet: immortal.root, visualModel: immortal.root, gun };
  const bodyCtl = { actor };
  const ctl = createFppBodySampleController();

  // Targets actor.visualModel (puppet), not the hidden UAL model; hides Spine2/Neck/Head/Arms + helmet, keeps Hips/Legs.
  assert.equal(ctl.apply(bodyCtl, { enabled: true, running: true, thirdPerson: false, playerAlive: true }), true);
  assert.ok(immortal.spine2.scale.x < 0.01);
  assert.ok(immortal.head.scale.x < 0.01);
  assert.ok(immortal.lShoulder.scale.x < 0.01);
  assert.ok(immortal.rArm.scale.x < 0.01);
  assert.equal(immortal.helmet.visible, false);
  assert.equal(immortal.hips.scale.x, 1);
  assert.equal(immortal.spine1.scale.x, 1);
  assert.equal(immortal.lUpLeg.scale.x, 1);
  assert.equal(immortal.lFoot.scale.x, 1);
  assert.equal(baseUal.head.scale.x, 1, 'hidden UAL skeleton untouched when puppet is active');
  assert.equal(gun.visible, false);

  // Mid-match operator/puppet swap restores previous puppet and hides upper body on new puppet.
  actor.puppet = sniper.root;
  actor.visualModel = sniper.root;
  assert.equal(ctl.apply(bodyCtl, { enabled: true, running: true, thirdPerson: false, playerAlive: true }), true);
  assert.equal(immortal.head.scale.x, 1, 'old operator restored');
  assert.equal(immortal.helmet.visible, true);
  assert.ok(sniper.head.scale.x < 0.01, 'new operator head hidden');
  assert.ok(sniper.spine2.scale.x < 0.01, 'new operator upper chest hidden');
  assert.equal(sniper.lFoot.scale.x, 1);

  // Stance placement increases setback smoothly for crouch and slide.
  const eyeNow = { x: 10, y: 1.6, z: 20 };
  const out = { x: 0, y: 0, z: 0 };
  resolveFppBodyPlacement({ eyeNow, yaw: 0, crouchBlend: 0, sliding: false, out });
  const standZ = out.z - eyeNow.z;
  resolveFppBodyPlacement({ eyeNow, yaw: 0, crouchBlend: 1, sliding: false, out });
  const crouchZ = out.z - eyeNow.z;
  resolveFppBodyPlacement({ eyeNow, yaw: 0, crouchBlend: 1, sliding: true, out });
  const slideZ = out.z - eyeNow.z;
  assert.ok(standZ > 0.14 && crouchZ > standZ && slideZ > crouchZ);
});

test('AAA-P1-3 WallPullbackController: compresses near walls by weapon reach, respects reduceMotion, and reverts cleanly', () => {
  const wall = { minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -0.5, maxZ: 0.0 };
  const colliders = [wall];
  const eye = { x: 0, y: 1.6, z: 0.45 }; // 0.45m in front of wall
  const forward = { x: 0, y: 0, z: -1 };
  const pullback = new WallPullbackController();

  // Pistol (0.62m reach) triggers subtly at 0.45m; sniper (1.08m reach) triggers much stronger.
  for (let i = 0; i < 20; i++) pullback.update(0.02, { eye, forward, colliders, weaponId: 'pistol', running: true });
  const pistolAmt = pullback.amount;
  pullback.reset();
  for (let i = 0; i < 20; i++) pullback.update(0.02, { eye, forward, colliders, weaponId: 'sniper', running: true });
  const sniperAmt = pullback.amount;
  assert.ok(pistolAmt > 0.15 && sniperAmt > pistolAmt + 0.25, `sniper (${sniperAmt}) pulls back stronger than pistol (${pistolAmt})`);

  // Applying and reverting view offsets restores position and rotation identically.
  const view = { position: new THREE.Vector3(0.1, -0.2, -0.4), rotation: new THREE.Euler(0.05, -0.02, 0.01) };
  assert.equal(pullback.applyToView(view, { reduceMotion: false }), true);
  assert.ok(view.position.z > -0.4);
  assert.ok(view.rotation.x > 0.05);
  assert.equal(pullback.revertView(view), true);
  assert.ok(Math.abs(view.position.z - (-0.4)) < 1e-6);
  assert.ok(Math.abs(view.rotation.x - 0.05) < 1e-6);

  // reduceMotion keeps subtle Z retraction without angular tilt.
  assert.equal(pullback.applyToView(view, { reduceMotion: true }), true);
  assert.ok(view.position.z > -0.4);
  assert.ok(Math.abs(view.rotation.x - 0.05) < 1e-6);
  pullback.revertView(view);

  // TPP / scoped releases pullback smoothly.
  for (let i = 0; i < 40; i++) pullback.update(0.02, { eye, forward, colliders, weaponId: 'sniper', running: true, thirdPerson: true });
  assert.equal(pullback.amount, 0);
});

test('AAA-P1-3 wiring: FPP body is production-enabled and WallPullback brackets FPP arms & render pass cleanly', () => {
  const frameSrc = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  const lifecycleSrc = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');

  assert.doesNotMatch(frameSrc, /debugFlags\?\.has\?\.\('fppbody'\)/);
  assert.match(frameSrc, /!debugFlags\?\.has\?\.\('nofppbody'\)/);
  assert.match(frameSrc, /resolveFppBodyPlacement\(/);
  assert.match(frameSrc, /hideGun:\s*fppBodyActive/);
  assert.ok(frameSrc.indexOf('wallPullback?.applyToView(weapon.view') < frameSrc.indexOf('updateFppArms(elapsed)'));
  assert.ok(frameSrc.indexOf('else renderWorldAndViewmodel()') < frameSrc.indexOf('wallPullback?.revertView(weapon.view)'));
  assert.match(lifecycleSrc, /wallPullback\?\.reset\?\.\(\)/);
});

test('AAA-Turn3 FPP ghost gun fix: gun stays hidden even if RifleRig re-enables it per frame, and restores in TPP', () => {
  const rig = makeRig('soldier-rig');
  const gun = new THREE.Group();
  gun.visible = true;
  const actor = { model: rig.root, puppet: null, visualModel: rig.root, gun };
  const ctl = createFppBodySampleController();

  assert.equal(ctl.apply({ actor }, { enabled: true, running: true, thirdPerson: false, playerAlive: true }), true);
  assert.equal(gun.visible, false);

  // Simulate RifleRig.update() setting gun.visible = true on the frame.
  gun.visible = true;
  assert.equal(ctl.apply({ actor }, { enabled: true, running: true, thirdPerson: false, playerAlive: true }), true);
  assert.equal(gun.visible, false, 'subsequent FPP frame must re-hide TPP gun');

  // Switching to TPP restores gun visibility.
  assert.equal(ctl.apply({ actor }, { enabled: true, running: true, thirdPerson: true, playerAlive: true }), false);
  assert.equal(gun.visible, true);
});
